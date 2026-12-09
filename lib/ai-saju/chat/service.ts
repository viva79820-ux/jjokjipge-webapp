// 대화 탭의 방 조회와 질문 처리. 화면은 이 모듈의 결과만 받고, 생년월일 원문은 돌려주지 않는다.
// 로그에는 오류 코드만 남긴다. 질문 본문, 이름, 생년월일은 넣지 않는다.

import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { generateJson } from "@/lib/ai";
import type { AiJsonRequest, AiJsonResult } from "@/lib/ai/types";
import {
  defaultSajuCharacterNames,
  getSajuCharacterNames,
} from "@/lib/ai-saju/character-names";
import { isMonthlyLimitReached, recordAiUsage } from "@/lib/ai-saju/usage-log";
import { calculateSaju } from "@/lib/saju";
import type { SajuChart, SajuInput } from "@/lib/saju";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  ChatMessageView,
  ChatRoomState,
} from "@/components/ai-saju/chat/types";

import {
  CHAT_PROMPT_VERSION,
  parseChatAnswer,
  toChatMessageView,
  type SajuChatAnswer,
} from "./answer";
import { buildChatRequest, type SajuChatHistoryTurn } from "./build-request";
import { allowChatFreeQuestion, recordChatFreeAttempt } from "./free-limit";
import {
  isSajuChatCharacterKey,
  type SajuChatCharacterKey,
} from "./character-key";
import { isSajuChatGender, type SajuChatGender } from "./prompt";

export type ChatRoomData = {
  characterKey: SajuChatCharacterKey;
  threadId: string | null;
  state: ChatRoomState;
  messages: ChatMessageView[];
  passRemaining: number | null;
  passRefundStatus: PassRefundStatus | null;
  isMember: boolean;
};

export type StartChatResult =
  { ok: true; room: ChatRoomData } | { ok: false; error: "invalid" };

export type SendChatResult =
  | { ok: true; room: ChatRoomData }
  | { ok: false; error: ChatFreeLimitAlert }
  | {
      ok: false;
      error:
        | "thread_unavailable"
        | "free_used"
        | "need_login"
        | "monthly_limit"
        | "pass_empty"
        | "in_progress"
        | "released"
        | "ai_failed"
        | "invalid";
    };

export type ChatFreeLimitAlert = { code: "free_limit"; retryAt: string };

const guestCookie = "saju_chat_guest";
const guestMaxAge = 60 * 60 * 24 * 365;
const guestTokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hashPattern = /^[0-9a-f]{64}$/;
// Vercel Pro 기본 최대 실행 시간(300초)의 두 배다.
// 복구 뒤에 도착한 저장은 DB가 거절하므로 이 간격은 차감의 정확성에 영향을 주지 않는다.
const STALE_PASS_USE_MS = 10 * 60 * 1000;

type DbError = { code?: string } | null;

type DbResult = {
  data: unknown;
  error: DbError;
};

type Query = {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  is(column: string, value: null): Query;
  order(column: string, options: { ascending: boolean }): Query;
  limit(count: number): Query;
  range(from: number, to: number): Query;
  maybeSingle(): Promise<DbResult>;
  single(): Promise<DbResult>;
  then<TResult1 = DbResult, TResult2 = never>(
    onfulfilled?:
      ((value: DbResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2>;
};

type ChatDb = {
  from(table: string): {
    select(columns: string): Query;
    insert(values: unknown): Query;
    update(values: Record<string, unknown>): Query;
  };
  rpc(fn: string, args: Record<string, unknown>): Promise<DbResult>;
};

type SessionUser = string | null | "unavailable";

type ThreadRow = {
  id: string;
  userId: string | null;
  characterKey: SajuChatCharacterKey;
  gender: SajuChatGender;
  chart: SajuChart;
  freeQuestionUsed: boolean;
};

type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: Record<string, unknown>;
  locked: boolean;
  createdAt: string;
};

type PassRow = {
  paymentStatus: string;
  questionsTotal: number;
  questionsUsed: number;
  expiresAt: string | null;
};

type PassRefundStatus = "refund_pending" | "partially_refunded";

type RoomFacts = {
  state: ChatRoomState;
  passRemaining: number | null;
  reveal: boolean;
};

function logCode(code: string) {
  const safe = /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown";
  console.error("saju-chat", safe);
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "unknown";
  }
  const code = error.code;
  if (typeof code !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(code)) {
    return "unknown";
  }
  return code;
}

function failDb(error: unknown): never {
  logCode(errorCode(error));
  throw new Error("saju-chat");
}

function logCaught(error: unknown) {
  if (error instanceof Error && error.message === "saju-chat") return;
  logCode(errorCode(error));
}

function adminDb(): ChatDb {
  return createAdminClient() as unknown as ChatDb;
}

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function readCharacter(value: unknown): SajuChatCharacterKey | null {
  if (typeof value !== "string" || !isSajuChatCharacterKey(value)) return null;
  return value;
}

function readGender(value: unknown): SajuChatGender | null {
  if (typeof value !== "string" || !isSajuChatGender(value)) return null;
  return value;
}

function readQuestion(value: unknown) {
  if (typeof value !== "string") return null;
  const question = value.trim();
  if (question.length < 1 || Array.from(question).length > 300) return null;
  return question;
}

function hashGuestKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function prepareBirth(
  value: unknown,
): { birth: SajuInput; chart: SajuChart } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  let result: ReturnType<typeof calculateSaju>;
  try {
    result = calculateSaju(value as SajuInput);
  } catch {
    return null;
  }
  if (!result.ok) return null;
  const raw = value as SajuInput;
  if (raw.calendar !== "solar" && raw.calendar !== "lunar") return null;
  if (
    !Number.isInteger(raw.year) ||
    !Number.isInteger(raw.month) ||
    !Number.isInteger(raw.day)
  ) {
    return null;
  }
  const hour = raw.hour;
  const minute = raw.minute;
  if (hour !== null && !Number.isInteger(hour)) return null;
  if (minute !== null && !Number.isInteger(minute)) return null;
  return {
    birth: {
      calendar: raw.calendar,
      year: raw.year,
      month: raw.month,
      day: raw.day,
      isLeapMonth: raw.isLeapMonth === true,
      hour,
      minute,
    },
    chart: result.chart,
  };
}

