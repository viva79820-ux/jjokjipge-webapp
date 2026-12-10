import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
process.env.AI_MONTHLY_LIMIT_USD = "50";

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
  passUses: new Map(),
  usage: [],
  rpcs: [],
  rpcFailures: new Map(),
  releases: [],
  touchError: null,
  queries: 0,
  generates: 0,
  lastRequest: null,
  calls: [],
  characterNames: [],
  characterReadFails: false,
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
  state.passUses.clear();
  state.usage = [];
  state.rpcs = [];
  state.rpcFailures.clear();
  state.releases = [];
  state.touchError = null;
  state.queries = 0;
  state.generates = 0;
  state.lastRequest = null;
  state.calls = [];
  state.characterNames = [];
  state.characterReadFails = false;
  session.data = { user: null };
  session.error = { name: "AuthSessionMissingError" };
  session.throw = false;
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

function embeddedValue(row, column) {
  const dot = column.indexOf(".");
  const table = column.slice(0, dot);
  const field = column.slice(dot + 1);
  if (table !== "saju_chat_threads") return undefined;
  const thread = state.threads.find((item) => item.id === row.thread_id);
  if (!thread) return undefined;
  return thread[field];
}

function match(row, filters) {
  return filters.every((filter) => {
    const value = filter.column.includes(".")
      ? embeddedValue(row, filter.column)
      : row[filter.column];
    if (filter.op === "is") return value == null;
    if (filter.op === "gte") return value >= filter.value;
    if (filter.op === "lt") return value < filter.value;
    return value === filter.value;
  });
}

function tableOf(name) {
  if (name === "saju_chat_threads") return state.threads;
  if (name === "saju_chat_messages") return state.messages;
  if (name === "saju_chat_passes") return state.passes;
  if (name === "saju_chat_pass_uses") {
    return [...state.passUses].map(([requestId, use]) => ({
      request_id: requestId,
      user_id: use.userId,
      thread_id: use.threadId,
    }));
  }
  if (name === "ai_usage_log") return state.usage;
  throw new Error(`unknown table ${name}`);
}

function execute(call) {
  state.calls.push({
    table: call.table,
    op: call.op,
    mode: call.mode,
    filters: call.filters.map((filter) => ({ ...filter })),
    columns: call.columns,
    order: call.order ? { ...call.order } : null,
    orders: (call.orders ?? []).map((item) => ({ ...item })),
    range: call.range ? { ...call.range } : null,
    limit: call.limit ?? null,
  });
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
    if (call.payload.last_used_at && state.touchError) throw state.touchError;
    for (const row of rows) Object.assign(row, call.payload);
  }
  if (call.orders?.length) {
    const orders = call.orders;
    rows = rows.slice().sort((left, right) => {
      for (const { column, ascending } of orders) {
        const compared = String(left[column] ?? "").localeCompare(
          String(right[column] ?? ""),
        );
        if (compared !== 0) return ascending ? compared : -compared;
      }
      return 0;
    });
  }
  if (call.range) {
    rows = rows.slice(call.range.from, call.range.to + 1);
  } else if (typeof call.limit === "number") {
    rows = rows.slice(0, call.limit);
  }
  if (call.op === "select" && call.table === "saju_chat_messages") {
    rows = rows.map((row) => {
      const thread = state.threads.find((item) => item.id === row.thread_id);
      return {
        ...row,
        saju_chat_threads: thread
          ? {
              user_id: thread.user_id,
              guest_key_hash: thread.guest_key_hash,
            }
          : null,
      };
    });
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
    gte(column, value) {
      call.filters.push({ op: "gte", column, value });
      return api;
    },
    lt(column, value) {
      call.filters.push({ op: "lt", column, value });
      return api;
    },
    order(column, options) {
      const next = { column, ascending: Boolean(options?.ascending) };
      call.orders.push(next);
      if (!call.order) call.order = next;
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
      state.queries += 1;
      const call = {
        table,
        op: "select",
        filters: [],
        payload: null,
        columns: "*",
        order: null,
        orders: [],
        range: null,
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
      const failure = state.rpcFailures.get(fn)?.shift();
      if (failure instanceof Error) throw failure;
      if (failure) return { data: null, error: failure };
      if (fn === "begin_saju_chat_pass_use") return beginPassUse(args);
      if (fn === "save_saju_chat_pass_answer") return savePassAnswer(args);
      if (fn === "release_saju_chat_pass_use") {
        const data = releasePass(args.p_request_id);
        state.releases.push(data);
        return { data, error: null };
      }
      if (fn === "settle_stale_saju_chat_pass_uses")
        return settlePassUses(args);
      return { data: null, error: { code: "42883" } };
    },
  };
}

