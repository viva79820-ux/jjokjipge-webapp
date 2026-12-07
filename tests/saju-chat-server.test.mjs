import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const memberId = "10000000-0000-4000-8000-000000000002";
const questionText = "고유질문본문";
const hiddenReason = "숨은이유고유문장";
const birth = {
  calendar: "solar",
  year: 1992,
  month: 8,
  day: 15,
  isLeapMonth: false,
  hour: 14,
  minute: 30,
};
const otherBirth = {
  calendar: "solar",
  year: 2001,
  month: 3,
  day: 2,
  isLeapMonth: false,
  hour: null,
  minute: null,
};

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
  rpcs: [],
  queries: 0,
  generates: 0,
  lastRequest: null,
};
const session = {
  data: { user: null },
  error: { name: "AuthSessionMissingError" },
};
const jar = { value: null, sets: [] };
const logs = [];
const originalError = console.error;
let savedEnabled;
let savedChat;
let generateImpl = async () => successResult();

function successResult() {
  return {
    ok: true,
    data: {
      conclusion: "올해는 서두르지 않는 편이 좋아요",
      reason: hiddenReason,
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

function failureResult() {
  return {
    ok: false,
    error: "provider_error",
    message: "",
    provider: "mock",
    model: "mock",
    latencyMs: 4,
  };
}

function reset() {
  state.threads = [];
  state.messages = [];
  state.passes = [];
  state.usage = [];
  state.rpcs = [];
  state.queries = 0;
  state.generates = 0;
  state.lastRequest = null;
  session.data = { user: null };
  session.error = { name: "AuthSessionMissingError" };
  jar.value = null;
  jar.sets = [];
  logs.length = 0;
  generateImpl = async () => successResult();
  console.error = (...args) => {
    logs.push(args);
  };
  savedEnabled = process.env.AI_SAJU_ENABLED;
  savedChat = process.env.AI_SAJU_CHAT_ENABLED;
  process.env.AI_SAJU_ENABLED = "1";
  process.env.AI_SAJU_CHAT_ENABLED = "1";
}

function restore() {
  console.error = originalError;
  if (savedEnabled === undefined) delete process.env.AI_SAJU_ENABLED;
  else process.env.AI_SAJU_ENABLED = savedEnabled;
  if (savedChat === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
  else process.env.AI_SAJU_CHAT_ENABLED = savedChat;
}

function match(row, filters) {
  return filters.every((filter) => {
    if (filter.op === "is") return row[filter.column] == null;
    return row[filter.column] === filter.value;
  });
}

function tableOf(name) {
  if (name === "saju_chat_threads") return state.threads;
  if (name === "saju_chat_messages") return state.messages;
  if (name === "saju_chat_passes") return state.passes;
  if (name === "ai_usage_log") return state.usage;
  throw new Error(`unknown table ${name}`);
}

function execute(call) {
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
      if (saved.length !== 1)
        return { data: null, error: { code: "PGRST116" } };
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
  if (typeof call.limit === "number") rows = rows.slice(0, call.limit);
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
    select(columns) {
      call.columns = columns;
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
    order(column, options) {
      call.order = { column, ascending: Boolean(options?.ascending) };
      return api;
    },
    limit(count) {
      call.limit = count;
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
      state.queries += 1;
      const call = {
        table,
        op: "select",
        filters: [],
        payload: null,
        columns: "*",
        order: null,
        limit: null,
      };
      return {
        select(columns) {
          call.op = "select";
          call.columns = columns;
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
      state.rpcs.push({ fn, args });
      if (fn === "consume_saju_chat_pass") return consumePass(args);
      if (fn === "release_saju_chat_pass") return releasePass(args);
      return { data: null, error: { code: "42883" } };
    },
  };
}

function consumePass(args) {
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
  const remaining = state.passes.reduce((sum, item) => {
    if (item.user_id !== args.p_user_id || item.payment_status !== "paid") {
      return sum;
    }
    const expires = Date.parse(item.expires_at);
    if (!Number.isFinite(expires) || expires <= now) return sum;
    return sum + Math.max(0, item.questions_total - item.questions_used);
  }, 0);
  return { data: [{ pass_id: pass.id, remaining }], error: null };
}

function releasePass(args) {
  const pass = state.passes.find((item) => item.id === args.p_pass_id);
  if (!pass) return { data: null, error: null };
  if (pass.questions_used > 0) pass.questions_used -= 1;
  return { data: pass.questions_used, error: null };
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
    set(name, value, options) {
      jar.sets.push({ name, value, options });
      if (name === "saju_chat_guest") jar.value = value;
    },
  };
}

async function generateJson(request) {
  state.generates += 1;
  state.lastRequest = request;
  return generateImpl(request);
}

const adapters = {
  "next/headers": { cookies },
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/server": { createClient },
  "@/lib/ai": { generateJson },
};
const { calculateSaju } = load("../lib/saju/index.ts", adapters);
const { loadChatRoom } = load("../lib/ai-saju/chat/service.ts", adapters);
const { startChatThreadAction, sendChatQuestionAction } = load(
  "../lib/ai-saju/chat/actions.ts",
  adapters,
);

const chartResult = calculateSaju(birth);
if (!chartResult.ok) throw new Error(chartResult.error);
const chart = chartResult.chart;

function signIn() {
  session.data = { user: { id: memberId } };
  session.error = null;
}

function guestHash(token = "a".repeat(43)) {
  jar.value = token;
  return createHash("sha256").update(token).digest("hex");
}

function seedThread(overrides = {}) {
  const row = {
    id: randomUUID(),
    user_id: null,
    guest_key_hash: null,
    character_key: "mago",
    gender: "female",
    birth_input: birth,
    chart,
    chart_version: chart.version,
    free_question_used: false,
    created_at: "2026-12-04T00:00:00.000Z",
    last_used_at: "2026-12-04T00:00:00.000Z",
    ...overrides,
  };
  state.threads.push(row);
  return row;
}

function seedPass(overrides = {}) {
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
    ...overrides,
  };
  state.passes.push(row);
  return row;
}

function seedLockedAnswer(threadId) {
  const row = {
    id: randomUUID(),
    thread_id: threadId,
    role: "assistant",
    content: {
      conclusion: "결론만 보여요",
      reason: hiddenReason,
      timing: "올해 가을",
      advice: "천천히 해보세요",
      suggested_questions: ["가을은 어때요?"],
    },
    locked: true,
    pass_id: null,
    prompt_version: "chat-v1",
    created_at: "2026-12-04T00:00:01.000Z",
  };
  state.messages.push(row);
  return row;
}

function assistantView(room) {
  return room.messages.find((message) => message.role === "assistant");
}

test("대화방 상태는 다섯 가지다", async () => {
  reset();
  try {
    const missing = await loadChatRoom("mago");
    assert.equal(missing.state, "need_birth");
    assert.equal(missing.threadId, null);
    assert.deepEqual(missing.messages, []);
    assert.equal(missing.passRemaining, null);
    assert.equal(missing.isMember, false);

    signIn();
    seedThread({ user_id: memberId });
    const ready = await loadChatRoom("mago");
    assert.equal(ready.state, "ready");
    assert.equal(ready.isMember, true);
    assert.equal(ready.passRemaining, null);

    state.threads[0].free_question_used = true;
    const unused = await loadChatRoom("mago");
    assert.equal(unused.state, "free_used");

    seedPass({ payment_status: "pending", expires_at: null, paid_at: null });
    const pending = await loadChatRoom("mago");
    assert.equal(pending.state, "free_used");

    const hash = guestHash();
    session.data = { user: null };
    session.error = { name: "AuthSessionMissingError" };
    seedThread({
      guest_key_hash: hash,
      free_question_used: true,
      character_key: "todak",
      last_used_at: "2026-12-04T01:00:00.000Z",
    });
    const guest = await loadChatRoom("todak");
    assert.equal(guest.state, "free_used");
    assert.equal(guest.isMember, false);

    signIn();
    seedPass({ questions_total: 10, questions_used: 7 });
    seedPass({ questions_total: 10, questions_used: 6 });
    state.threads[0].free_question_used = true;
    const active = await loadChatRoom("mago");
    assert.equal(active.state, "pass_active");
    assert.equal(active.passRemaining, 7);

    state.passes = [
      seedPass({
        questions_total: 10,
        questions_used: 10,
      }),
    ];
    const empty = await loadChatRoom("mago");
    assert.equal(empty.state, "pass_empty");
    assert.equal(empty.passRemaining, null);

    state.passes = [
      seedPass({
        questions_used: 2,
        expires_at: "2000-01-01T00:00:00.000Z",
      }),
    ];
    const expired = await loadChatRoom("mago");
    assert.equal(expired.state, "pass_empty");
    assert.equal(expired.passRemaining, null);
  } finally {
    restore();
  }
});

test("잠긴 답은 화면에 이유를 넣지 않는다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    seedLockedAnswer(thread.id);
    const room = await loadChatRoom("mago");
    const message = assistantView(room);
    assert.ok(message);
    assert.equal(message.locked, true);
    assert.equal(Object.hasOwn(message, "reason"), false);
    assert.equal(Object.hasOwn(message, "timing"), false);
    assert.equal(Object.hasOwn(message, "advice"), false);
    assert.equal(JSON.stringify(room).includes(hiddenReason), false);
    assert.deepEqual(message.suggestedQuestions, ["가을은 어때요?"]);
    assert.equal(state.messages[0].content.reason, hiddenReason);
    assert.equal(state.messages[0].locked, true);
  } finally {
    restore();
  }
});

test("상담권이 있으면 잠긴 답도 풀어 보낸다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    seedLockedAnswer(thread.id);
    seedPass({ questions_total: 10, questions_used: 1 });
    const room = await loadChatRoom("mago");
    const message = assistantView(room);
    assert.equal(room.state, "pass_active");
    assert.equal(room.passRemaining, 9);
    assert.ok(message);
    assert.equal(message.locked, false);
    assert.equal(message.reason, hiddenReason);
    assert.equal(message.timing, "올해 가을");
    assert.equal(message.advice, "천천히 해보세요");
    assert.equal(state.messages[0].locked, true);
  } finally {
    restore();
  }
});