function emptyRoom(
  characterKey: SajuChatCharacterKey,
  isMember: boolean,
): ChatRoomData {
  return {
    characterKey,
    threadId: null,
    state: "need_birth",
    messages: [],
    passRemaining: null,
    passRefundStatus: null,
    isMember,
  };
}

function readThread(value: unknown): ThreadRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = readUuid(row.id);
  const characterKey = readCharacter(row.character_key);
  const gender = readGender(row.gender);
  if (!id || !characterKey || !gender) return null;
  if (typeof row.free_question_used !== "boolean") return null;
  if (!row.chart || typeof row.chart !== "object" || Array.isArray(row.chart)) {
    return null;
  }
  const userId = row.user_id == null ? null : readUuid(row.user_id);
  if (row.user_id != null && !userId) return null;
  return {
    id,
    userId,
    characterKey,
    gender,
    chart: row.chart as SajuChart,
    freeQuestionUsed: row.free_question_used,
  };
}

function readMessage(value: unknown): MessageRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = readUuid(row.id);
  if (!id || (row.role !== "user" && row.role !== "assistant")) return null;
  if (typeof row.locked !== "boolean") return null;
  if (typeof row.created_at !== "string" || row.created_at.length < 1) {
    return null;
  }
  if (
    !row.content ||
    typeof row.content !== "object" ||
    Array.isArray(row.content)
  ) {
    return null;
  }
  return {
    id,
    role: row.role,
    content: row.content as Record<string, unknown>,
    locked: row.locked,
    createdAt: row.created_at,
  };
}

function readPass(value: unknown): PassRow | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.payment_status !== "string") return null;
  if (
    !Number.isInteger(row.questions_total) ||
    !Number.isInteger(row.questions_used)
  ) {
    return null;
  }
  const expiresAt =
    row.expires_at == null
      ? null
      : typeof row.expires_at === "string"
        ? row.expires_at
        : null;
  if (row.expires_at != null && expiresAt === null) return null;
  return {
    paymentStatus: row.payment_status,
    questionsTotal: row.questions_total as number,
    questionsUsed: row.questions_used as number,
    expiresAt,
  };
}

function readUserText(content: Record<string, unknown>) {
  if (typeof content.text !== "string") return null;
  const text = content.text.trim();
  return text.length > 0 ? text : null;
}

function readStoredAnswer(
  content: Record<string, unknown>,
): SajuChatAnswer | null {
  const questions = content.suggested_questions;
  if (
    typeof content.conclusion !== "string" ||
    content.conclusion.trim() === "" ||
    typeof content.reason !== "string" ||
    typeof content.timing !== "string" ||
    typeof content.advice !== "string" ||
    !Array.isArray(questions)
  ) {
    return null;
  }
  const suggested: string[] = [];
  for (const item of questions) {
    if (typeof item !== "string") return null;
    suggested.push(item);
  }
  return {
    conclusion: content.conclusion,
    reason: content.reason,
    timing: content.timing,
    advice: content.advice,
    suggested_questions: suggested,
  };
}

function questionsLeft(pass: PassRow, now: number) {
  if (pass.paymentStatus !== "paid" || pass.expiresAt == null) return 0;
  const expires = Date.parse(pass.expiresAt);
  if (!Number.isFinite(expires) || expires <= now) return 0;
  const left = pass.questionsTotal - pass.questionsUsed;
  return left > 0 ? left : 0;
}

function describeRoom(
  thread: { freeQuestionUsed: boolean } | null,
  isMember: boolean,
  passes: PassRow[],
  now: number,
): RoomFacts {
  if (!thread) {
    return { state: "need_birth", passRemaining: null, reveal: false };
  }
  const usable = isMember
    ? passes.reduce((sum, pass) => sum + questionsLeft(pass, now), 0)
    : 0;
  const reveal = usable > 0;
  if (!thread.freeQuestionUsed) {
    return { state: "ready", passRemaining: null, reveal };
  }
  if (usable > 0) {
    return { state: "pass_active", passRemaining: usable, reveal: true };
  }
  const bought =
    isMember && passes.some((pass) => pass.paymentStatus === "paid");
  if (bought) {
    return { state: "pass_empty", passRemaining: null, reveal: false };
  }
  return { state: "free_used", passRemaining: null, reveal: false };
}