function beginPassUse(args) {
  const existing = state.passUses.get(args.p_request_id);
  if (existing) {
    if (
      existing.userId !== args.p_user_id ||
      existing.threadId !== args.p_thread_id
    ) {
      return {
        data: null,
        error: { code: "P0001", message: "SAJU_CHAT_PASS_USE_MISMATCH" },
      };
    }
    const { pass, status } = existing;
    return {
      data: [
        {
          pass_id: pass.id,
          remaining: pass.questions_total - pass.questions_used,
          use_state: status === "consumed" ? "in_progress" : status,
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
    pass,
    userId: args.p_user_id,
    threadId: args.p_thread_id,
    createdAt: now,
    status: "consumed",
  });
  const remaining = pass.questions_total - pass.questions_used;
  return {
    data: [{ pass_id: pass.id, remaining, use_state: "started" }],
    error: null,
  };
}

function savePassAnswer(args) {
  const use = state.passUses.get(args.p_request_id);
  if (!use || use.threadId !== args.p_thread_id) {
    return {
      data: null,
      error: { code: "P0001", message: "SAJU_CHAT_PASS_USE_MISMATCH" },
    };
  }
  if (use.status !== "consumed") {
    return {
      data: null,
      error: { code: "P0001", message: "SAJU_CHAT_PASS_USE_SETTLED" },
    };
  }
  const answerId = randomUUID();
  const now = Date.now();
  state.messages.push(
    {
      id: randomUUID(),
      thread_id: use.threadId,
      role: "user",
      content: { text: args.p_question },
      locked: false,
      pass_id: null,
      created_at: new Date(now).toISOString(),
    },
    {
      id: answerId,
      thread_id: use.threadId,
      role: "assistant",
      content: args.p_answer,
      locked: false,
      pass_id: use.pass.id,
      pass_request_id: args.p_request_id,
      prompt_version: args.p_prompt_version,
      created_at: new Date(now + 1).toISOString(),
    },
  );
  use.status = "committed";
  return { data: answerId, error: null };
}

function releasePass(requestId) {
  const use = state.passUses.get(requestId);
  if (use?.status !== "consumed") return null;
  use.status = "released";
  use.pass.questions_used -= 1;
  return use.pass.questions_total - use.pass.questions_used;
}

function settlePassUses(args) {
  let settled = 0;
  for (const [requestId, use] of state.passUses) {
    if (
      use.userId === args.p_user_id &&
      use.createdAt < Date.parse(args.p_before) &&
      releasePass(requestId) !== null
    ) {
      settled += 1;
    }
  }
  return { data: settled, error: null };
}

async function createClient() {
  return {
    auth: {
      async getUser() {
        if (session.throw) throw new Error("auth down");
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
  "./free-limit": {
    allowChatFreeQuestion: async () => ({ ok: true, clientKeyHash: null }),
    recordChatFreeAttempt: async () => {},
  },
  "next/headers": { cookies },
  "next/cache": { cacheLife() {}, cacheTag() {} },
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/public": {
    createPublicClient: () => ({
      from(table) {
        assert.equal(table, "saju_characters");
        return {
          async select(columns) {
            assert.equal(columns, "key, name");
            if (state.characterReadFails) throw new Error("read failed");
            return { data: state.characterNames, error: null };
          },
        };
      },
    }),
  },
  "@/lib/supabase/server": { createClient },
  "@/lib/ai": { generateJson },
};
const { calculateSaju } = load("../lib/saju/index.ts", adapters);
const { CHAT_PROMPT_VERSION } = load("../lib/ai-saju/chat/answer.ts", adapters);
const {
  loadChatRoom,
  loadChatHistory,
  loadChatHistoryRoom,
  chatHistoryPageSize,
} = load("../lib/ai-saju/chat/service.ts", adapters);
const { startChatThreadAction, sendChatQuestionAction: sendQuestion } = load(
  "../lib/ai-saju/chat/actions.ts",
  adapters,
);

function sendChatQuestionAction(
  key,
  threadId,
  text,
  requestId = randomUUID(),
  allowPass = true,
) {
  return sendQuestion(key, threadId, text, requestId, allowPass);
}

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

test("새 상담사 방에 질문과 답을 저장하고 소유자만 이전 대화를 읽는다", async () => {
  reset();
  try {
    signIn();
    const pass = seedPass();
    const ids = new Set();
    for (const key of ["cheongnam", "dosa", "dasibom"]) {
      const opened = await startChatThreadAction(key, "female", birth);
      assert.equal(opened.ok, true);
      const id = opened.room.threadId;
      ids.add(id);
      assert.equal(opened.room.characterKey, key);
      const text = `가상 질문 ${key}`;
      const first = await sendChatQuestionAction(key, id, text);
      assert.equal(first.ok, true);
      assert.equal(first.room.threadId, id);
      assert.equal(first.room.messages[0].text, text);
      assert.ok(assistantView(first.room));
      const stored = state.messages.filter((row) => row.thread_id === id);
      assert.deepEqual(stored.map((row) => row.role), ["user", "assistant"]);
      assert.equal(stored[1].locked, true);
      assert.equal(stored[1].pass_id, null);
      assert.equal(pass.questions_used, 0);
      const history = await loadChatHistoryRoom(id);
      assert.equal(history.room.characterKey, key);
      assert.deepEqual(history.room.messages, first.room.messages);
      assert.equal((await loadChatRoom(key)).threadId, id);
    }
    assert.equal(ids.size, 3);
    const listed = await loadChatHistory();
    assert.deepEqual(new Set(listed.items.map((item) => item.id)), ids);

    const firstId = [...ids][0];
    assert.deepEqual(
      await sendChatQuestionAction("dosa", firstId, questionText),
      { ok: false, error: "thread_unavailable" },
    );
    const followUp = await sendChatQuestionAction(
      "cheongnam",
      firstId,
      questionText,
    );
    assert.equal(followUp.ok, true);
    assert.equal(pass.questions_used, 1);
    assert.equal(state.messages.at(-1).pass_id, pass.id);
    assert.equal(state.messages.at(-1).locked, false);

    session.data = { user: { id: randomUUID() } };
    assert.deepEqual((await loadChatHistory()).items, []);
    assert.equal((await loadChatHistoryRoom(firstId)).room, null);
    session.data = { user: null };
    session.error = { name: "AuthSessionMissingError" };
    guestHash("b".repeat(43));
    assert.deepEqual((await loadChatHistory()).items, []);
    assert.equal((await loadChatHistoryRoom(firstId)).room, null);
  } finally {
    restore();
  }
});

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

test("쓸 수 있는 상담권이 없을 때만 대화방에 환불 상태를 보낸다", async () => {
  reset();
  try {
    signIn();
    seedThread({ user_id: memberId, free_question_used: true });

    const noPass = await loadChatRoom("mago");
    assert.equal(noPass.state, "free_used");
    assert.equal(noPass.passRemaining, null);
    assert.equal(noPass.passRefundStatus, null);

    seedPass({ payment_status: "partially_refunded", questions_used: 2 });
    const partial = await loadChatRoom("mago");
    assert.equal(partial.state, "free_used");
    assert.equal(partial.passRemaining, null);
    assert.equal(partial.passRefundStatus, "partially_refunded");

    state.passes = [];
    seedPass({ payment_status: "refund_pending" });
    const pending = await loadChatRoom("mago");
    assert.equal(pending.state, "free_used");
    assert.equal(pending.passRemaining, null);
    assert.equal(pending.passRefundStatus, "refund_pending");

    seedPass({ payment_status: "partially_refunded" });
    assert.equal(
      (await loadChatRoom("mago")).passRefundStatus,
      "refund_pending",
    );

    seedPass({ questions_total: 10, questions_used: 4 });
    const active = await loadChatRoom("mago");
    assert.equal(active.state, "pass_active");
    assert.equal(active.passRemaining, 6);
    assert.equal(active.passRefundStatus, null);
  } finally {
    restore();
  }
});

test("일반 대화방은 잠긴 답의 결론만 보낸다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    seedLockedAnswer(thread.id);
    const room = await loadChatRoom("mago");
    const message = assistantView(room);
    assert.ok(message);
    assert.equal(message.locked, true);
    assert.equal(message.conclusion, "결론만 보여요");
    assert.equal(Object.hasOwn(message, "reason"), false);
    assert.equal(Object.hasOwn(message, "timing"), false);
    assert.equal(Object.hasOwn(message, "advice"), false);
    assert.equal(JSON.stringify(room).includes(hiddenReason), false);
    assert.equal(Object.hasOwn(message, "suggestedQuestions"), false);
    assert.equal(JSON.stringify(room).includes("가을은 어때요?"), false);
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
    assert.equal(message.conclusion, "결론만 보여요");
    assert.equal(message.reason, hiddenReason);
    assert.equal(message.timing, "올해 가을");
    assert.equal(message.advice, "천천히 해보세요");
    assert.deepEqual(message.suggestedQuestions, ["가을은 어때요?"]);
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

    const threadId = started.room.threadId;
    const first = await sendChatQuestionAction(
      "mago",
      threadId,
      `  ${questionText}  `,
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.room.state, "free_used");
    const message = assistantView(first.room);
    assert.ok(message);
    assert.deepEqual(message, {
      id: state.messages[1].id,
      role: "assistant",
      conclusion: "올해는 서두르지 않는 편이 좋아요",
      locked: true,
      createdAt: state.messages[1].created_at,
    });
    assert.equal(state.threads[0].free_question_used, true);
    assert.equal(state.messages[0].content.text, questionText);
    assert.equal(state.messages[1].locked, true);
    assert.deepEqual(state.messages[1].content, successResult().data);
    assert.equal(state.messages[1].pass_id, null);

    const second = await sendChatQuestionAction(
      "mago",
      threadId,
      "이어서 물을게요",
    );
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
    const threadId = started.room.threadId;
    const failed = await sendChatQuestionAction(
      "seonnyeo",
      threadId,
      questionText,
    );
    assert.deepEqual(failed, { ok: false, error: "ai_failed" });
    assert.equal(state.threads[0].free_question_used, false);
    assert.equal(state.messages.length, 0);
    assert.equal(
      state.rpcs.some((call) => call.fn === "release_saju_chat_pass_use"),
      false,
    );

    signIn();
    state.threads[0].user_id = memberId;
    state.threads[0].free_question_used = true;
    const pass = seedPass({ questions_used: 4 });
    const paid = await sendChatQuestionAction(
      "seonnyeo",
      threadId,
      questionText,
    );
    assert.deepEqual(paid, { ok: false, error: "ai_failed" });
    assert.equal(pass.questions_used, 4);
    assert.deepEqual(
      state.rpcs.map((call) => call.fn),
      [
        "settle_stale_saju_chat_pass_uses",
        "begin_saju_chat_pass_use",
        "release_saju_chat_pass_use",
      ],
    );
    assert.deepEqual(state.rpcs[2].args, {
      p_request_id: state.rpcs[1].args.p_request_id,
    });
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
    const threadId = randomUUID();
    assert.deepEqual(
      await sendChatQuestionAction("mago", threadId, questionText),
      { ok: false, error: "disabled" },
    );

    process.env.AI_SAJU_ENABLED = "1";
    for (const value of [undefined, "", "0", "true"]) {
      if (value === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
      else process.env.AI_SAJU_CHAT_ENABLED = value;
      assert.deepEqual(
        await startChatThreadAction("mago", "female", birth),
        { ok: false, error: "disabled" },
        String(value),
      );
      assert.deepEqual(
        await sendChatQuestionAction("mago", threadId, questionText),
        { ok: false, error: "disabled" },
      );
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
    const sent = await sendChatQuestionAction(
      "mago",
      started.room.threadId,
      questionText,
    );
    assert.equal(sent.ok, true);
    assert.equal(state.generates, 1);
  } finally {
    restore();
  }
});

test("스위치가 꺼지면 disabled다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    seedPass();
    const before = historyFingerprint();
    delete process.env.AI_SAJU_ENABLED;
    const started = await startChatThreadAction("mago", "female", birth);
    const sent = await sendChatQuestionAction("mago", thread.id, questionText);
    assert.deepEqual(started, { ok: false, error: "disabled" });
    assert.deepEqual(sent, { ok: false, error: "disabled" });
    process.env.AI_SAJU_ENABLED = "0";
    const zero = await startChatThreadAction("mago", "female", birth);
    assert.deepEqual(zero, { ok: false, error: "disabled" });
    assert.equal(state.queries, 0);
    assertHistoryReadOnly(before);
  } finally {
    restore();
  }
});

test("질문마다 DB 상담사 이름을 캐릭터 소개에 쓰고 답변 자기소개는 넣지 않는다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({
      user_id: memberId,
      character_key: "cheongnam",
    });
    seedPass();

    for (const name of ["새벽 선생님", "아침 상담사", "청남보살"]) {
      state.characterReadFails = name === "청남보살";
      if (!state.characterReadFails) {
        state.characterNames = [{ key: "cheongnam", name }];
      }
      const sent = await sendChatQuestionAction(
        "cheongnam",
        thread.id,
        questionText,
      );
      assert.equal(sent.ok, true);
      const prompt = state.lastRequest.messages[0].content;
      assert.ok(prompt.includes(`캐릭터 이름: ${name}.`));
      assert.match(prompt, /답변에 "AI 상담사" 같은 자기소개를 넣지 않는다/);
      assert.doesNotMatch(prompt, /안녕하세요\. AI 상담사/);
      assert.match(
        prompt,
        /첫인사 예시: 안녕하세요\. 사주로 돌아보고 싶은 이야기가 있나요\?/,
      );
      if (!state.characterReadFails) assert.doesNotMatch(prompt, /청남보살/);
    }
  } finally {
    restore();
  }
});