test("무료 질문 다음 비회원 질문은 로그인이 필요하다", async () => {
  reset();
  try {
    const started = await startChatThreadAction("mago", "female", birth);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    assert.equal(started.room.state, "ready");
    assert.equal(started.room.isMember, false);

    const first = await sendChatQuestionAction("mago", `  ${questionText}  `);
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.room.state, "free_used");
    const message = assistantView(first.room);
    assert.ok(message);
    assert.equal(message.locked, true);
    assert.equal(Object.hasOwn(message, "reason"), false);
    assert.equal(JSON.stringify(first.room).includes(hiddenReason), false);
    assert.equal(state.threads[0].free_question_used, true);
    assert.equal(state.messages[0].content.text, questionText);
    assert.equal(state.messages[1].locked, true);
    assert.equal(state.messages[1].content.reason, hiddenReason);
    assert.equal(state.messages[1].pass_id, null);

    const second = await sendChatQuestionAction("mago", "이어서 물을게요");
    assert.deepEqual(second, { ok: false, error: "need_login" });
    assert.equal(state.messages.length, 2);
    assert.equal(state.generates, 1);
  } finally {
    restore();
  }
});

test("AI가 실패하면 무료 질문을 되돌리고 상담권을 돌려준다", async () => {
  reset();
  try {
    generateImpl = async () => failureResult();
    const started = await startChatThreadAction("seonnyeo", "male", birth);
    assert.equal(started.ok, true);
    const failed = await sendChatQuestionAction("seonnyeo", questionText);
    assert.deepEqual(failed, { ok: false, error: "ai_failed" });
    assert.equal(state.threads[0].free_question_used, false);
    assert.equal(state.messages.length, 0);
    assert.equal(
      state.rpcs.some((call) => call.fn === "release_saju_chat_pass"),
      false,
    );

    signIn();
    state.threads[0].user_id = memberId;
    state.threads[0].free_question_used = true;
    const pass = seedPass({ questions_used: 4 });
    const paid = await sendChatQuestionAction("seonnyeo", questionText);
    assert.deepEqual(paid, { ok: false, error: "ai_failed" });
    assert.equal(pass.questions_used, 4);
    assert.deepEqual(
      state.rpcs.map((call) => call.fn),
      ["consume_saju_chat_pass", "release_saju_chat_pass"],
    );
    assert.equal(state.rpcs[1].args.p_pass_id, pass.id);
    assert.equal(state.messages.length, 0);
  } finally {
    restore();
  }
});