async function sessionUserId(): Promise<SessionUser> {
  try {
    const supabase = (await createClient()) as unknown as {
      auth: {
        getUser(): Promise<{
          data: { user: { id?: string } | null };
          error: { name?: string } | null;
        }>;
      };
    };
    const { data, error } = await supabase.auth.getUser();
    if (error?.name === "AuthSessionMissingError") return null;
    if (error) {
      logCode("auth");
      return "unavailable";
    }
    if (!data.user?.id) return null;
    const id = readUuid(data.user.id);
    if (!id) {
      logCode("auth");
      return "unavailable";
    }
    return id;
  } catch {
    logCode("auth");
    return "unavailable";
  }
}

async function readGuestToken() {
  try {
    const jar = await cookies();
    const value = jar.get(guestCookie)?.value;
    if (typeof value !== "string" || !guestTokenPattern.test(value))
      return null;
    return value;
  } catch {
    logCode("cookie");
    return null;
  }
}

async function currentGuestHash() {
  const token = await readGuestToken();
  if (!token) return null;
  const hash = hashGuestKey(token);
  return hashPattern.test(hash) ? hash : null;
}

async function ensureGuestHash() {
  const existing = await currentGuestHash();
  if (existing) return existing;
  try {
    const token = randomBytes(32).toString("base64url");
    if (!guestTokenPattern.test(token)) {
      logCode("cookie");
      return null;
    }
    const jar = await cookies();
    jar.set(guestCookie, token, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/ai-saju",
      maxAge: guestMaxAge,
    });
    return hashGuestKey(token);
  } catch {
    logCode("cookie");
    return null;
  }
}

async function latestThread(
  db: ChatDb,
  filters: Array<{ column: string; value: unknown }>,
  guestOnly: boolean,
) {
  let query = db
    .from("saju_chat_threads")
    .select("*")
    .order("last_used_at", { ascending: false })
    .limit(1);
  for (const filter of filters) {
    query = query.eq(filter.column, filter.value);
  }
  if (guestOnly) query = query.is("user_id", null);
  const { data, error } = await query.maybeSingle();
  if (error) failDb(error);
  if (data == null) return null;
  const thread = readThread(data);
  if (!thread) {
    logCode("row");
    return null;
  }
  return thread;
}

async function claimGuestThread(db: ChatDb, threadId: string, userId: string) {
  const { data, error } = await db
    .from("saju_chat_threads")
    .update({ user_id: userId })
    .eq("id", threadId)
    .is("user_id", null)
    .select("id");
  if (error) failDb(error);
  return Array.isArray(data) && data.length > 0;
}

async function findThread(
  db: ChatDb,
  characterKey: SajuChatCharacterKey,
  userId: string | null,
  guestHash: string | null,
) {
  if (userId) {
    const member = await latestThread(
      db,
      [
        { column: "user_id", value: userId },
        { column: "character_key", value: characterKey },
      ],
      false,
    );
    if (member) return member;
    if (!guestHash) return null;
    const guest = await latestThread(
      db,
      [
        { column: "guest_key_hash", value: guestHash },
        { column: "character_key", value: characterKey },
      ],
      true,
    );
    if (!guest) return null;
    const claimed = await claimGuestThread(db, guest.id, userId);
    if (!claimed) {
      return latestThread(
        db,
        [
          { column: "user_id", value: userId },
          { column: "character_key", value: characterKey },
        ],
        false,
      );
    }
    const again = await latestThread(
      db,
      [
        { column: "user_id", value: userId },
        { column: "character_key", value: characterKey },
      ],
      false,
    );
    return again ?? { ...guest, userId };
  }
  if (!guestHash) return null;
  return latestThread(
    db,
    [
      { column: "guest_key_hash", value: guestHash },
      { column: "character_key", value: characterKey },
    ],
    true,
  );
}

async function loadPasses(db: ChatDb, userId: string) {
  const { data, error } = await db
    .from("saju_chat_passes")
    .select("*")
    .eq("user_id", userId);
  if (error) failDb(error);
  if (!Array.isArray(data)) return [];
  const passes: PassRow[] = [];
  for (const item of data) {
    const pass = readPass(item);
    if (pass) passes.push(pass);
  }
  return passes;
}

function messageView(row: MessageRow, reveal: boolean): ChatMessageView | null {
  if (row.role === "user") {
    const text = readUserText(row.content);
    if (!text) return null;
    return {
      id: row.id,
      role: "user",
      text,
      locked: false,
      createdAt: row.createdAt,
    };
  }
  const answer = readStoredAnswer(row.content);
  if (!answer) return null;
  return toChatMessageView(answer, {
    unlocked: row.locked ? reveal : true,
    id: row.id,
    createdAt: row.createdAt,
  });
}

async function loadMessageViews(
  db: ChatDb,
  threadId: string,
  reveal: boolean,
  owner?: OwnedReader,
) {
  const query = db
    .from("saju_chat_messages")
    .select(owner ? ownedMessageColumns : "*")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  const { data, error } = await (owner
    ? whereMessageOwner(query, owner)
    : query);
  if (error) failDb(error);
  if (!Array.isArray(data)) return [];
  const views: ChatMessageView[] = [];
  for (const item of data) {
    const row = readMessage(item);
    if (!row) continue;
    const view = messageView(row, reveal);
    if (view) views.push(view);
  }
  return views;
}