test("300자를 넘긴 질문은 invalid다", async () => {
  reset();
  try {
    const { room } = await startChatThreadAction("mago", "female", birth);
    const blank = await sendChatQuestionAction("mago", room.threadId, "   ");
    const long = await sendChatQuestionAction(
      "mago",
      room.threadId,
      "가".repeat(301),
    );
    assert.deepEqual(blank, { ok: false, error: "invalid" });
    assert.deepEqual(long, { ok: false, error: "invalid" });
    assert.equal(state.generates, 0);
    const edge = await sendChatQuestionAction(
      "mago",
      room.threadId,
      "가".repeat(300),
    );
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
    const { room } = await startChatThreadAction("mago", "female", birth);
    const sent = await sendChatQuestionAction(
      "mago",
      room.threadId,
      questionText,
    );
    assert.equal(sent.ok, true);
    assert.equal(state.usage.length, 1);
    const row = state.usage[0];
    assert.equal(row.kind, "chat");
    assert.equal(row.order_id, null);
    assert.equal(row.prompt_version, "chat-v5");
    const savedAnswer = state.messages.find(
      (message) => message.role === "assistant",
    );
    assert.equal(savedAnswer?.prompt_version, "chat-v5");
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
    state.rpcs.length = 0;
    const sent = await sendChatQuestionAction(
      "mago",
      started.room.threadId,
      questionText,
    );
    assert.equal(sent.ok, true);
    if (!sent.ok) return;
    assert.equal(state.threads[0].free_question_used, true);
    assert.equal(state.messages[1].locked, true);
    assert.equal(state.messages[1].pass_id, null);
    assert.equal(pass.questions_used, 2);
    assert.equal(state.rpcs.length, 0);
    assert.equal(
      state.calls.filter(
        (call) => call.table === "saju_chat_messages" && call.op === "insert",
      ).length,
      1,
    );
    assert.equal(sent.room.state, "pass_active");
    assert.equal(sent.room.passRemaining, 8);
  } finally {
    restore();
  }
});