test("로그인한 뒤에는 비회원 방을 이어 받는다", async () => {
  reset();
  try {
    const started = await startChatThreadAction("todak", "female", birth);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const threadId = started.room.threadId;
    assert.equal(state.threads.length, 1);
    assert.equal(state.threads[0].user_id, null);
    signIn();
    const room = await loadChatRoom("todak");
    assert.equal(room.threadId, threadId);
    assert.equal(room.isMember, true);
    assert.equal(room.state, "ready");
    assert.equal(state.threads.length, 1);
    assert.equal(state.threads[0].user_id, memberId);
    assert.equal(state.threads[0].birth_input.year, 1992);
  } finally {
    restore();
  }
});

test("쿠키 원문 대신 해시만 저장한다", async () => {
  reset();
  try {
    const started = await startChatThreadAction("mago", "female", birth);
    assert.equal(started.ok, true);
    assert.equal(jar.sets.length, 1);
    const set = jar.sets[0];
    assert.equal(set.name, "saju_chat_guest");
    assert.equal(set.options.httpOnly, true);
    assert.equal(set.options.secure, true);
    assert.equal(set.options.sameSite, "lax");
    assert.equal(set.options.path, "/ai-saju");
    assert.equal(set.options.maxAge, 60 * 60 * 24 * 365);
    assert.match(set.value, /^[A-Za-z0-9_-]{43}$/);
    const hash = createHash("sha256").update(set.value).digest("hex");
    assert.equal(state.threads[0].guest_key_hash, hash);
    assert.equal(hash.length, 64);
    assert.equal(JSON.stringify(state.threads).includes(set.value), false);
    assert.equal(JSON.stringify(state.usage).includes(set.value), false);
  } finally {
    restore();
  }
});