async function buildRoom(
  db: ChatDb,
  characterKey: SajuChatCharacterKey,
  userId: string | null,
  thread: ThreadRow | null,
  owner?: OwnedReader,
) {
  const passes = userId ? await loadPasses(db, userId) : [];
  const facts = describeRoom(thread, userId !== null, passes, Date.now());
  let passRefundStatus: PassRefundStatus | null = null;
  if (thread && !facts.reveal) {
    if (passes.some((pass) => pass.paymentStatus === "refund_pending")) {
      passRefundStatus = "refund_pending";
    } else if (
      passes.some((pass) => pass.paymentStatus === "partially_refunded")
    ) {
      passRefundStatus = "partially_refunded";
    }
  }
  const messages = thread
    ? await loadMessageViews(db, thread.id, facts.reveal, owner)
    : [];
  return {
    characterKey: thread?.characterKey ?? characterKey,
    threadId: thread?.id ?? null,
    state: facts.state,
    messages,
    passRemaining: facts.passRemaining,
    passRefundStatus,
    isMember: userId !== null,
  } satisfies ChatRoomData;
}

async function roomFor(characterKey: SajuChatCharacterKey) {
  const user = await sessionUserId();
  const memberId = typeof user === "string" ? user : null;
  const guestHash = await currentGuestHash();
  const db = adminDb();
  const thread = await findThread(db, characterKey, memberId, guestHash);
  if (memberId && thread) await settleStalePassUses(db, memberId);
  return buildRoom(db, characterKey, memberId, thread);
}

export async function loadChatRoom(
  characterKey: SajuChatCharacterKey,
): Promise<ChatRoomData> {
  const key = readCharacter(characterKey);
  if (!key) return emptyRoom("mago", false);
  try {
    return await roomFor(key);
  } catch (error) {
    logCaught(error);
    return emptyRoom(key, false);
  }
}

async function insertThread(
  db: ChatDb,
  input: {
    userId: string | null;
    guestHash: string | null;
    characterKey: SajuChatCharacterKey;
    gender: SajuChatGender;
    birth: SajuInput;
    chart: SajuChart;
  },
) {
  const version = input.chart.version;
  if (
    typeof version !== "string" ||
    version.length < 1 ||
    version.length > 40
  ) {
    logCode("chart");
    return false;
  }
  const { error } = await db
    .from("saju_chat_threads")
    .insert({
      user_id: input.userId,
      guest_key_hash: input.guestHash,
      character_key: input.characterKey,
      gender: input.gender,
      birth_input: input.birth,
      chart: input.chart,
      chart_version: version,
      free_question_used: false,
    })
    .select("id")
    .single();
  if (error) {
    logCode(errorCode(error));
    return false;
  }
  return true;
}

export async function openChatThread(
  characterKey: unknown,
  gender: unknown,
  birth: unknown,
): Promise<StartChatResult> {
  const key = readCharacter(characterKey);
  const parsedGender = readGender(gender);
  const prepared = prepareBirth(birth);
  if (!key || !parsedGender || !prepared) {
    return { ok: false, error: "invalid" };
  }
  const user = await sessionUserId();
  if (user === "unavailable") return { ok: false, error: "invalid" };
  const guestHash = await ensureGuestHash();
  if (!user && !guestHash) return { ok: false, error: "invalid" };
  try {
    const db = adminDb();
    const existing = await findThread(db, key, user, guestHash);
    if (!existing) {
      const inserted = await insertThread(db, {
        userId: user,
        guestHash,
        characterKey: key,
        gender: parsedGender,
        birth: prepared.birth,
        chart: prepared.chart,
      });
      if (!inserted) return { ok: false, error: "invalid" };
    }
    return { ok: true, room: await roomFor(key) };
  } catch (error) {
    logCaught(error);
    return { ok: false, error: "invalid" };
  }
}

function whereSendThread(
  query: Query,
  threadId: string,
  characterKey: SajuChatCharacterKey,
  owner: OwnedReader,
) {
  return whereOwner(
    query.eq("id", threadId).eq("character_key", characterKey),
    owner,
  );
}

async function findSendThread(
  db: ChatDb,
  threadId: string,
  characterKey: SajuChatCharacterKey,
  owner: OwnedReader,
) {
  const { data, error } = await whereSendThread(
    db.from("saju_chat_threads").select("*"),
    threadId,
    characterKey,
    owner,
  ).maybeSingle();
  if (error) failDb(error);
  const thread = readThread(data);
  if (thread?.id !== threadId || thread.characterKey !== characterKey) {
    return null;
  }
  const rowOwner = readOwnerFields(data as Record<string, unknown>);
  return rowOwner && sameOwner(rowOwner, owner) ? thread : null;
}

async function claimFree(db: ChatDb, thread: ThreadRow, owner: OwnedReader) {
  const { data, error } = await whereSendThread(
    db.from("saju_chat_threads").update({ free_question_used: true }),
    thread.id,
    thread.characterKey,
    owner,
  )
    .eq("free_question_used", false)
    .select("id");
  if (error) failDb(error);
  return Array.isArray(data) && data.length > 0;
}