test("유료 질문은 요청 ID로 한 번 차감하고 저장 함수로 질문과 답을 남긴다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    const pass = seedPass({ questions_used: 1 });
    const before = Date.now();
    const requestId = randomUUID();
    const sent = await sendChatQuestionAction(
      "mago",
      thread.id,
      questionText,
      requestId,
    );
    const after = Date.now();
    assert.equal(sent.ok, true);
    if (!sent.ok) return;
    assert.equal(sent.room.state, "pass_active");
    assert.equal(sent.room.passRemaining, 8);
    const message = assistantView(sent.room);
    assert.ok(message);
    assert.equal(message.locked, false);
    assert.equal(message.conclusion, "올해는 서두르지 않는 편이 좋아요");
    assert.equal(message.reason, hiddenReason);
    assert.equal(message.timing, "올해 가을");
    assert.equal(message.advice, "한 가지부터 정리해 보세요");
    assert.deepEqual(message.suggestedQuestions, ["가을은 어때요?"]);
    assert.equal(state.messages[1].locked, false);
    assert.equal(state.messages[1].pass_id, pass.id);
    assert.equal(pass.questions_used, 2);
    assert.deepEqual(
      state.rpcs.map((call) => call.fn),
      [
        "settle_stale_saju_chat_pass_uses",
        "begin_saju_chat_pass_use",
        "save_saju_chat_pass_answer",
      ],
    );
    const [settle, consume, save] = state.rpcs.map((call) => call.args);
    const staleAge = 10 * 60 * 1000;
    const cutoff = Date.parse(settle.p_before);
    assert.deepEqual(settle, {
      p_user_id: memberId,
      p_before: settle.p_before,
    });
    assert.ok(cutoff >= before - staleAge && cutoff <= after - staleAge);
    assert.ok(Date.parse(consume.p_now) >= cutoff + staleAge);
    assert.deepEqual(consume, {
      p_request_id: requestId,
      p_user_id: memberId,
      p_thread_id: thread.id,
      p_now: consume.p_now,
    });
    assert.deepEqual(save, {
      p_request_id: consume.p_request_id,
      p_thread_id: thread.id,
      p_question: questionText,
      p_answer: successResult().data,
      p_prompt_version: CHAT_PROMPT_VERSION,
    });
    assert.equal(state.messages[1].pass_request_id, consume.p_request_id);
    assert.equal(
      state.calls.some(
        (call) => call.table === "saju_chat_messages" && call.op === "insert",
      ),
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

function paidQuestion() {
  signIn();
  const thread = seedThread({ user_id: memberId, free_question_used: true });
  const pass = seedPass();
  return {
    pass,
    thread,
    send: (requestId = randomUUID()) =>
      sendChatQuestionAction("mago", thread.id, questionText, requestId),
  };
}

function rpcArgs(fn) {
  return state.rpcs.filter((call) => call.fn === fn).map((call) => call.args);
}

test("같은 요청은 처리 중에 재호출해도 한 번만 차감하고 확정된 답변을 다시 받는다", async () => {
  reset();
  try {
    const { pass, thread, send } = paidQuestion();
    pass.questions_total = 1;
    const requestId = randomUUID();
    const modelStarted = Promise.withResolvers();
    const modelAnswer = Promise.withResolvers();
    generateImpl = () => {
      modelStarted.resolve();
      return modelAnswer.promise;
    };
    const first = send(requestId);
    await modelStarted.promise;
    try {
      assert.deepEqual(await send(requestId), {
        ok: false,
        error: "in_progress",
      });
      assert.equal(pass.questions_used, 1);
      assert.equal(state.messages.length, 0);
    } finally {
      modelAnswer.resolve(successResult());
    }
    const saved = await first;
    assert.equal(saved.ok, true);
    assert.equal(saved.room.state, "pass_empty");

    const replayed = await send(requestId);
    assert.deepEqual(replayed, saved);
    assert.equal(state.generates, 1);
    assert.equal(pass.questions_used, 1);
    assert.equal(state.messages.length, 2);
    assert.equal(rpcArgs("save_saju_chat_pass_answer").length, 1);
    assert.equal(rpcArgs("release_saju_chat_pass_use").length, 0);
    const answerLookups = state.calls.filter((call) =>
      call.filters.some((filter) => filter.column === "pass_request_id"),
    );
    assert.equal(answerLookups.length, 1);
    assert.equal(answerLookups[0].table, "saju_chat_messages");
    assert.deepEqual(
      answerLookups[0].filters.map(({ column, value }) => [column, value]),
      [
        ["thread_id", thread.id],
        ["role", "assistant"],
        ["pass_request_id", requestId],
        ["saju_chat_threads.user_id", memberId],
      ],
    );
  } finally {
    restore();
  }
});

test("복구된 ID로는 차감하지 않고 새 ID로 다시 질문할 수 있다", async () => {
  reset();
  try {
    const { pass, send } = paidQuestion();
    const requestId = randomUUID();
    generateImpl = async () => failureResult();
    assert.deepEqual(await send(requestId), { ok: false, error: "ai_failed" });
    assert.deepEqual(await send(requestId), { ok: false, error: "released" });
    assert.equal(state.generates, 1);
    assert.equal(pass.questions_used, 0);

    generateImpl = async () => successResult();
    assert.equal((await send(randomUUID())).ok, true);
    assert.equal(pass.questions_used, 1);
    assert.equal(state.generates, 2);
  } finally {
    restore();
  }
});

test("같은 ID의 회원이나 대화방이 다르면 일반 오류를 반환하고 차감하지 않는다", async () => {
  reset();
  try {
    const { pass, send } = paidQuestion();
    const requestId = randomUUID();
    assert.equal((await send(requestId)).ok, true);
    for (const userId of [memberId, "20000000-0000-4000-8000-000000000003"]) {
      const thread = seedThread({ user_id: userId, free_question_used: true });
      session.data = { user: { id: userId } };
      assert.deepEqual(
        await sendChatQuestionAction(
          "mago",
          thread.id,
          questionText,
          requestId,
        ),
        { ok: false, error: "ai_failed" },
      );
    }
    assert.equal(pass.questions_used, 1);
    assert.equal(state.generates, 1);
    assert.equal(rpcArgs("release_saju_chat_pass_use").length, 0);
    assert.deepEqual(logs, [
      ["saju-chat", "P0001"],
      ["saju-chat", "P0001"],
    ]);
  } finally {
    restore();
  }
});

test("형식이 잘못되거나 빠진 요청 ID는 DB를 부르기 전에 거절한다", async () => {
  reset();
  try {
    const { pass, thread } = paidQuestion();
    for (const id of [undefined, null, "", "실패", 123, "0".repeat(36)]) {
      assert.deepEqual(
        await sendQuestion("mago", thread.id, questionText, id),
        {
          ok: false,
          error: "invalid",
        },
      );
    }
    assert.equal(state.queries, 0);
    assert.deepEqual(state.rpcs, []);
    assert.equal(state.generates, 0);
    assert.equal(pass.questions_used, 0);
  } finally {
    restore();
  }
});

test("이미 저장된 무료 질문을 같은 ID로 다시 보내도 상담권을 차감하지 않는다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId });
    const pass = seedPass();
    const requestId = randomUUID();
    const send = () =>
      sendQuestion("mago", thread.id, questionText, requestId, false);
    assert.equal((await send()).ok, true);
    assert.deepEqual(await send(), { ok: false, error: "thread_unavailable" });
    assert.equal((await loadChatRoom("mago")).messages.length, 2);
    assert.equal(state.generates, 1);
    assert.equal(pass.questions_used, 0);
    assert.equal(rpcArgs("begin_saju_chat_pass_use").length, 0);
  } finally {
    restore();
  }
});

test("저장 함수가 오류를 반환하면 같은 요청만 복구하고 코드만 기록한다", async () => {
  reset();
  try {
    const { pass, send } = paidQuestion();
    for (const message of [
      "SAJU_CHAT_PASS_USE_SETTLED",
      "SAJU_CHAT_PASS_USE_MISMATCH",
    ]) {
      state.rpcFailures.set("save_saju_chat_pass_answer", [
        { code: "P0001", message },
      ]);
      assert.deepEqual(await send(), { ok: false, error: "ai_failed" });
      assert.equal(pass.questions_used, 0);
      assert.deepEqual(state.messages, []);
    }
    const consumed = rpcArgs("begin_saju_chat_pass_use");
    assert.notEqual(consumed[0].p_request_id, consumed[1].p_request_id);
    assert.deepEqual(
      rpcArgs("save_saju_chat_pass_answer").map((args) => args.p_request_id),
      consumed.map((args) => args.p_request_id),
    );
    assert.deepEqual(
      rpcArgs("release_saju_chat_pass_use"),
      consumed.map(({ p_request_id }) => ({ p_request_id })),
    );
    assert.deepEqual(logs, [
      ["saju-chat", "P0001"],
      ["saju-chat", "P0001"],
    ]);
  } finally {
    restore();
  }
});

test("복구를 한 번 재시도하고 두 번 실패하면 오래된 차감을 입장 시 정리한다", async () => {
  reset();
  try {
    const { pass, thread, send } = paidQuestion();
    generateImpl = async () => failureResult();
    state.rpcFailures.set("release_saju_chat_pass_use", [{ code: "08006" }]);
    assert.deepEqual(await send(), { ok: false, error: "ai_failed" });
    assert.equal(pass.questions_used, 0);
    assert.deepEqual(logs, []);

    state.rpcFailures.set("release_saju_chat_pass_use", [
      new Error(questionText),
      { code: "57014", message: questionText },
    ]);
    assert.deepEqual(await send(), { ok: false, error: "ai_failed" });
    const [first, second] = rpcArgs("begin_saju_chat_pass_use");
    assert.deepEqual(
      rpcArgs("release_saju_chat_pass_use").map((args) => args.p_request_id),
      [
        first.p_request_id,
        first.p_request_id,
        second.p_request_id,
        second.p_request_id,
      ],
    );
    assert.deepEqual(rpcArgs("save_saju_chat_pass_answer"), []);
    assert.deepEqual(logs, [["saju-chat", "57014"]]);
    assert.equal(pass.questions_used, 1);

    assert.equal((await loadChatRoom("mago")).passRemaining, 9);
    state.passUses.get(second.p_request_id).createdAt -= 10 * 60 * 1000 + 1000;
    const history = await loadChatHistoryRoom(thread.id);
    assert.equal(history.room.passRemaining, 10);
    assert.equal((await loadChatRoom("mago")).passRemaining, 10);
    assert.equal(pass.questions_used, 0);
  } finally {
    restore();
  }
});

test("답변 저장 뒤 방 갱신이 예외를 던져도 답변과 확정된 차감이 유지된다", async () => {
  reset();
  try {
    const { pass, send } = paidQuestion();
    state.touchError = Object.assign(new Error(questionText), {
      code: "08006",
    });
    const result = await send();
    assert.equal(result.ok, true);
    assert.equal(assistantView(result.room).reason, hiddenReason);
    assert.equal(result.room.passRemaining, 9);
    assert.equal(pass.questions_used, 1);
    const [save] = rpcArgs("save_saju_chat_pass_answer");
    assert.deepEqual(rpcArgs("release_saju_chat_pass_use"), [
      { p_request_id: save.p_request_id },
    ]);
    assert.deepEqual(state.releases, [null]);
    assert.deepEqual(logs, [["saju-chat", "08006"]]);
  } finally {
    restore();
  }
});

