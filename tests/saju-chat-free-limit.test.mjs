import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const memberId = "10000000-0000-4000-8000-000000000002";
const questionText = "고유질문본문";
const clientIp = "203.0.113.10";
const proxyIp = "198.51.100.8";
const clientKeySecret = "saju-client-key-test-secret-32ch";
const otherClientKeySecret = "other-client-key-test-secret-32c";
process.env.SAJU_ACCESS_SECRET = clientKeySecret;
process.env.AI_MONTHLY_LIMIT_USD = "1";
const dayMs = 24 * 60 * 60 * 1000;
const birth = {
  calendar: "solar",
  year: 1992,
  month: 8,
  day: 15,
  isLeapMonth: false,
  hour: 14,
  minute: 30,
};

function readSource(name) {
  return readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

function load(specifier, adapters) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find(
      (item) => {
        try {
          return require("node:fs").statSync(item).isFile();
        } catch {
          return false;
        }
      },
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(
      readFileSync(filename, "utf8").replace(/\r\n/g, "\n"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name === "lunar-javascript") return require(name);
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const state = {
  threads: [],
  messages: [],
  passes: [],
  usage: [],
  attempts: [],
  passUses: new Map(),
  generates: 0,
  attemptSelectError: null,
  monthlyReadError: null,
  monthlyReads: 0,
};
const session = {
  data: { user: null },
  error: { name: "AuthSessionMissingError" },
};
const jar = { value: null };
const headerState = {
  value: new Headers(),
  explode: null,
};
const logs = [];
const consoleMethods = ["error", "info", "log", "warn", "debug"];
const originalConsole = new Map(
  consoleMethods.map((method) => [method, console[method]]),
);
let savedEnabled;
let savedChat;

function successResult() {
  return {
    ok: true,
    data: {
      conclusion: "올해는 서두르지 않는 편이 좋아요",
      reason: "숨은이유고유문장",
      timing: "올해 가을",
      advice: "한 가지부터 정리해 보세요",
      suggested_questions: ["가을은 어때요?"],
    },
    usage: { inputTokens: 11, outputTokens: 22, costUsd: 0.001 },
    provider: "mock",
    model: "mock",
    latencyMs: 4,
  };
}

let generateImpl = async () => successResult();

function reset() {
  state.threads = [];
  state.messages = [];
  state.passes = [];
  state.usage = [];
  state.attempts = [];
  state.passUses.clear();
  state.generates = 0;
  state.attemptSelectError = null;
  state.monthlyReadError = null;
  state.monthlyReads = 0;
  session.data = { user: null };
  session.error = { name: "AuthSessionMissingError" };
  jar.value = null;
  headerState.value = new Headers({
    "x-forwarded-for": `${clientIp}, ${proxyIp}`,
  });
  headerState.explode = null;
  logs.length = 0;
  generateImpl = async () => successResult();
  for (const method of consoleMethods) {
    console[method] = (...args) => {
      logs.push([method, ...args]);
    };
  }
  savedEnabled = process.env.AI_SAJU_ENABLED;
  savedChat = process.env.AI_SAJU_CHAT_ENABLED;
  process.env.AI_SAJU_ENABLED = "1";
  process.env.AI_SAJU_CHAT_ENABLED = "1";
}

function restore() {
  for (const method of consoleMethods) {
    console[method] = originalConsole.get(method);
  }
  if (savedEnabled === undefined) delete process.env.AI_SAJU_ENABLED;
  else process.env.AI_SAJU_ENABLED = savedEnabled;
  if (savedChat === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
  else process.env.AI_SAJU_CHAT_ENABLED = savedChat;
}

function match(row, filters) {
  return filters.every((filter) => {
    const prefix = "saju_chat_threads.";
    const joined = filter.column.startsWith(prefix);
    const source = joined
      ? state.threads.find((thread) => thread.id === row.thread_id)
      : row;
    const column = joined ? filter.column.slice(prefix.length) : filter.column;
    const value = source?.[column];
    if (filter.op === "is") return value == null;
    if (filter.op === "eq") return value === filter.value;
    if (typeof value !== "string" || typeof filter.value !== "string") {
      return false;
    }
    if (filter.op === "gt") return value > filter.value;
    if (filter.op === "gte") return value >= filter.value;
    if (filter.op === "lt") return value < filter.value;
    return false;
  });
}

function tableOf(name) {
  if (name === "saju_chat_threads") return state.threads;
  if (name === "saju_chat_messages") return state.messages;
  if (name === "saju_chat_passes") return state.passes;
  if (name === "ai_usage_log") return state.usage;
  if (name === "saju_chat_free_attempts") return state.attempts;
  if (name === "saju_chat_pass_uses") return [...state.passUses.values()];
  throw new Error(`unknown table ${name}`);
}

function execute(call) {
  if (call.table === "ai_usage_log" && call.op === "select") {
    state.monthlyReads += 1;
    if (state.monthlyReadError) {
      return { data: null, error: state.monthlyReadError };
    }
  }
  if (
    call.table === "saju_chat_free_attempts" &&
    call.op === "select" &&
    state.attemptSelectError
  ) {
    return { data: null, count: null, error: state.attemptSelectError };
  }
  const table = tableOf(call.table);
  if (call.op === "insert") {
    const list = Array.isArray(call.payload) ? call.payload : [call.payload];
    const now = new Date().toISOString();
    const saved = list.map((row) => ({
      user_id: null,
      guest_key_hash: null,
      free_question_used: false,
      locked: false,
      pass_id: null,
      prompt_version: null,
      created_at: now,
      last_used_at: now,
      ...row,
      id: typeof row.id === "string" ? row.id : randomUUID(),
    }));
    table.push(...saved);
    if (call.mode === "single") {
      if (saved.length !== 1) {
        return { data: null, error: { code: "PGRST116" } };
      }
      return { data: saved[0], error: null };
    }
    return { data: saved, error: null };
  }
  let rows = table.filter((row) => match(row, call.filters));
  if (call.op === "update") {
    for (const row of rows) Object.assign(row, call.payload);
  }
  if (call.order) {
    const { column, ascending } = call.order;
    rows = rows.slice().sort((left, right) => {
      const compared = String(left[column] ?? "").localeCompare(
        String(right[column] ?? ""),
      );
      return ascending ? compared : -compared;
    });
  }
  if (call.range) rows = rows.slice(call.range.from, call.range.to + 1);
  else if (typeof call.limit === "number") rows = rows.slice(0, call.limit);
  if (call.counted) {
    return {
      data: call.head ? null : rows,
      count: rows.length,
      error: null,
    };
  }
  if (call.mode === "maybeSingle") {
    if (rows.length > 1) return { data: null, error: { code: "PGRST116" } };
    return { data: rows[0] ?? null, error: null };
  }
  if (call.mode === "single") {
    if (rows.length !== 1) return { data: null, error: { code: "PGRST116" } };
    return { data: rows[0], error: null };
  }
  return { data: rows, error: null };
}

function builder(call) {
  let finished = null;
  const api = {
    select(columns, options) {
      call.columns = columns;
      call.head = options?.head === true;
      call.counted = options?.count === "exact";
      return api;
    },
    eq(column, value) {
      call.filters.push({ op: "eq", column, value });
      return api;
    },
    is(column, value) {
      call.filters.push({ op: "is", column, value });
      return api;
    },
    gt(column, value) {
      call.filters.push({ op: "gt", column, value });
      return api;
    },
    gte(column, value) {
      call.filters.push({ op: "gte", column, value });
      return api;
    },
    lt(column, value) {
      call.filters.push({ op: "lt", column, value });
      return api;
    },
    order(column, options) {
      call.order = { column, ascending: Boolean(options?.ascending) };
      return api;
    },
    limit(count) {
      call.limit = count;
      return api;
    },
    range(from, to) {
      call.range = { from, to };
      return api;
    },
    maybeSingle() {
      return settle("maybeSingle");
    },
    single() {
      return settle("single");
    },
    then(onFulfilled, onRejected) {
      return settle("await").then(onFulfilled, onRejected);
    },
  };
  function settle(mode) {
    if (!finished) {
      const snapshot = {
        ...call,
        filters: call.filters.map((filter) => ({ ...filter })),
        mode,
      };
      finished = Promise.resolve(execute(snapshot));
    }
    return finished;
  }
  return api;
}

function createAdminClient() {
  return {
    from(table) {
      const call = {
        table,
        op: "select",
        filters: [],
        payload: null,
        columns: "*",
        order: null,
        limit: null,
        counted: false,
        head: false,
      };
      return {
        select(columns, options) {
          call.op = "select";
          call.columns = columns;
          call.head = options?.head === true;
          call.counted = options?.count === "exact";
          return builder(call);
        },
        insert(payload) {
          call.op = "insert";
          call.payload = structuredClone(payload);
          return builder(call);
        },
        update(payload) {
          call.op = "update";
          call.payload = structuredClone(payload);
          return builder(call);
        },
      };
    },
    async rpc(fn, args) {
      if (fn === "settle_stale_saju_chat_pass_uses") {
        return { data: 0, error: null };
      }
      if (fn === "begin_saju_chat_pass_use") return beginPassUse(args);
      if (fn === "save_saju_chat_pass_answer") {
        const use = state.passUses.get(args.p_request_id);
        if (use?.status !== "consumed") {
          return { data: null, error: { code: "P0001" } };
        }
        use.status = "committed";
        const now = Date.now();
        const id = randomUUID();
        state.messages.push(
          {
            id: randomUUID(),
            thread_id: args.p_thread_id,
            role: "user",
            content: { text: args.p_question },
            locked: false,
            created_at: new Date(now).toISOString(),
          },
          {
            id,
            thread_id: args.p_thread_id,
            role: "assistant",
            content: args.p_answer,
            locked: false,
            pass_id: use.pass.id,
            pass_request_id: args.p_request_id,
            created_at: new Date(now + 1).toISOString(),
          },
        );
        return { data: id, error: null };
      }
      return { data: null, error: { code: "42883" } };
    },
  };
}

function beginPassUse(args) {
  const existing = state.passUses.get(args.p_request_id);
  if (existing) {
    return {
      data: [
        {
          pass_id: existing.pass.id,
          use_state:
            existing.status === "consumed" ? "in_progress" : existing.status,
        },
      ],
      error: null,
    };
  }
  const now = Date.parse(args.p_now);
  const candidates = state.passes.filter((pass) => {
    if (pass.user_id !== args.p_user_id) return false;
    if (pass.payment_status !== "paid") return false;
    const expires = Date.parse(pass.expires_at);
    if (!Number.isFinite(expires) || expires <= now) return false;
    return pass.questions_total - pass.questions_used > 0;
  });
  if (candidates.length < 1) return { data: [], error: null };
  candidates.sort(
    (left, right) => Date.parse(left.expires_at) - Date.parse(right.expires_at),
  );
  const pass = candidates[0];
  pass.questions_used += 1;
  state.passUses.set(args.p_request_id, {
    request_id: args.p_request_id,
    user_id: args.p_user_id,
    thread_id: args.p_thread_id,
    status: "consumed",
    pass,
  });
  const remaining = pass.questions_total - pass.questions_used;
  return {
    data: [{ pass_id: pass.id, remaining, use_state: "started" }],
    error: null,
  };
}

async function createClient() {
  return {
    auth: {
      async getUser() {
        return session;
      },
    },
  };
}

async function cookies() {
  return {
    get(name) {
      if (name !== "saju_chat_guest" || jar.value == null) return undefined;
      return { name, value: jar.value };
    },
    set(name, value) {
      if (name === "saju_chat_guest") jar.value = value;
    },
  };
}

async function headers() {
  if (headerState.explode) throw headerState.explode;
  return headerState.value;
}

async function generateJson() {
  state.generates += 1;
  return generateImpl();
}

const adapters = {
  "next/headers": { cookies, headers },
  "next/cache": { cacheLife() {}, cacheTag() {} },
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/public": {
    createPublicClient: () => ({
      from: () => ({ select: async () => ({ data: [], error: null }) }),
    }),
  },
  "@/lib/supabase/server": { createClient },
  "@/lib/ai": { generateJson },
};

const limit = load("../lib/ai-saju/lookup-limit.ts", adapters);
const free = load("../lib/ai-saju/chat/free-limit.ts", adapters);
const { startChatThreadAction, sendChatQuestionAction: sendQuestion } = load(
  "../lib/ai-saju/chat/actions.ts",
  adapters,
);

function sendChatQuestionAction(key, threadId, text) {
  return sendQuestion(key, threadId, text, randomUUID());
}

function signIn() {
  session.data = { user: { id: memberId } };
  session.error = null;
}

function chatHash(raw = clientIp) {
  return limit.hashChatFreeClientKey(raw);
}

function hmacClientKey(secret, raw) {
  const key = createHmac("sha256", secret).update("client-key").digest();
  return createHmac("sha256", key).update(raw).digest("hex");
}

function seedAttempt(hash, createdAt) {
  state.attempts.push({
    id: randomUUID(),
    client_key_hash: hash,
    created_at: createdAt,
  });
}

function seedMonthlyCost(cost) {
  state.usage.push({
    id: randomUUID(),
    kind: "report",
    cost_usd: cost,
    created_at: new Date().toISOString(),
  });
}

function seedPass() {
  const row = {
    id: randomUUID(),
    user_id: memberId,
    amount: 9900,
    questions_total: 10,
    questions_used: 0,
    payment_status: "paid",
    payment_id: randomUUID(),
    paid_at: "2026-12-04T00:00:00.000Z",
    expires_at: "2099-01-01T00:00:00.000Z",
    created_at: "2026-12-04T00:00:00.000Z",
  };
  state.passes.push(row);
  return row;
}

async function openRoom(character = "mago") {
  const started = await startChatThreadAction(character, "female", birth);
  assert.equal(started.ok, true);
  return started.room.threadId;
}

function loggedText() {
  return JSON.stringify(logs);
}

function assertNoSecret(extra = "") {
  const text = loggedText() + extra;
  assert.equal(text.includes(clientIp), false);
  assert.equal(text.includes(proxyIp), false);
  assert.equal(text.includes(questionText), false);
  assert.equal(text.includes("1992-08-15"), false);
  assert.equal(text.includes("header-store-down"), false);
}

test("대화용 해시는 결과지 조회 해시와 다르다", () => {
  const source = readSource("lib/ai-saju/lookup-limit.ts");
  const hashStart = source.indexOf("export function hashClientKey");
  const chatStart = source.indexOf("export function hashChatFreeClientKey");
  assert.equal(hashStart >= 0, true);
  assert.equal(chatStart > hashStart, true);
  assert.equal(
    source.slice(hashStart, chatStart).includes("chat-free:"),
    false,
  );
  assert.match(
    source.slice(chatStart),
    /hashClientKey\(`chat-free:\$\{raw\}`\)/,
  );
  const previous = process.env.SAJU_ACCESS_SECRET;
  process.env.SAJU_ACCESS_SECRET = clientKeySecret;
  try {
    const lookupHash = limit.hashClientKey(clientIp);
    const chat = chatHash();
    assert.equal(chat, hmacClientKey(clientKeySecret, `chat-free:${clientIp}`));
    assert.match(lookupHash, /^[0-9a-f]{64}$/);
    assert.match(chat, /^[0-9a-f]{64}$/);
    assert.equal(chat, chatHash());
    assert.equal(chat, limit.hashClientKey(`chat-free:${clientIp}`));
    assert.notEqual(
      chat,
      createHash("sha256").update(`chat-free:${clientIp}`).digest("hex"),
    );
    assert.notEqual(
      chat,
      createHmac("sha256", clientKeySecret)
        .update(`chat-free:${clientIp}`)
        .digest("hex"),
    );
    assert.notEqual(chat, lookupHash);
    assert.notEqual(
      lookupHash,
      createHash("sha256").update(clientIp).digest("hex"),
    );
    process.env.SAJU_ACCESS_SECRET = otherClientKeySecret;
    assert.notEqual(chat, chatHash());
    assert.equal(free.FREE_QUESTION_DAILY_LIMIT, 20);
    assertNoSecret(`${lookupHash}${chat}`);
  } finally {
    process.env.SAJU_ACCESS_SECRET = previous;
  }
});

test("비밀값이 없으면 대화 무료 제한을 건너뛰고 코드만 남긴다", async () => {
  reset();
  const previous = process.env.SAJU_ACCESS_SECRET;
  try {
    process.env.SAJU_ACCESS_SECRET = clientKeySecret;
    const hash = chatHash();
    const now = new Date("2026-12-04T15:00:00.000Z");
    for (let index = 0; index < 5; index += 1) {
      seedAttempt(hash, now.toISOString());
    }
    delete process.env.SAJU_ACCESS_SECRET;
    logs.length = 0;
    const missing = await free.allowChatFreeQuestion(now);
    assert.deepEqual(missing, { ok: true, clientKeyHash: null });
    assert.deepEqual(logs, [["error", "client_key_secret_missing"]]);
    assert.equal(state.attempts.length, 5);
    assertNoSecret();

    logs.length = 0;
    process.env.SAJU_ACCESS_SECRET = " \t ";
    const blank = await free.allowChatFreeQuestion(now);
    assert.deepEqual(blank, { ok: true, clientKeyHash: null });
    assert.deepEqual(logs, [["error", "client_key_secret_missing"]]);
    assert.equal(state.attempts.length, 5);
    assertNoSecret();
  } finally {
    process.env.SAJU_ACCESS_SECRET = previous;
    restore();
  }
});

test("같은 IP의 쿠키 3개가 각각 첫 질문을 받고 같은 쿠키는 상담사마다 한 번만 받는다", async () => {
  reset();
  try {
    const guests = new Set();
    for (let index = 1; index <= 3; index += 1) {
      jar.value = null;
      const threadId = await openRoom();
      guests.add(state.threads.at(-1).guest_key_hash);
      const sent = await sendChatQuestionAction("mago", threadId, questionText);
      assert.equal(sent.ok, true);
      assert.equal(await openRoom(), threadId);
      assert.deepEqual(
        await sendChatQuestionAction("mago", threadId, questionText),
        { ok: false, error: "need_login" },
      );
    }
    assert.equal(guests.size, 3);
    const otherRoom = await openRoom("todak");
    assert.equal(
      (await sendChatQuestionAction("todak", otherRoom, questionText)).ok,
      true,
    );
    const hashes = state.attempts.map((row) => row.client_key_hash);
    assert.equal(hashes.filter((hash) => hash === chatHash()).length, 4);
    for (const guest of guests) {
      const expected = createHash("sha256")
        .update(`chat-free:guest:${guest}`)
        .digest("hex");
      assert.equal(hashes.includes(expected), true);
    }
    assert.equal(new Set(hashes).size, 4);
    assert.equal(state.generates, 4);
    assertNoSecret(JSON.stringify(state.attempts));
  } finally {
    restore();
  }
});

test("같은 IP의 20번째 무료 답변까지 허용하고 비회원과 상담권 없는 회원에게 재개 시각을 알린다", async () => {
  reset();
  try {
    const hash = chatHash();
    const oldest = Date.now() - dayMs / 2;
    for (let index = 18; index >= 0; index -= 1) {
      seedAttempt(hash, new Date(oldest + index * 1000).toISOString());
    }
    assert.equal(
      (await sendChatQuestionAction("mago", await openRoom(), questionText)).ok,
      true,
    );
    const expected = {
      ok: false,
      error: {
        code: "free_limit",
        retryAt: new Date(oldest + dayMs).toISOString(),
      },
    };
    const blockedRoom = await openRoom("todak");
    for (const member of [false, true]) {
      if (member) signIn();
      assert.equal(await openRoom("todak"), blockedRoom);
      assert.deepEqual(
        await sendQuestion(
          "todak",
          blockedRoom,
          questionText,
          randomUUID(),
          false,
        ),
        expected,
      );
      assert.equal(state.threads.at(-1).free_question_used, false);
    }
    assert.equal(
      state.attempts.filter((row) => row.client_key_hash === hash).length,
      20,
    );
    assert.equal(state.generates, 1);
  } finally {
    restore();
  }
});

test("24시간 경계의 무료 질문 기록은 세지 않는다", async () => {
  reset();
  try {
    const now = new Date("2026-12-04T15:00:00.000Z");
    const hash = chatHash();
    const expired = new Date(now.getTime() - dayMs).toISOString();
    const oldest = new Date(now.getTime() - dayMs + 1);
    for (let index = 0; index < 20; index += 1) {
      seedAttempt(hash, expired);
    }
    assert.deepEqual(await free.allowChatFreeQuestion(now), {
      ok: true,
      clientKeyHash: hash,
    });
    for (let index = 0; index < 20; index += 1) {
      seedAttempt(hash, oldest.toISOString());
    }
    assert.deepEqual(await free.allowChatFreeQuestion(now), {
      ok: false,
      error: "free_limit",
      retryAt: new Date(oldest.getTime() + dayMs).toISOString(),
    });
  } finally {
    restore();
  }
});

test("AI가 실패하면 무료 질문 기록을 남기지 않는다", async () => {
  reset();
  try {
    generateImpl = async () => ({
      ok: false,
      error: "provider_error",
      message: "",
      provider: "mock",
      model: "mock",
      latencyMs: 4,
    });
    const threadId = await openRoom();
    const failed = await sendChatQuestionAction("mago", threadId, questionText);
    assert.deepEqual(failed, { ok: false, error: "ai_failed" });
    assert.equal(state.threads[0].free_question_used, false);
    assert.equal(state.attempts.length, 0);
    assert.equal(state.messages.length, 0);
    generateImpl = async () => successResult();
    const sent = await sendChatQuestionAction("mago", threadId, questionText);
    assert.equal(sent.ok, true);
    assert.equal(state.attempts.length, 2);
    assert.equal(state.attempts[1].client_key_hash, chatHash());
  } finally {
    restore();
  }
});

test("월 비용 한도 미만이면 무료 답변과 접속 기록을 남긴다", async () => {
  reset();
  try {
    seedMonthlyCost("0.999999");
    const threadId = await openRoom();
    assert.equal(
      (await sendChatQuestionAction("mago", threadId, questionText)).ok,
      true,
    );
    assert.equal(state.monthlyReads, 1);
    assert.equal(state.generates, 1);
    assert.equal(state.threads[0].free_question_used, true);
    assert.equal(state.messages[1].locked, true);
    assert.ok(state.attempts.some((row) => row.client_key_hash === chatHash()));
  } finally {
    restore();
  }
});

test("월 한도에 닿으면 비회원과 상담권 없는 회원의 무료 질문을 되돌린다", async () => {
  reset();
  try {
    seedMonthlyCost("1.000000");
    const guestThreadId = await openRoom();
    const stopped = { ok: false, error: "monthly_limit" };
    assert.deepEqual(
      await sendChatQuestionAction("mago", guestThreadId, questionText),
      stopped,
    );

    signIn();
    const memberThreadId = await openRoom("todak");
    const requestId = randomUUID();
    const send = () =>
      sendQuestion("todak", memberThreadId, questionText, requestId, false);
    assert.deepEqual(await send(), stopped);
    assert.deepEqual(await send(), stopped);
    assert.deepEqual(
      state.threads.map((thread) => thread.free_question_used),
      [false, false],
    );
    assert.equal(state.monthlyReads, 3);
    assert.equal(state.generates, 0);
    assert.equal(state.messages.length, 0);
    assert.equal(state.attempts.length, 0);
    assert.equal(state.usage.length, 1);
    assert.equal(state.passUses.size, 0);

    state.usage = [];
    assert.equal((await send()).ok, true);
    assert.equal(state.threads[1].free_question_used, true);
  } finally {
    restore();
  }
});

test("월 비용 집계가 실패하면 무료 질문을 막고 오류 코드만 기록한다", async () => {
  reset();
  try {
    const threadId = await openRoom();
    state.monthlyReadError = { code: "42P01", message: questionText };
    assert.deepEqual(
      await sendChatQuestionAction("mago", threadId, questionText),
      { ok: false, error: "monthly_limit" },
    );
    assert.equal(state.monthlyReads, 1);
    assert.equal(state.threads[0].free_question_used, false);
    assert.equal(state.generates, 0);
    assert.equal(state.attempts.length, 0);
    assert.deepEqual(logs, [["error", "saju-chat", "42P01"]]);
  } finally {
    restore();
  }
});

test("월 한도에 닿아도 상담권으로 답하고 같은 요청은 한 번만 차감한다", async () => {
  reset();
  try {
    signIn();
    seedMonthlyCost("2.000000");
    const pass = seedPass();
    const usedThreadId = await openRoom();
    state.threads[0].free_question_used = true;
    const paid = await sendChatQuestionAction(
      "mago",
      usedThreadId,
      questionText,
    );
    assert.equal(paid.ok, true);
    assert.equal(state.monthlyReads, 0);

    const freshThreadId = await openRoom("todak");
    const requestId = randomUUID();
    const send = () =>
      sendQuestion("todak", freshThreadId, questionText, requestId, false);
    const first = await send();
    assert.equal(first.ok, true);
    assert.equal(first.room.messages[1].locked, false);
    assert.equal(state.threads[1].free_question_used, false);
    assert.equal(state.monthlyReads, 1);
    assert.equal(state.attempts.length, 0);

    assert.deepEqual(await send(), first);
    assert.equal(state.monthlyReads, 1);
    assert.equal(pass.questions_used, 2);
    assert.equal(state.generates, 2);
  } finally {
    restore();
  }
});

test("상담권 회원은 무료를 쓴 방과 IP 한도에 막힌 새 방에서 질문하고 요청 ID를 재사용한다", async () => {
  reset();
  try {
    signIn();
    const threadId = await openRoom();
    state.threads[0].free_question_used = true;
    const pass = seedPass();
    const hash = chatHash();
    for (let index = 0; index < 20; index += 1) {
      seedAttempt(hash, new Date().toISOString());
    }
    const sent = await sendChatQuestionAction("mago", threadId, questionText);
    assert.equal(sent.ok, true);
    assert.equal(state.attempts.length, 20);
    assert.equal(sent.room.messages.length, 2);
    assert.equal(
      state.attempts.every((row) => row.client_key_hash === hash),
      true,
    );
    assert.equal(pass.questions_used, 1);
    assert.equal(state.generates, 1);
    assert.equal(sent.room.state, "pass_active");

    const fresh = await openRoom("todak");
    const requestId = randomUUID();
    const send = () =>
      sendQuestion("todak", fresh, questionText, requestId, false);
    const first = await send();
    assert.equal(first.ok, true);
    assert.equal(first.room.messages[1].locked, false);
    assert.equal(state.threads.at(-1).free_question_used, false);
    assert.equal(state.attempts.length, 20);

    state.attempts = [];
    assert.deepEqual(await send(), first);
    assert.equal(pass.questions_used, 2);
    assert.equal(state.generates, 2);

    const freeId = randomUUID();
    const sendFree = () =>
      sendQuestion("todak", fresh, questionText, freeId, false);
    assert.equal((await sendFree()).ok, true);
    assert.equal(state.threads.at(-1).free_question_used, true);
    const ownerHash = createHash("sha256")
      .update(`chat-free:member:${memberId}`)
      .digest("hex");
    assert.deepEqual(
      state.attempts.map((row) => row.client_key_hash),
      [ownerHash, hash],
    );
    assert.deepEqual(await sendFree(), {
      ok: false,
      error: "thread_unavailable",
    });
    assert.equal((await send()).ok, true);
    assert.equal(state.generates, 3);
    assert.equal(pass.questions_used, 2);
  } finally {
    restore();
  }
});

test("접속 키를 만들 수 없으면 막지 않고 코드만 남긴다", async () => {
  reset();
  try {
    const threadId = await openRoom();
    const unknownHash = chatHash("unknown");
    for (let index = 0; index < 5; index += 1) {
      seedAttempt(unknownHash, new Date().toISOString());
    }
    headerState.value = new Headers();
    logs.length = 0;
    const empty = await sendChatQuestionAction("mago", threadId, questionText);
    assert.equal(empty.ok, true);
    assert.equal(state.attempts.length, 6);
    assert.deepEqual(logs, [["error", "chat_free_limit_no_key"]]);
    assertNoSecret();

    state.threads[0].free_question_used = false;
    headerState.explode = new Error("header-store-down 203.0.113.10");
    logs.length = 0;
    const thrown = await sendChatQuestionAction("mago", threadId, questionText);
    assert.equal(thrown.ok, true);
    assert.equal(state.attempts.length, 7);
    assert.deepEqual(logs, [["error", "chat_free_limit_no_key"]]);
    assertNoSecret();
  } finally {
    restore();
  }
});

test("횟수를 읽지 못하면 무료 질문을 확정하지 않는다", async () => {
  reset();
  try {
    const threadId = await openRoom();
    state.attemptSelectError = {
      code: "42P01",
      message: `${clientIp} ${questionText} 1992-08-15`,
    };
    const failed = await sendChatQuestionAction("mago", threadId, questionText);
    assert.deepEqual(failed, { ok: false, error: "ai_failed" });
    assert.equal(state.threads[0].free_question_used, false);
    assert.equal(state.attempts.length, 0);
    assert.equal(state.messages.length, 0);
    assert.equal(state.generates, 0);
    assert.deepEqual(logs, [["error", "42P01"]]);
    assertNoSecret();
  } finally {
    restore();
  }
});

test("무료 제한 코드는 질문보다 먼저 보고 성공 뒤에만 기록한다", () => {
  const ask = readSource("lib/ai-saju/chat/service.ts");
  const body = ask.slice(ask.indexOf("export async function askChatQuestion"));
  const gate = body.indexOf("allowChatFreeQuestion");
  const blocked = body.indexOf("freeBlocked = {");
  const claim = body.indexOf("claimFree(");
  const saved = body.indexOf("if (saveError)");
  const record = body.indexOf("recordChatFreeAttempt");
  assert.equal(gate >= 0 && blocked > gate && claim > blocked, true);
  assert.equal(saved >= 0 && record > saved, true);
  const actions = readSource("lib/ai-saju/chat/actions.ts");
  assert.match(ask, /code: "free_limit"/);
  assert.equal(
    /export const (dynamic|revalidate|runtime|maxDuration)/.test(
      `${ask}\n${actions}\n${readSource("lib/ai-saju/chat/free-limit.ts")}`,
    ),
    false,
  );
});