async function clearFree(db: ChatDb, threadId: string) {
  const { error } = await db
    .from("saju_chat_threads")
    .update({ free_question_used: false })
    .eq("id", threadId)
    .select("id");
  if (error) logCode(errorCode(error));
}

async function settleStalePassUses(db: ChatDb, userId: string) {
  try {
    const { error } = await db.rpc("settle_stale_saju_chat_pass_uses", {
      p_user_id: userId,
      p_before: new Date(Date.now() - STALE_PASS_USE_MS).toISOString(),
    });
    if (error) logCode(errorCode(error));
  } catch (error) {
    logCode(errorCode(error));
  }
}

async function hasPassUse(
  db: ChatDb,
  userId: string,
  threadId: string,
  requestId: string,
) {
  const { data, error } = await db
    .from("saju_chat_pass_uses")
    .select("request_id")
    .eq("request_id", requestId)
    .eq("user_id", userId)
    .eq("thread_id", threadId)
    .maybeSingle();
  if (error) failDb(error);
  return data != null;
}

async function beginPassUse(
  db: ChatDb,
  userId: string,
  threadId: string,
  requestId: string,
) {
  const { data, error } = await db.rpc("begin_saju_chat_pass_use", {
    p_request_id: requestId,
    p_user_id: userId,
    p_thread_id: threadId,
    p_now: new Date().toISOString(),
  });
  if (error) failDb(error);
  if (Array.isArray(data)) {
    if (data.length === 0) return null;
    const row = data[0] as { use_state?: unknown; pass_id?: unknown } | null;
    switch (row?.use_state) {
      case "started":
      case "in_progress":
      case "committed":
      case "released":
        if (readUuid(row.pass_id)) return row.use_state;
    }
  }
  logCode("pass_use_row");
  throw new Error("saju-chat");
}

async function loadCommittedRoom(
  db: ChatDb,
  thread: ThreadRow,
  owner: { kind: "member"; userId: string },
  requestId: string,
): Promise<SendChatResult> {
  const { data, error } = await whereMessageOwner(
    db
      .from("saju_chat_messages")
      .select(ownedMessageColumns)
      .eq("thread_id", thread.id)
      .eq("role", "assistant")
      .eq("pass_request_id", requestId),
    owner,
  ).maybeSingle();
  if (error) failDb(error);
  const row = readMessage(data);
  const answer = row?.role === "assistant" ? messageView(row, false) : null;
  if (!answer) {
    logCode("pass_answer_row");
    return { ok: false, error: "ai_failed" };
  }
  const room = await buildRoom(
    db,
    thread.characterKey,
    owner.userId,
    thread,
    owner,
  );
  if (!room.messages.some((message) => message.id === answer.id)) {
    room.messages.push(answer);
  }
  return { ok: true, room };
}

async function releasePass(db: ChatDb, requestId: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let code: string;
    try {
      const { error } = await db.rpc("release_saju_chat_pass_use", {
        p_request_id: requestId,
      });
      if (!error) return;
      code = errorCode(error);
    } catch (error) {
      code = errorCode(error);
    }
    if (attempt === 1) logCode(code);
  }
}

async function everPaid(db: ChatDb, userId: string) {
  const passes = await loadPasses(db, userId);
  return passes.some((pass) => pass.paymentStatus === "paid");
}

function historyTurn(value: unknown): SajuChatHistoryTurn | null {
  const row = readMessage(value);
  if (!row) return null;
  if (row.role === "user") {
    const text = readUserText(row.content);
    return text ? { role: "user", text } : null;
  }
  const answer = readStoredAnswer(row.content);
  return answer ? { role: "assistant", ...answer } : null;
}

async function loadHistory(db: ChatDb, threadId: string) {
  const { data, error } = await db
    .from("saju_chat_messages")
    .select("*")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  if (error) failDb(error);
  if (!Array.isArray(data)) return [];
  const turns: SajuChatHistoryTurn[] = [];
  for (const item of data) {
    const turn = historyTurn(item);
    if (turn) turns.push(turn);
  }
  return turns;
}

async function callModel(
  request: AiJsonRequest,
): Promise<AiJsonResult<unknown>> {
  try {
    return await generateJson(request);
  } catch {
    return {
      ok: false,
      error: "provider_error",
      message: "",
      provider: "mock",
      model: "unknown",
      latencyMs: 0,
    };
  }
}

async function rememberUsage(result: AiJsonResult<unknown>) {
  try {
    await recordAiUsage({
      kind: "chat",
      orderId: null,
      result,
      promptVersion: CHAT_PROMPT_VERSION,
    });
  } catch {
    logCode("usage");
  }
}