test("오래된 차감 정리가 실패해도 유료 질문을 계속 처리한다", async () => {
  reset();
  try {
    const { pass, send } = paidQuestion();
    state.rpcFailures.set("settle_stale_saju_chat_pass_uses", [
      { code: "57014", message: questionText },
      Object.assign(new Error(questionText), { code: "08006" }),
    ]);
    assert.equal((await send()).ok, true);
    assert.equal((await send()).ok, true);
    assert.equal(pass.questions_used, 2);
    assert.deepEqual(
      state.rpcs.map((call) => call.fn),
      [
        "settle_stale_saju_chat_pass_uses",
        "begin_saju_chat_pass_use",
        "save_saju_chat_pass_answer",
        "settle_stale_saju_chat_pass_uses",
        "begin_saju_chat_pass_use",
        "save_saju_chat_pass_answer",
      ],
    );
    assert.deepEqual(logs, [
      ["saju-chat", "57014"],
      ["saju-chat", "08006"],
    ]);
  } finally {
    restore();
  }
});

test("상담권을 쓸 수 없으면 pass_empty, 산 적이 없으면 free_used다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({ user_id: memberId, free_question_used: true });
    const none = await sendChatQuestionAction("mago", thread.id, questionText);
    assert.deepEqual(none, { ok: false, error: "free_used" });
    seedPass({ payment_status: "pending", expires_at: null, paid_at: null });
    const pending = await sendChatQuestionAction(
      "mago",
      thread.id,
      questionText,
    );
    assert.deepEqual(pending, { ok: false, error: "free_used" });
    seedPass({ questions_total: 10, questions_used: 10 });
    const empty = await sendChatQuestionAction("mago", thread.id, questionText);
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
  assert.match(source, /"begin_saju_chat_pass_use"/);
  assert.doesNotMatch(source, /"consume_saju_chat_pass_use"/);
  assert.match(source, /"release_saju_chat_pass_use"/);
  assert.doesNotMatch(source, /"(?:consume|release)_saju_chat_pass"/);
  assert.match(source, /kind: "chat"/);
  assert.match(source, /orderId: null/);
  assert.equal(source.includes("console.log"), false);
});

const otherMemberId = "20000000-0000-4000-8000-000000000003";