test("이미 있는 방의 사주는 바꾸지 않는다", async () => {
  reset();
  try {
    const first = await startChatThreadAction("mago", "female", birth);
    assert.equal(first.ok, true);
    const second = await startChatThreadAction("mago", "male", otherBirth);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(state.threads.length, 1);
    assert.equal(second.room.threadId, first.room.threadId);
    assert.equal(state.threads[0].birth_input.year, 1992);
    assert.equal(state.threads[0].gender, "female");
    assert.equal(state.threads[0].chart.year.stem, chart.year.stem);
  } finally {
    restore();
  }
});

test("대화는 두 스위치가 모두 1일 때만 방과 질문을 만든다", async () => {
  reset();
  try {
    delete process.env.AI_SAJU_ENABLED;
    delete process.env.AI_SAJU_CHAT_ENABLED;
    assert.deepEqual(await startChatThreadAction("mago", "female", birth), {
      ok: false,
      error: "disabled",
    });
    assert.deepEqual(await sendChatQuestionAction("mago", questionText), {
      ok: false,
      error: "disabled",
    });

    process.env.AI_SAJU_ENABLED = "1";
    for (const value of [undefined, "", "0", "true"]) {
      if (value === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
      else process.env.AI_SAJU_CHAT_ENABLED = value;
      assert.deepEqual(
        await startChatThreadAction("mago", "female", birth),
        { ok: false, error: "disabled" },
        String(value),
      );
      assert.deepEqual(await sendChatQuestionAction("mago", questionText), {
        ok: false,
        error: "disabled",
      });
    }

    process.env.AI_SAJU_CHAT_ENABLED = "1";
    delete process.env.AI_SAJU_ENABLED;
    assert.deepEqual(await startChatThreadAction("mago", "female", birth), {
      ok: false,
      error: "disabled",
    });
    assert.equal(state.queries, 0);
    assert.equal(state.generates, 0);
    assert.equal(state.threads.length, 0);

    process.env.AI_SAJU_ENABLED = "1";
    const started = await startChatThreadAction("mago", "female", birth);
    assert.equal(started.ok, true);
    assert.equal(state.generates, 0);
    const sent = await sendChatQuestionAction("mago", questionText);
    assert.equal(sent.ok, true);
    assert.equal(state.generates, 1);
  } finally {
    restore();
  }
});

test("스위치가 꺼지면 disabled다", async () => {
  reset();
  try {
    delete process.env.AI_SAJU_ENABLED;
    const started = await startChatThreadAction("mago", "female", birth);
    const sent = await sendChatQuestionAction("mago", questionText);
    assert.deepEqual(started, { ok: false, error: "disabled" });
    assert.deepEqual(sent, { ok: false, error: "disabled" });
    process.env.AI_SAJU_ENABLED = "0";
    const zero = await startChatThreadAction("mago", "female", birth);
    assert.deepEqual(zero, { ok: false, error: "disabled" });
    assert.equal(state.queries, 0);
    assert.equal(state.generates, 0);
    assert.equal(jar.sets.length, 0);
  } finally {
    restore();
  }
});

test("300자를 넘긴 질문은 invalid다", async () => {
  reset();
  try {
    await startChatThreadAction("mago", "female", birth);
    const blank = await sendChatQuestionAction("mago", "   ");
    const long = await sendChatQuestionAction("mago", "가".repeat(301));
    assert.deepEqual(blank, { ok: false, error: "invalid" });
    assert.deepEqual(long, { ok: false, error: "invalid" });
    assert.equal(state.generates, 0);
    const edge = await sendChatQuestionAction("mago", "가".repeat(300));
    assert.equal(edge.ok, true);
    if (!edge.ok) return;
    assert.equal(state.messages[0].content.text.length, 300);
  } finally {
    restore();
  }
});

test("사용량 기록은 kind chat이고 질문 본문을 넣지 않는다", async () => {
  reset();
  try {
    await startChatThreadAction("mago", "female", birth);
    const sent = await sendChatQuestionAction("mago", questionText);
    assert.equal(sent.ok, true);
    assert.equal(state.usage.length, 1);
    const row = state.usage[0];
    assert.equal(row.kind, "chat");
    assert.equal(row.order_id, null);
    assert.equal(row.prompt_version, "chat-v1");
    assert.equal(row.ok, true);
    assert.equal(row.provider, "mock");
    const dumped = JSON.stringify(state.usage) + JSON.stringify(logs);
    assert.equal(dumped.includes(questionText), false);
    assert.equal(dumped.includes(hiddenReason), false);
    assert.equal(dumped.includes("1992"), false);
    const requestText = state.lastRequest.messages
      .map((message) => message.content)
      .join("\n");
    assert.equal(requestText.includes(questionText), true);
    assert.equal(requestText.includes("1992"), false);
  } finally {
    restore();
  }
});

test("무료 질문이 남아 있으면 상담권보다 먼저 쓴다", async () => {
  reset();
  try {
    signIn();
    const pass = seedPass({ questions_used: 2 });
    const started = await startChatThreadAction("mago", "female", birth);
    assert.equal(started.ok, true);
    const sent = await sendChatQuestionAction("mago", questionText);
    assert.equal(sent.ok, true);
    if (!sent.ok) return;
    assert.equal(state.threads[0].free_question_used, true);
    assert.equal(state.messages[1].locked, true);
    assert.equal(state.messages[1].pass_id, null);
    assert.equal(pass.questions_used, 2);
    assert.equal(state.rpcs.length, 0);
    assert.equal(sent.room.state, "pass_active");
    assert.equal(sent.room.passRemaining, 8);
  } finally {
    restore();
  }
});

test("차감된 상담권 답은 잠그지 않고 pass_id를 남긴다", async () => {
  reset();
  try {
    signIn();
    seedThread({ user_id: memberId, free_question_used: true });
    const pass = seedPass({ questions_used: 1 });
    const sent = await sendChatQuestionAction("mago", questionText);
    assert.equal(sent.ok, true);
    if (!sent.ok) return;
    assert.equal(sent.room.state, "pass_active");
    assert.equal(sent.room.passRemaining, 8);
    const message = assistantView(sent.room);
    assert.ok(message);
    assert.equal(message.locked, false);
    assert.equal(message.reason, hiddenReason);
    assert.equal(state.messages[1].locked, false);
    assert.equal(state.messages[1].pass_id, pass.id);
    assert.equal(pass.questions_used, 2);
    assert.equal(
      state.rpcs.some((call) => call.fn === "release_saju_chat_pass"),
      false,
    );
    assert.equal(
      state.threads[0].last_used_at !== "2026-12-04T00:00:00.000Z",
      true,
    );
  } finally {
    restore();
  }
});

test("상담권을 쓸 수 없으면 pass_empty, 산 적이 없으면 free_used다", async () => {
  reset();
  try {
    signIn();
    seedThread({ user_id: memberId, free_question_used: true });
    const none = await sendChatQuestionAction("mago", questionText);
    assert.deepEqual(none, { ok: false, error: "free_used" });
    seedPass({ payment_status: "pending", expires_at: null, paid_at: null });
    const pending = await sendChatQuestionAction("mago", questionText);
    assert.deepEqual(pending, { ok: false, error: "free_used" });
    seedPass({ questions_total: 10, questions_used: 10 });
    const empty = await sendChatQuestionAction("mago", questionText);
    assert.deepEqual(empty, { ok: false, error: "pass_empty" });
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("대화 서버 원문은 상담권 함수와 사용량 kind를 그대로 적는다", () => {
  const source = ["lib/ai-saju/chat/service.ts", "lib/ai-saju/chat/actions.ts"]
    .map((name) =>
      readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replace(
        /\r\n/g,
        "\n",
      ),
    )
    .join("\n");
  assert.match(source, /saju_chat_guest/);
  assert.match(source, /consume_saju_chat_pass/);
  assert.match(source, /release_saju_chat_pass/);
  assert.match(source, /kind: "chat"/);
  assert.match(source, /orderId: null/);
  assert.equal(source.includes("console.log"), false);
});