async function composeAnswer(
  db: ChatDb,
  thread: ThreadRow,
  question: string,
  saving: { requestId: string | null; owner: OwnedReader },
) {
  const [history, names] = await Promise.all([
    loadHistory(db, thread.id),
    getSajuCharacterNames().catch(() => defaultSajuCharacterNames),
  ]);
  const built = buildChatRequest({
    characterKey: thread.characterKey,
    characterName: names[thread.characterKey],
    chart: thread.chart,
    gender: thread.gender,
    history,
    question,
  });
  if (!built.ok) return "ai_failed";
  const result = await callModel(built.request);
  await rememberUsage(result);
  if (!result.ok) return "ai_failed";
  const parsed = parseChatAnswer(result.data);
  if (!parsed.ok) return "ai_failed";
  // AI 응답을 기다리는 동안 방이 삭제되거나 소유자가 바뀔 수 있다.
  const current = await findSendThread(
    db,
    thread.id,
    thread.characterKey,
    saving.owner,
  );
  if (!current) return "thread_unavailable";
  const now = new Date();
  const { error } = saving.requestId
    ? await db.rpc("save_saju_chat_pass_answer", {
        p_request_id: saving.requestId,
        p_thread_id: thread.id,
        p_question: question,
        p_answer: parsed.answer,
        p_prompt_version: CHAT_PROMPT_VERSION,
      })
    : await db
        .from("saju_chat_messages")
        .insert([
          {
            thread_id: thread.id,
            role: "user",
            content: { text: question },
            locked: false,
            pass_id: null,
            prompt_version: null,
            created_at: now.toISOString(),
          },
          {
            thread_id: thread.id,
            role: "assistant",
            content: parsed.answer,
            locked: true,
            pass_id: null,
            prompt_version: CHAT_PROMPT_VERSION,
            created_at: new Date(now.getTime() + 1).toISOString(),
          },
        ])
        .select("id");
  if (error) {
    logCode(errorCode(error));
    return "ai_failed";
  }
  try {
    const touched = await whereSendThread(
      db
        .from("saju_chat_threads")
        .update({ last_used_at: new Date(now.getTime() + 1).toISOString() }),
      thread.id,
      thread.characterKey,
      saving.owner,
    ).select("id");
    if (touched.error) logCode(errorCode(touched.error));
  } catch (error) {
    logCaught(error);
    // 답변과 차감은 이미 확정됐다. 복구 함수는 null을 반환한다.
    if (saving.requestId) await releasePass(db, saving.requestId);
  }
  return null;
}

export async function askChatQuestion(
  characterKey: unknown,
  requestedThreadId: unknown,
  question: unknown,
  requestedId: unknown,
  allowPass: boolean,
): Promise<SendChatResult> {
  const key = readCharacter(characterKey);
  const threadId = readUuid(requestedThreadId);
  if (!key || !threadId) return { ok: false, error: "thread_unavailable" };
  const text = readQuestion(question);
  const requestId = readUuid(requestedId);
  if (!text || !requestId || typeof allowPass !== "boolean") {
    return { ok: false, error: "invalid" };
  }
  const owner = await readChatOwner();
  if (owner.kind !== "member" && owner.kind !== "guest") {
    return { ok: false, error: "thread_unavailable" };
  }
  const user = owner.kind === "member" ? owner.userId : null;
  const db = adminDb();
  let claimed = false;
  let startedRequestId: string | null = null;
  let committed = false;
  let freeAttemptHash: string | null = null;
  try {
    let thread = await findSendThread(db, threadId, key, owner);
    if (!thread) return { ok: false, error: "thread_unavailable" };
    // 새 방에서 상담권으로 보낸 요청도 무료 제한이 풀린 뒤에는 기존 답변을 돌려준다.
    const passReplay =
      user && (!thread.freeQuestionUsed || !allowPass)
        ? await hasPassUse(db, user, threadId, requestId)
        : false;
    let freeBlocked: ChatFreeLimitAlert | "monthly_limit" | null = null;
    if (!thread.freeQuestionUsed && !passReplay) {
      const gate = await allowChatFreeQuestion();
      if (!gate.ok) {
        if (gate.error === "unavailable")
          return { ok: false, error: "ai_failed" };
        freeBlocked = { code: gate.error, retryAt: gate.retryAt };
      } else {
        freeAttemptHash = gate.clientKeyHash;
        claimed = await claimFree(db, thread, owner);
        if (!claimed) {
          thread = await findSendThread(db, threadId, key, owner);
          if (!thread) return { ok: false, error: "thread_unavailable" };
        } else if (await isMonthlyLimitReached(undefined, logCode)) {
          await clearFree(db, threadId);
          claimed = false;
          freeBlocked = "monthly_limit";
        }
      }
    }

    if (!claimed) {
      if (freeBlocked && owner.kind === "guest") {
        return { ok: false, error: freeBlocked };
      }
      // 응답을 잃은 무료 질문을 다시 보내도 상담권을 차감하지 않는다.
      if (!allowPass && !freeBlocked && !passReplay) {
        return { ok: false, error: "thread_unavailable" };
      }
      if (owner.kind !== "member") return { ok: false, error: "need_login" };
      const user = owner.userId;
      await settleStalePassUses(db, user);
      const useState = await beginPassUse(db, user, thread.id, requestId);
      if (useState === null) {
        if (freeBlocked) return { ok: false, error: freeBlocked };
        if (passReplay) return { ok: false, error: "ai_failed" };
        const bought = await everPaid(db, user);
        return { ok: false, error: bought ? "pass_empty" : "free_used" };
      }
      if (useState === "in_progress" || useState === "released") {
        return { ok: false, error: useState };
      }
      if (useState === "committed") {
        return await loadCommittedRoom(db, thread, owner, requestId);
      }
      startedRequestId = requestId;
    }

    const saveError = await composeAnswer(db, thread, text, {
      requestId: startedRequestId,
      owner,
    });
    if (saveError) {
      if (claimed) await clearFree(db, threadId);
      if (startedRequestId) await releasePass(db, startedRequestId);
      return { ok: false, error: saveError };
    }
    committed = true;
    if (claimed) {
      await recordChatFreeAttempt(owner, freeAttemptHash);
    }
    return {
      ok: true,
      room: await buildRoom(
        db,
        key,
        user,
        claimed ? { ...thread, freeQuestionUsed: true } : thread,
        owner,
      ),
    };
  } catch (error) {
    logCaught(error);
    if (claimed && !committed) await clearFree(db, threadId);
    if (startedRequestId && !committed) await releasePass(db, startedRequestId);
    return { ok: false, error: "ai_failed" };
  }
}