function historyId(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function historyFingerprint() {
  return JSON.stringify({
    threads: state.threads.map((row) => ({
      id: row.id,
      user_id: row.user_id,
      guest_key_hash: row.guest_key_hash,
      last_used_at: row.last_used_at,
      free_question_used: row.free_question_used,
    })),
    messages: state.messages.map((row) => ({
      id: row.id,
      thread_id: row.thread_id,
      locked: row.locked,
      content: row.content,
    })),
    passes: state.passes.map((row) => ({
      id: row.id,
      questions_used: row.questions_used,
      payment_status: row.payment_status,
    })),
    sets: jar.sets.length,
    usage: state.usage.length,
    rpcs: state.rpcs.filter(
      (call) => call.fn !== "settle_stale_saju_chat_pass_uses",
    ).length,
    generates: state.generates,
  });
}

function assertHistoryReadOnly(before) {
  assert.equal(historyFingerprint(), before);
  assert.equal(
    state.calls.some((call) => call.op !== "select"),
    false,
  );
}

function historySelects(table) {
  return state.calls.filter(
    (call) => call.op === "select" && call.table === table,
  );
}

function hasFilter(call, op, column, value) {
  return call.filters.some((filter) => {
    if (filter.op !== op || filter.column !== column) return false;
    if (op === "is") return filter.value == null;
    return filter.value === value;
  });
}

function seedUserMessage(threadId, text, createdAt) {
  const row = {
    id: randomUUID(),
    thread_id: threadId,
    role: "user",
    content: { text },
    locked: false,
    created_at: createdAt,
  };
  state.messages.push(row);
  return row;
}

test("같은 상담사의 더 최근 방이 있어도 화면의 방에서만 이어서 답한다", async () => {
  reset();
  try {
    signIn();
    const selected = seedThread({
      user_id: memberId,
      free_question_used: true,
    });
    const latest = seedThread({
      user_id: memberId,
      last_used_at: "2099-01-01T00:00:00.000Z",
    });
    const previous = seedUserMessage(
      selected.id,
      "화면에 열려 있는 방의 이전 질문",
      selected.created_at,
    );
    const unrelated = seedUserMessage(
      latest.id,
      "최근 방의 질문",
      latest.created_at,
    );
    const pass = seedPass({ questions_used: 2 });
    assert.equal((await loadChatRoom("mago")).threadId, latest.id);

    const sent = await sendChatQuestionAction(
      "mago",
      selected.id,
      questionText,
    );
    assert.equal(sent.ok, true);
    assert.equal(sent.room.threadId, selected.id);
    assert.equal(state.generates, 1);
    assert.equal(pass.questions_used, 3);
    assert.deepEqual(
      state.messages.slice(2).map((message) => message.thread_id),
      [selected.id, selected.id],
    );
    assert.deepEqual(
      sent.room.messages.map((message) => message.id),
      [previous.id, ...state.messages.slice(2).map((message) => message.id)],
    );
    const prompt = JSON.stringify(state.lastRequest);
    assert.ok(prompt.includes(previous.content.text));
    assert.ok(!prompt.includes(unrelated.content.text));
    assert.equal(latest.free_question_used, false);
    assert.equal(latest.last_used_at, "2099-01-01T00:00:00.000Z");
  } finally {
    restore();
  }
});

test("삭제됐거나 조건이 맞지 않는 방은 같은 안내로 거절하고 아무것도 쓰지 않는다", async () => {
  reset();
  try {
    signIn();
    const deleted = seedThread({ user_id: memberId, free_question_used: true });
    const replacement = seedThread({
      user_id: memberId,
      free_question_used: true,
    });
    const otherMember = seedThread({ user_id: otherMemberId });
    const oldGuestToken = "a".repeat(43);
    const oldGuestHash = guestHash(oldGuestToken);
    const guest = seedThread({
      character_key: "todak",
      guest_key_hash: oldGuestHash,
    });
    const claimed = seedThread({
      user_id: memberId,
      guest_key_hash: oldGuestHash,
    });
    seedPass();
    state.threads = state.threads.filter((thread) => thread.id !== deleted.id);

    const rejected = { ok: false, error: "thread_unavailable" };
    async function expectRejected(key, id) {
      const before = historyFingerprint();
      state.calls = [];
      assert.deepEqual(
        await sendChatQuestionAction(key, id, questionText),
        rejected,
      );
      assertHistoryReadOnly(before);
    }

    await expectRejected("mago", deleted.id);
    await expectRejected("mago", "not-a-uuid");
    await expectRejected("unknown", replacement.id);
    await expectRejected("seonnyeo", replacement.id);
    await expectRejected("mago", otherMember.id);
    await expectRejected("todak", guest.id);

    session.data = { user: null };
    session.error = { name: "AuthSessionMissingError" };
    await expectRejected("mago", claimed.id);
    seedThread({
      character_key: "todak",
      guest_key_hash: guestHash("b".repeat(43)),
    });
    await expectRejected("todak", guest.id);
    jar.value = null;
    await expectRejected("todak", guest.id);

    jar.value = oldGuestToken;
    session.error = { name: "AuthRetryableFetchError" };
    await expectRejected("todak", guest.id);
    assert.equal(state.rpcs.length, 0);
    assert.equal(state.generates, 0);
    assert.equal(state.usage.length, 0);
  } finally {
    restore();
  }
});

test("이전 대화는 회원 소유와 같은 상담사의 이전 방만 읽고 쓰지 않는다", async () => {
  reset();
  try {
    signIn();
    state.calls = [];
    const invalid = await loadChatHistoryRoom("not-a-uuid");
    assert.deepEqual(invalid, { ok: true, reader: "member", room: null });
    assert.equal(state.calls.length, 0);

    const hash = guestHash();
    const older = seedThread({
      user_id: memberId,
      character_key: "mago",
      guest_key_hash: hash,
      free_question_used: true,
      created_at: "2026-12-01T00:00:00.000Z",
      last_used_at: "2026-12-01T00:00:00.000Z",
    });
    const newer = seedThread({
      user_id: memberId,
      character_key: "mago",
      free_question_used: true,
      created_at: "2026-12-03T00:00:00.000Z",
      last_used_at: "2026-12-03T00:00:00.000Z",
    });
    const guestRoom = seedThread({
      user_id: null,
      guest_key_hash: hash,
      character_key: "mago",
      last_used_at: "2026-12-04T00:00:00.000Z",
    });
    const other = seedThread({
      user_id: otherMemberId,
      character_key: "todak",
      last_used_at: "2026-12-05T00:00:00.000Z",
    });
    seedUserMessage(older.id, "이전 방 질문", "2026-12-01T00:00:00.500Z");
    seedLockedAnswer(older.id);
    seedUserMessage(newer.id, "최근 방 질문", "2026-12-03T00:00:00.500Z");
    const secret = seedLockedAnswer(other.id);
    secret.content = {
      ...secret.content,
      reason: "다른회원이유문장",
    };
    const before = historyFingerprint();
    state.calls = [];
    const list = await loadChatHistory();
    assert.equal(list.ok, true);
    if (!list.ok) return;
    assert.equal(list.reader, "member");
    assert.equal(list.page, 1);
    assert.equal(list.hasNext, false);
    assert.deepEqual(
      list.items.map((item) => item.id),
      [newer.id, older.id],
    );
    assert.deepEqual(
      list.items.map((item) => item.characterKey),
      ["mago", "mago"],
    );
    assert.equal(JSON.stringify(list).includes("1992"), false);
    const threadCalls = historySelects("saju_chat_threads");
    assert.equal(threadCalls.length, 1);
    assert.equal(hasFilter(threadCalls[0], "eq", "user_id", memberId), true);
    assert.equal(threadCalls[0].limit, null);
    assert.deepEqual(threadCalls[0].order, {
      column: "last_used_at",
      ascending: false,
    });
    assert.deepEqual(threadCalls[0].orders, [
      { column: "last_used_at", ascending: false },
      { column: "id", ascending: false },
    ]);
    assert.deepEqual(threadCalls[0].range, {
      from: 0,
      to: chatHistoryPageSize,
    });
    assert.equal(
      threadCalls[0].filters.some(
        (filter) => filter.column === "guest_key_hash",
      ),
      false,
    );

    const room = await loadChatHistoryRoom(older.id);
    assert.equal(room.ok, true);
    if (!room.ok) return;
    assert.ok(room.room);
    assert.equal(room.room.threadId, older.id);
    assert.equal(room.room.page, 1);
    assert.equal(room.room.hasNext, false);
    assert.equal(room.room.messages[0].text, "이전 방 질문");
    assert.equal(
      room.room.messages.some((message) => message.text === "최근 방 질문"),
      false,
    );
    assert.equal(JSON.stringify(room).includes("1992"), false);
    const messageCalls = historySelects("saju_chat_messages");
    assert.equal(messageCalls.length, 1);
    assert.equal(hasFilter(messageCalls[0], "eq", "thread_id", older.id), true);
    assert.equal(
      hasFilter(messageCalls[0], "eq", "saju_chat_threads.user_id", memberId),
      true,
    );
    assert.match(messageCalls[0].columns, /saju_chat_threads!inner/);
    assert.deepEqual(messageCalls[0].orders, [
      { column: "created_at", ascending: true },
      { column: "id", ascending: true },
    ]);
    assert.deepEqual(messageCalls[0].range, {
      from: 0,
      to: chatHistoryPageSize,
    });

    const stolen = await loadChatHistoryRoom(other.id);
    assert.equal(stolen.ok, true);
    if (!stolen.ok) return;
    assert.equal(stolen.room, null);
    assert.equal(JSON.stringify(stolen).includes("다른회원이유문장"), false);
    const guestOpen = await loadChatHistoryRoom(guestRoom.id);
    assert.equal(guestOpen.ok, true);
    if (!guestOpen.ok) return;
    assert.equal(guestOpen.room, null);
    assert.equal(guestRoom.user_id, null);
    assert.equal(guestRoom.last_used_at, "2026-12-04T00:00:00.000Z");
    assert.equal(newer.last_used_at, "2026-12-03T00:00:00.000Z");
    assertHistoryReadOnly(before);
    assert.equal(jar.sets.length, 0);
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("이전 대화는 비회원 쿠키와 빈 user_id로만 이전 방을 읽는다", async () => {
  reset();
  try {
    const hash = guestHash();
    const otherHash = createHash("sha256").update("b".repeat(43)).digest("hex");
    const older = seedThread({
      user_id: null,
      guest_key_hash: hash,
      character_key: "seonnyeo",
      free_question_used: true,
      last_used_at: "2026-12-02T00:00:00.000Z",
    });
    const newer = seedThread({
      user_id: null,
      guest_key_hash: hash,
      character_key: "seonnyeo",
      free_question_used: true,
      last_used_at: "2026-12-06T00:00:00.000Z",
    });
    const claimed = seedThread({
      user_id: memberId,
      guest_key_hash: hash,
      character_key: "seonnyeo",
      last_used_at: "2026-12-07T00:00:00.000Z",
    });
    const stranger = seedThread({
      user_id: null,
      guest_key_hash: otherHash,
      character_key: "mago",
      last_used_at: "2026-12-08T00:00:00.000Z",
    });
    seedUserMessage(older.id, "예전 질문", "2026-12-02T00:00:00.500Z");
    seedLockedAnswer(older.id);
    const before = historyFingerprint();
    state.calls = [];
    const list = await loadChatHistory();
    assert.equal(list.ok, true);
    if (!list.ok) return;
    assert.equal(list.reader, "guest");
    assert.equal(list.page, 1);
    assert.equal(list.hasNext, false);
    assert.deepEqual(
      list.items.map((item) => item.id),
      [newer.id, older.id],
    );
    assert.deepEqual(
      list.items.map((item) => item.characterKey),
      ["seonnyeo", "seonnyeo"],
    );
    const threadCalls = historySelects("saju_chat_threads");
    assert.equal(threadCalls.length, 1);
    assert.equal(hasFilter(threadCalls[0], "eq", "guest_key_hash", hash), true);
    assert.equal(hasFilter(threadCalls[0], "is", "user_id", null), true);
    assert.equal(threadCalls[0].limit, null);
    assert.deepEqual(threadCalls[0].orders, [
      { column: "last_used_at", ascending: false },
      { column: "id", ascending: false },
    ]);
    assert.deepEqual(threadCalls[0].range, {
      from: 0,
      to: chatHistoryPageSize,
    });

    const room = await loadChatHistoryRoom(older.id);
    assert.equal(room.ok, true);
    if (!room.ok || !room.room) return;
    assert.equal(room.room.messages[0].text, "예전 질문");
    assert.equal(room.room.page, 1);
    assert.equal(room.room.hasNext, false);
    assert.equal(room.room.isMember, false);
    const guestAnswer = room.room.messages.find(
      (message) => message.role === "assistant",
    );
    assert.ok(guestAnswer);
    assert.equal(guestAnswer.locked, true);
    assert.equal(guestAnswer.reason, undefined);
    assert.equal(JSON.stringify(room.room).includes(hiddenReason), false);
    const messageCalls = historySelects("saju_chat_messages");
    assert.equal(messageCalls.length, 1);
    assert.equal(
      hasFilter(
        messageCalls[0],
        "eq",
        "saju_chat_threads.guest_key_hash",
        hash,
      ),
      true,
    );
    assert.equal(
      hasFilter(messageCalls[0], "is", "saju_chat_threads.user_id", null),
      true,
    );
    assert.match(messageCalls[0].columns, /saju_chat_threads!inner/);
    assert.deepEqual(messageCalls[0].orders, [
      { column: "created_at", ascending: true },
      { column: "id", ascending: true },
    ]);
    assert.deepEqual(messageCalls[0].range, {
      from: 0,
      to: chatHistoryPageSize,
    });

    const hiddenClaimed = await loadChatHistoryRoom(claimed.id);
    assert.equal(hiddenClaimed.ok, true);
    if (!hiddenClaimed.ok) return;
    assert.equal(hiddenClaimed.room, null);
    const hiddenStranger = await loadChatHistoryRoom(stranger.id);
    assert.equal(hiddenStranger.ok, true);
    if (!hiddenStranger.ok) return;
    assert.equal(hiddenStranger.room, null);
    assert.equal(claimed.user_id, memberId);
    assert.equal(claimed.last_used_at, "2026-12-07T00:00:00.000Z");
    assert.equal(stranger.user_id, null);
    assertHistoryReadOnly(before);
    assert.equal(jar.sets.length, 0);
    assert.equal(jar.value, "a".repeat(43));
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("쿠키가 없거나 로그인 확인에 실패하면 비회원 목록으로 넘기지 않는다", async () => {
  reset();
  try {
    const hash = createHash("sha256").update("a".repeat(43)).digest("hex");
    const guestRoom = seedThread({
      user_id: null,
      guest_key_hash: hash,
      last_used_at: "2026-12-04T00:00:00.000Z",
    });
    const before = historyFingerprint();
    state.calls = [];
    const missing = await loadChatHistory();
    assert.deepEqual(missing, { ok: true, reader: "none", items: [] });
    const missingRoom = await loadChatHistoryRoom(guestRoom.id);
    assert.deepEqual(missingRoom, { ok: true, reader: "none", room: null });
    jar.value = "not-a-cookie";
    const broken = await loadChatHistory();
    assert.deepEqual(broken, { ok: true, reader: "none", items: [] });
    assert.equal(jar.value, "not-a-cookie");
    assert.equal(jar.sets.length, 0);
    assert.equal(state.calls.length, 0);

    jar.value = "a".repeat(43);
    session.data = { user: null };
    session.error = { name: "AuthRetryableFetchError" };
    const failed = await loadChatHistory();
    assert.deepEqual(failed, { ok: false, error: "unavailable" });
    const failedRoom = await loadChatHistoryRoom(guestRoom.id);
    assert.deepEqual(failedRoom, { ok: false, error: "unavailable" });
    session.throw = true;
    const thrown = await loadChatHistory();
    assert.deepEqual(thrown, { ok: false, error: "unavailable" });
    assert.equal(state.calls.length, 0);
    assert.equal(guestRoom.user_id, null);
    assert.equal(guestRoom.last_used_at, "2026-12-04T00:00:00.000Z");
    assertHistoryReadOnly(before);
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("이전 대화는 상담권에 따라 답변 범위를 정하고 쓰지 않는다", async () => {
  reset();
  try {
    signIn();
    const thread = seedThread({
      user_id: memberId,
      free_question_used: true,
      last_used_at: "2026-12-04T00:00:00.000Z",
    });
    seedUserMessage(thread.id, questionText, "2026-12-04T00:00:00.500Z");
    const locked = seedLockedAnswer(thread.id);
    const before = historyFingerprint();
    state.calls = [];
    const closed = await loadChatHistoryRoom(thread.id);
    assert.equal(closed.ok, true);
    if (!closed.ok || !closed.room) return;
    const answer = closed.room.messages.find(
      (message) => message.role === "assistant",
    );
    assert.deepEqual(answer, {
      id: locked.id,
      role: "assistant",
      conclusion: "결론만 보여요",
      locked: true,
      createdAt: locked.created_at,
    });
    assert.equal(closed.room.state, "free_used");
    assert.equal(locked.locked, true);
    assert.equal(locked.content.reason, hiddenReason);
    assertHistoryReadOnly(before);
    assert.equal(jar.sets.length, 0);
    assert.equal(state.generates, 0);

    const pass = seedPass({ questions_used: 2 });
    const openBefore = historyFingerprint();
    state.calls = [];
    const opened = await loadChatHistoryRoom(thread.id);
    assert.equal(opened.ok, true);
    if (!opened.ok || !opened.room) return;
    const revealed = opened.room.messages.find(
      (message) => message.role === "assistant",
    );
    assert.ok(revealed);
    assert.equal(revealed.locked, false);
    assert.equal(revealed.conclusion, "결론만 보여요");
    assert.equal(revealed.reason, hiddenReason);
    assert.equal(revealed.timing, "올해 가을");
    assert.equal(revealed.advice, "천천히 해보세요");
    assert.deepEqual(revealed.suggestedQuestions, ["가을은 어때요?"]);
    assert.equal(pass.questions_used, 2);
    assert.equal(locked.locked, true);
    assert.equal(thread.last_used_at, "2026-12-04T00:00:00.000Z");
    assert.equal(thread.user_id, memberId);
    assertHistoryReadOnly(openBefore);
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

function seedHistoryMessage(threadId, id, createdAt, content, locked = false) {
  const row = {
    id,
    thread_id: threadId,
    role: locked ? "assistant" : "user",
    content,
    locked,
    created_at: createdAt,
  };
  state.messages.push(row);
  return row;
}

test("이전 대화 다음 페이지는 회원 소유와 안정적인 순서를 유지한다", async () => {
  reset();
  try {
    signIn();
    const stamp = "2026-12-04T00:00:00.000Z";
    const owned = [];
    for (let n = 1; n <= chatHistoryPageSize + 2; n += 1) {
      owned.push(
        seedThread({
          id: historyId(n),
          user_id: memberId,
          free_question_used: true,
          created_at: stamp,
          last_used_at: stamp,
        }),
      );
    }
    const older = seedThread({
      id: historyId(50),
      user_id: memberId,
      free_question_used: true,
      created_at: "2026-12-01T00:00:00.000Z",
      last_used_at: "2026-12-01T00:00:00.000Z",
    });
    const stranger = seedThread({
      id: historyId(99),
      user_id: otherMemberId,
      free_question_used: true,
      last_used_at: "2026-12-05T00:00:00.000Z",
    });
    const thread = owned[0];
    const messageStamp = "2026-12-04T01:00:00.000Z";
    for (let n = 1; n <= chatHistoryPageSize + 2; n += 1) {
      seedHistoryMessage(thread.id, historyId(n), messageStamp, {
        text: `질문${n}`,
      });
    }
    seedHistoryMessage(
      thread.id,
      historyId(30),
      "2026-12-04T02:00:00.000Z",
      {
        conclusion: "다음페이지결론",
        reason: hiddenReason,
        timing: "올해 가을",
        advice: "천천히 해보세요",
        suggested_questions: ["가을은 어때요?"],
      },
      true,
    );
    seedHistoryMessage(stranger.id, historyId(31), messageStamp, {
      text: "다른회원질문고유",
    });
    const listOrder = owned
      .map((row) => row.id)
      .sort((left, right) => right.localeCompare(left));
    listOrder.push(older.id);
    const messageOrder = [];
    for (let n = 1; n <= chatHistoryPageSize + 2; n += 1) {
      messageOrder.push(historyId(n));
    }
    messageOrder.push(historyId(30));
    const before = historyFingerprint();
    state.calls = [];
    assert.deepEqual(await loadChatHistory(0), {
      ok: false,
      error: "failed",
    });
    assert.deepEqual(await loadChatHistory(1.5), {
      ok: false,
      error: "failed",
    });
    assert.deepEqual(await loadChatHistoryRoom(thread.id, 0), {
      ok: false,
      error: "failed",
    });
    assert.equal(state.calls.length, 0);

    const first = await loadChatHistory(1);
    const second = await loadChatHistory(2);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(first.reader, "member");
    assert.equal(second.reader, "member");
    assert.equal(first.page, 1);
    assert.equal(first.hasNext, true);
    assert.equal(second.page, 2);
    assert.equal(second.hasNext, false);
    assert.deepEqual(
      first.items.map((item) => item.id),
      listOrder.slice(0, chatHistoryPageSize),
    );
    assert.deepEqual(
      second.items.map((item) => item.id),
      listOrder.slice(chatHistoryPageSize),
    );
    assert.equal(second.items.some((item) => item.id === stranger.id), false);
    assert.equal(
      first.items.some((item) => second.items.some((next) => next.id === item.id)),
      false,
    );
    const listCalls = historySelects("saju_chat_threads").filter(
      (call) => call.range,
    );
    assert.equal(listCalls.length, 2);
    assert.equal(hasFilter(listCalls[1], "eq", "user_id", memberId), true);
    assert.equal(
      listCalls[1].filters.some((filter) => filter.column === "guest_key_hash"),
      false,
    );
    assert.deepEqual(listCalls[1].orders, [
      { column: "last_used_at", ascending: false },
      { column: "id", ascending: false },
    ]);
    assert.deepEqual(listCalls[1].range, {
      from: chatHistoryPageSize,
      to: chatHistoryPageSize * 2,
    });

    const opened = await loadChatHistoryRoom(thread.id, 1);
    const nextMessages = await loadChatHistoryRoom(thread.id, 2);
    assert.equal(opened.ok, true);
    assert.equal(nextMessages.ok, true);
    if (!opened.ok || !opened.room || !nextMessages.ok || !nextMessages.room) {
      return;
    }
    assert.equal(opened.room.hasNext, true);
    assert.equal(nextMessages.room.page, 2);
    assert.equal(nextMessages.room.hasNext, false);
    assert.deepEqual(
      opened.room.messages.map((message) => message.id),
      messageOrder.slice(0, chatHistoryPageSize),
    );
    assert.deepEqual(
      nextMessages.room.messages.map((message) => message.id),
      messageOrder.slice(chatHistoryPageSize),
    );
    assert.equal(
      nextMessages.room.messages[0].text,
      `질문${chatHistoryPageSize + 1}`,
    );
    const tail = nextMessages.room.messages.at(-1);
    assert.ok(tail);
    assert.equal(tail.locked, true);
    assert.equal(tail.conclusion, "다음페이지결론");
    assert.equal(tail.reason, undefined);
    assert.equal(JSON.stringify(nextMessages).includes(hiddenReason), false);
    assert.equal(JSON.stringify(nextMessages).includes("다른회원질문고유"), false);
    assert.equal(JSON.stringify(nextMessages).includes("1992"), false);
    const messageCalls = historySelects("saju_chat_messages");
    const messagePage = messageCalls.find(
      (call) => call.range && call.range.from === chatHistoryPageSize,
    );
    assert.ok(messagePage);
    assert.equal(hasFilter(messagePage, "eq", "thread_id", thread.id), true);
    assert.equal(
      hasFilter(messagePage, "eq", "saju_chat_threads.user_id", memberId),
      true,
    );
    assert.match(messagePage.columns, /saju_chat_threads!inner/);
    assert.deepEqual(messagePage.orders, [
      { column: "created_at", ascending: true },
      { column: "id", ascending: true },
    ]);
    assert.deepEqual(messagePage.range, {
      from: chatHistoryPageSize,
      to: chatHistoryPageSize * 2,
    });
    assert.equal(stranger.user_id, otherMemberId);
    assert.equal(older.last_used_at, "2026-12-01T00:00:00.000Z");
    assert.equal(thread.last_used_at, stamp);
    assertHistoryReadOnly(before);
    assert.equal(jar.sets.length, 0);
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("이전 대화 다음 페이지는 비회원 쿠키와 빈 user_id로만 읽는다", async () => {
  reset();
  try {
    const hash = guestHash();
    const otherHash = createHash("sha256").update("b".repeat(43)).digest("hex");
    const stamp = "2026-12-06T00:00:00.000Z";
    const owned = [];
    for (let n = 1; n <= chatHistoryPageSize + 1; n += 1) {
      owned.push(
        seedThread({
          id: historyId(n),
          user_id: null,
          guest_key_hash: hash,
          character_key: "seonnyeo",
          free_question_used: true,
          last_used_at: stamp,
        }),
      );
    }
    const claimed = seedThread({
      id: historyId(98),
      user_id: memberId,
      guest_key_hash: hash,
      character_key: "seonnyeo",
      last_used_at: "2026-12-07T00:00:00.000Z",
    });
    const stranger = seedThread({
      id: historyId(99),
      user_id: null,
      guest_key_hash: otherHash,
      character_key: "mago",
      last_used_at: "2026-12-08T00:00:00.000Z",
    });
    const thread = owned[0];
    for (let n = 1; n <= chatHistoryPageSize; n += 1) {
      seedHistoryMessage(thread.id, historyId(n), stamp, { text: `질문${n}` });
    }
    seedHistoryMessage(
      thread.id,
      historyId(chatHistoryPageSize + 1),
      stamp,
      {
        conclusion: "비회원다음결론",
        reason: hiddenReason,
        timing: "올해 가을",
        advice: "천천히 해보세요",
        suggested_questions: [],
      },
      true,
    );
    seedHistoryMessage(stranger.id, historyId(97), stamp, {
      text: "다른손님질문고유",
    });
    const listOrder = owned
      .map((row) => row.id)
      .sort((left, right) => right.localeCompare(left));
    const before = historyFingerprint();
    state.calls = [];
    const first = await loadChatHistory(1);
    const second = await loadChatHistory(2);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(first.reader, "guest");
    assert.equal(second.reader, "guest");
    assert.equal(first.hasNext, true);
    assert.equal(second.page, 2);
    assert.equal(second.hasNext, false);
    assert.deepEqual(
      second.items.map((item) => item.id),
      listOrder.slice(chatHistoryPageSize),
    );
    assert.equal(second.items.some((item) => item.id === claimed.id), false);
    assert.equal(second.items.some((item) => item.id === stranger.id), false);
    const listCalls = historySelects("saju_chat_threads").filter(
      (call) => call.range && call.range.from === chatHistoryPageSize,
    );
    assert.equal(listCalls.length, 1);
    assert.equal(hasFilter(listCalls[0], "eq", "guest_key_hash", hash), true);
    assert.equal(hasFilter(listCalls[0], "is", "user_id", null), true);
    assert.deepEqual(listCalls[0].orders, [
      { column: "last_used_at", ascending: false },
      { column: "id", ascending: false },
    ]);

    const nextMessages = await loadChatHistoryRoom(thread.id, 2);
    assert.equal(nextMessages.ok, true);
    if (!nextMessages.ok || !nextMessages.room) return;
    assert.equal(nextMessages.room.isMember, false);
    assert.equal(nextMessages.room.messages.length, 1);
    assert.equal(nextMessages.room.messages[0].locked, true);
    assert.equal(nextMessages.room.messages[0].conclusion, "비회원다음결론");
    assert.equal(nextMessages.room.messages[0].reason, undefined);
    assert.equal(JSON.stringify(nextMessages).includes(hiddenReason), false);
    assert.equal(JSON.stringify(nextMessages).includes("다른손님질문고유"), false);
    const messageCalls = historySelects("saju_chat_messages").filter(
      (call) => call.range && call.range.from === chatHistoryPageSize,
    );
    assert.equal(messageCalls.length, 1);
    assert.equal(hasFilter(messageCalls[0], "eq", "thread_id", thread.id), true);
    assert.equal(
      hasFilter(
        messageCalls[0],
        "eq",
        "saju_chat_threads.guest_key_hash",
        hash,
      ),
      true,
    );
    assert.equal(
      hasFilter(messageCalls[0], "is", "saju_chat_threads.user_id", null),
      true,
    );
    assert.match(messageCalls[0].columns, /saju_chat_threads!inner/);
    assert.equal(claimed.user_id, memberId);
    assert.equal(stranger.guest_key_hash, otherHash);
    assertHistoryReadOnly(before);
    assert.equal(jar.sets.length, 0);
    assert.equal(jar.value, "a".repeat(43));
    assert.equal(state.generates, 0);
  } finally {
    restore();
  }
});

test("이전 대화 조회는 방 조회 함수와 쿠키 발급을 쓰지 않는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/chat/service.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const history = source.slice(source.indexOf("// 이전 대화 열람"));
  assert.match(history, /export async function loadChatHistoryRoom/);
  assert.equal(history.includes("findThread"), false);
  assert.equal(history.includes("ensureGuestHash"), false);
  assert.equal(history.includes(".update("), false);
  assert.equal(history.includes(".insert("), false);
  assert.equal(history.includes(".rpc("), false);
  assert.equal(history.includes("last_used_at:"), false);
  assert.match(history, /saju_chat_threads!inner/);
  assert.match(history, /currentGuestHash/);
  assert.match(history, /\.range\(from, to\)/);
  assert.match(history, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(history, /\.order\("id", \{ ascending: true \}\)/);
});