// 이전 대화 열람. 목록과 메시지는 소유 조건으로만 읽고, 쿠키를 만들거나 방을 고치지 않는다.
// 회원이 방을 열면 오래된 상담권 차감을 먼저 정리한다.
// 한 페이지를 넘는 기록은 같은 순서의 다음 페이지에서 읽는다.

export type ChatHistoryReader = "member" | "guest" | "none";

export type ChatHistoryItem = {
  id: string;
  characterKey: SajuChatCharacterKey;
  createdAt: string;
  lastUsedAt: string;
};

export type ChatHistoryRoomData = {
  threadId: string;
  characterKey: SajuChatCharacterKey;
  state: ChatRoomState;
  messages: ChatMessageView[];
  passRemaining: number | null;
  isMember: boolean;
  page: number;
  hasNext: boolean;
};

export type ChatHistoryListResult =
  | {
      ok: true;
      reader: "member" | "guest";
      items: ChatHistoryItem[];
      page: number;
      hasNext: boolean;
    }
  | { ok: true; reader: "none"; items: [] }
  | { ok: false; error: "unavailable" | "failed" };

export type ChatHistoryRoomResult =
  | {
      ok: true;
      reader: ChatHistoryReader;
      room: ChatHistoryRoomData | null;
    }
  | { ok: false; error: "unavailable" | "failed" };

type OwnedReader =
  { kind: "member"; userId: string } | { kind: "guest"; guestHash: string };

type ChatOwner = OwnedReader | { kind: "none" } | { kind: "unavailable" };

type HistoryIdentity = {
  id: string;
  characterKey: SajuChatCharacterKey;
  createdAt: string;
  lastUsedAt: string;
  userId: string | null;
  guestHash: string | null;
  freeQuestionUsed: boolean | null;
};

const historyListColumns =
  "id, character_key, created_at, last_used_at, user_id, guest_key_hash";
const historyRoomColumns =
  "id, character_key, free_question_used, created_at, last_used_at, user_id, guest_key_hash";
const ownedMessageColumns =
  "id, role, content, locked, created_at, saju_chat_threads!inner(user_id, guest_key_hash)";

export const chatHistoryPageSize = 20;
const historyPageMax = 9_999_999;

function readHash(value: unknown) {
  if (typeof value !== "string" || !hashPattern.test(value)) return null;
  return value;
}

function readOwnerFields(row: Record<string, unknown>) {
  const userId = row.user_id == null ? null : readUuid(row.user_id);
  if (row.user_id != null && !userId) return null;
  const guestHash =
    row.guest_key_hash == null ? null : readHash(row.guest_key_hash);
  if (row.guest_key_hash != null && !guestHash) return null;
  return { userId, guestHash };
}

function readHistoryIdentity(value: unknown): HistoryIdentity | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = readUuid(row.id);
  const characterKey = readCharacter(row.character_key);
  if (!id || !characterKey) return null;
  if (typeof row.created_at !== "string" || row.created_at.length < 1) {
    return null;
  }
  if (typeof row.last_used_at !== "string" || row.last_used_at.length < 1) {
    return null;
  }
  const owner = readOwnerFields(row);
  if (!owner) return null;
  return {
    id,
    characterKey,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    freeQuestionUsed:
      typeof row.free_question_used === "boolean"
        ? row.free_question_used
        : null,
    ...owner,
  };
}

function sameOwner(
  row: { userId: string | null; guestHash: string | null },
  owner: OwnedReader,
) {
  if (owner.kind === "member") return row.userId === owner.userId;
  return row.userId == null && row.guestHash === owner.guestHash;
}

function readEmbeddedOwner(value: unknown) {
  const record = Array.isArray(value) ? value[0] : value;
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return null;
  }
  return readOwnerFields(record as Record<string, unknown>);
}

function whereOwner(query: Query, owner: OwnedReader) {
  if (owner.kind === "member") return query.eq("user_id", owner.userId);
  return query.eq("guest_key_hash", owner.guestHash).is("user_id", null);
}

function whereMessageOwner(query: Query, owner: OwnedReader) {
  if (owner.kind === "member") {
    return query.eq("saju_chat_threads.user_id", owner.userId);
  }
  return query
    .eq("saju_chat_threads.guest_key_hash", owner.guestHash)
    .is("saju_chat_threads.user_id", null);
}

function readHistoryPage(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > historyPageMax) return null;
  return value;
}

function historyPageRange(page: number) {
  const from = (page - 1) * chatHistoryPageSize;
  return { from, to: from + chatHistoryPageSize };
}

async function readChatOwner(): Promise<ChatOwner> {
  const user = await sessionUserId();
  if (user === "unavailable") return { kind: "unavailable" };
  if (user) return { kind: "member", userId: user };
  const guestHash = await currentGuestHash();
  if (!guestHash) return { kind: "none" };
  return { kind: "guest", guestHash };
}

async function listOwnedThreads(db: ChatDb, owner: OwnedReader, page: number) {
  const { from, to } = historyPageRange(page);
  const query = whereOwner(
    db
      .from("saju_chat_threads")
      .select(historyListColumns)
      .order("last_used_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
    owner,
  );
  const { data, error } = await query;
  if (error) failDb(error);
  if (!Array.isArray(data)) {
    logCode("row");
    return null;
  }
  const items: ChatHistoryItem[] = [];
  for (const item of data.slice(0, chatHistoryPageSize)) {
    const row = readHistoryIdentity(item);
    if (!row || !sameOwner(row, owner)) continue;
    items.push({
      id: row.id,
      characterKey: row.characterKey,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
    });
  }
  return { items, hasNext: data.length > chatHistoryPageSize };
}

async function readOwnedThread(
  db: ChatDb,
  threadId: string,
  owner: OwnedReader,
) {
  const query = whereOwner(
    db.from("saju_chat_threads").select(historyRoomColumns).eq("id", threadId),
    owner,
  );
  const { data, error } = await query.maybeSingle();
  if (error) failDb(error);
  if (data == null) return null;
  const row = readHistoryIdentity(data);
  if (!row || row.freeQuestionUsed == null || !sameOwner(row, owner)) {
    return null;
  }
  return row;
}

async function loadOwnedMessageViews(
  db: ChatDb,
  threadId: string,
  owner: OwnedReader,
  reveal: boolean,
  page: number,
) {
  const { from, to } = historyPageRange(page);
  const query = whereMessageOwner(
    db
      .from("saju_chat_messages")
      .select(ownedMessageColumns)
      .eq("thread_id", threadId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
    owner,
  );
  const { data, error } = await query;
  if (error) failDb(error);
  if (!Array.isArray(data)) {
    logCode("row");
    return null;
  }
  const views: ChatMessageView[] = [];
  for (const item of data.slice(0, chatHistoryPageSize)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const embedded = readEmbeddedOwner(record.saju_chat_threads);
    if (!embedded || !sameOwner(embedded, owner)) continue;
    const row = readMessage(record);
    if (!row) continue;
    const view = messageView(row, reveal);
    if (view) views.push(view);
  }
  return { views, hasNext: data.length > chatHistoryPageSize };
}

export async function loadChatHistory(
  page: unknown = 1,
): Promise<ChatHistoryListResult> {
  try {
    const owner = await readChatOwner();
    if (owner.kind === "unavailable") {
      return { ok: false, error: "unavailable" };
    }
    if (owner.kind === "none") return { ok: true, reader: "none", items: [] };
    const index = readHistoryPage(page);
    if (index == null) return { ok: false, error: "failed" };
    const listed = await listOwnedThreads(adminDb(), owner, index);
    if (!listed) return { ok: false, error: "failed" };
    return {
      ok: true,
      reader: owner.kind,
      items: listed.items,
      page: index,
      hasNext: listed.hasNext,
    };
  } catch (error) {
    logCaught(error);
    return { ok: false, error: "failed" };
  }
}

export async function loadChatHistoryRoom(
  threadId: unknown,
  page: unknown = 1,
): Promise<ChatHistoryRoomResult> {
  try {
    const owner = await readChatOwner();
    if (owner.kind === "unavailable") {
      return { ok: false, error: "unavailable" };
    }
    if (owner.kind === "none") return { ok: true, reader: "none", room: null };
    const index = readHistoryPage(page);
    if (index == null) return { ok: false, error: "failed" };
    const id = readUuid(threadId);
    if (!id) return { ok: true, reader: owner.kind, room: null };
    const db = adminDb();
    const thread = await readOwnedThread(db, id, owner);
    if (!thread || thread.freeQuestionUsed == null) {
      return { ok: true, reader: owner.kind, room: null };
    }
    if (owner.kind === "member") await settleStalePassUses(db, owner.userId);
    const passes =
      owner.kind === "member" ? await loadPasses(db, owner.userId) : [];
    const facts = describeRoom(
      { freeQuestionUsed: thread.freeQuestionUsed },
      owner.kind === "member",
      passes,
      Date.now(),
    );
    const messages = await loadOwnedMessageViews(
      db,
      thread.id,
      owner,
      facts.reveal,
      index,
    );
    if (!messages) return { ok: false, error: "failed" };
    return {
      ok: true,
      reader: owner.kind,
      room: {
        threadId: thread.id,
        characterKey: thread.characterKey,
        state: facts.state,
        messages: messages.views,
        passRemaining: facts.passRemaining,
        isMember: owner.kind === "member",
        page: index,
        hasNext: messages.hasNext,
      },
    };
  } catch (error) {
    logCaught(error);
    return { ok: false, error: "failed" };
  }
}
