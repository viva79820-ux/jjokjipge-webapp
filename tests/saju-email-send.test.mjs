import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const previousSecret = process.env.SAJU_ACCESS_SECRET;
const previousResend = process.env.RESEND_API_KEY;
const previousFetch = globalThis.fetch;
const previousError = console.error;
const secret = "saju-email-test-secret-32chars-ok";
const resendKey = "test-resend-key";
const orderId = "30000000-0000-4000-8000-000000000001";
const otherOrderId = "30000000-0000-4000-8000-000000000002";
const birthLabel = "양력 1988년 7월 27일 · 14시 41분 · 여성";
const customerName = "메일검사홍길동";
const customerPhone = "010-4242-9090";
const summary = "AI 가상 상담사입니다. 힘을 한곳에 모을 때 일이 풀립니다.";
const shownSummary = "힘을 한곳에 모을 때 일이 풀립니다.";
const productName = "정통 종합사주";
const guestEmail = "guest@example.com";
const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

process.env.SAJU_ACCESS_SECRET = secret;
process.env.RESEND_API_KEY = resendKey;

const memory = {
  rows: [],
  calls: [],
  sent: [],
  logs: [],
  reportIds: [],
  productSlugs: [],
  viewResult: null,
  productName,
  productError: false,
  fetchStatus: 200,
  insertError: null,
  selectError: null,
  deleteError: null,
};

function resetMemory() {
  memory.rows = [];
  memory.calls = [];
  memory.sent = [];
  memory.logs = [];
  memory.reportIds = [];
  memory.productSlugs = [];
  memory.viewResult = null;
  memory.productName = productName;
  memory.productError = false;
  memory.fetchStatus = 200;
  memory.insertError = null;
  memory.selectError = null;
  memory.deleteError = null;
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "eq") return value === filter.value;
    if (typeof value !== "string" || typeof filter.value !== "string") {
      return false;
    }
    if (filter.op === "gte") return value >= filter.value;
    if (filter.op === "lt") return value < filter.value;
    return false;
  });
}

function run(query) {
  memory.calls.push({
    op: query.op,
    table: query.table,
    filters: query.filters.map((filter) => ({ ...filter })),
    payload: query.payload == null ? null : structuredClone(query.payload),
  });
  if (query.table !== "saju_email_sends") {
    return { data: null, count: null, error: { code: "42P01" } };
  }
  if (query.op === "select") {
    if (memory.selectError) {
      return { data: null, count: null, error: memory.selectError };
    }
    const matched = memory.rows.filter((row) => matches(row, query.filters));
    return { data: null, count: matched.length, error: null };
  }
  if (query.op === "insert") {
    if (memory.insertError) return { data: null, error: memory.insertError };
    memory.rows.push(structuredClone(query.payload));
    return { data: null, error: null };
  }
  if (query.op === "delete") {
    if (memory.deleteError) return { data: null, error: memory.deleteError };
    memory.rows = memory.rows.filter((row) => !matches(row, query.filters));
    return { data: null, error: null };
  }
  return { data: null, count: null, error: { code: "XX000" } };
}

function createAdminClient() {
  return {
    from(table) {
      const query = { table, op: "select", filters: [], payload: null };
      const api = {
        select() {
          query.op = "select";
          return api;
        },
        insert(payload) {
          query.op = "insert";
          query.payload = payload;
          return api;
        },
        delete() {
          query.op = "delete";
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        gte(column, value) {
          query.filters.push({ op: "gte", column, value });
          return api;
        },
        lt(column, value) {
          query.filters.push({ op: "lt", column, value });
          return api;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => run(query))
            .then(resolve, reject);
        },
      };
      return api;
    },
  };
}

function loadTree(specifier) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    if (existsSync(path) && statSync(path).isDirectory()) {
      const index = ["index.ts", "index.tsx", "index.js"]
        .map((item) => join(path, item))
        .find((item) => existsSync(item));
      if (index) return index;
    }
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    const key = filename.replaceAll("\\", "/");
    if (cache.has(key)) return cache.get(key);
    if (key.endsWith("/lib/ai-saju/report-view.ts")) {
      const stub = {
        async getSajuReportView(id) {
          memory.reportIds.push(id);
          return memory.viewResult;
        },
      };
      cache.set(key, stub);
      return stub;
    }
    if (key.endsWith("/lib/ai-saju/product-detail.ts")) {
      const stub = {
        async getAiSajuProduct(slug) {
          memory.productSlugs.push(slug);
          if (memory.productError) throw new Error("product");
          if (!memory.productName) return null;
          return { slug, displayName: memory.productName };
        },
      };
      cache.set(key, stub);
      return stub;
    }
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(key, commonjs.exports);
    const parent = new URL(`file:///${key}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "server-only") return {};
        if (name === "next/headers") {
          return { headers: async () => memory.headers };
        }
        if (name === "@/lib/supabase/admin") return { createAdminClient };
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

const emailSend = loadTree("../lib/ai-saju/email-send.ts");
const limit = loadTree("../lib/ai-saju/lookup-limit.ts");
const previewCalc = loadTree("../lib/ai-saju/preview-calculation.ts");
const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

function hmacRecipient(value) {
  const key = createHmac("sha256", secret).update("email-recipient").digest();
  return createHmac("sha256", key).update(value).digest("hex");
}

function ago(milliseconds) {
  return new Date(Date.now() - milliseconds).toISOString();
}

function row(patch) {
  return {
    kind: "preview",
    order_id: null,
    client_key_hash: "a".repeat(64),
    recipient_hash: "b".repeat(64),
    created_at: ago(10 * 60 * 1000),
    ...patch,
  };
}

function readyView(patch = {}) {
  return {
    ok: true,
    view: {
      orderId,
      productName,
      customerName,
      birthLabel,
      phone: customerPhone,
      reportStatus: "ready",
      report: { summary },
      ...patch,
    },
  };
}

function reportForm(patch = {}) {
  const form = new FormData();
  form.set("orderId", orderId);
  form.set("email", `  ${guestEmail.toUpperCase()}  `);
  form.set("emailConsent", "on");
  form.set("reading", `${birthLabel} ${customerPhone} ${customerName}`);
  form.set("phone", customerPhone);
  form.set("name", customerName);
  form.set("productName", "가짜상품1988년");
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) form.delete(key);
    else form.set(key, value);
  }
  return form;
}

function previewForm(patch = {}) {
  const form = new FormData();
  form.set("productSlug", "traditional-saju");
  form.set("calendar", "solar");
  form.set("year", "1988");
  form.set("month", "7");
  form.set("day", "27");
  form.set("hour", "14");
  form.set("minute", "41");
  form.set("gender", "female");
  form.set("consent", "on");
  form.set("email", guestEmail);
  form.set("emailConsent", "on");
  form.set("reading", `${birthLabel} ${customerPhone}`);
  form.set("phone", customerPhone);
  form.set("name", customerName);
  form.set("productName", "가짜상품1988년");
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) form.delete(key);
    else form.set(key, value);
  }
  return form;
}

function assertPrivate(mail) {
  const blob = `${mail.subject}\n${mail.html}\n${mail.text}`;
  assert.equal(blob.includes("1988"), false);
  assert.equal(blob.includes("14시 41분"), false);
  assert.equal(blob.includes(customerPhone), false);
  assert.equal(blob.includes("01042429090"), false);
  assert.equal(blob.includes(customerName), false);
  assert.equal(blob.includes("가짜상품"), false);
  assert.equal(blob.includes("token="), false);
}

test.beforeEach(() => {
  resetMemory();
  memory.headers = new Headers({ "x-forwarded-for": "203.0.113.10" });
  console.error = (...args) => {
    memory.logs.push(args.map((item) => String(item)).join(" "));
  };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    memory.sent.push(body);
    return new Response("{}", { status: memory.fetchStatus });
  };
});

test.after(() => {
  process.env.SAJU_ACCESS_SECRET = previousSecret;
  process.env.RESEND_API_KEY = previousResend;
  globalThis.fetch = previousFetch;
  console.error = previousError;
});

test("주소는 앞뒤를 지우고 소문자로 만들며 형식이 아니면 거절한다", () => {
  assert.equal(
    emailSend.normalizeRecipientEmail("  User@Example.COM "),
    "user@example.com",
  );
  assert.equal(
    emailSend.normalizeRecipientEmail("user@example.com"),
    "user@example.com",
  );
  const local = "a".repeat(64);
  const domain = `${"b".repeat(185)}.com`;
  assert.equal(`${local}@${domain}`.length, 254);
  assert.equal(
    emailSend.normalizeRecipientEmail(`${local}@${domain}`),
    `${local}@${domain}`,
  );
  assert.equal(emailSend.normalizeRecipientEmail(`${local}c@${domain}`), null);
  assert.equal(emailSend.normalizeRecipientEmail("user@example"), null);
  assert.equal(
    emailSend.normalizeRecipientEmail("user example@example.com"),
    null,
  );
  assert.equal(emailSend.normalizeRecipientEmail(""), null);
  assert.equal(emailSend.normalizeRecipientEmail("  "), null);
  assert.equal(emailSend.normalizeRecipientEmail(null), null);
});

test("수신 해시는 email-recipient 구분으로 64자 hex다", () => {
  const email = emailSend.normalizeRecipientEmail("  User@Example.COM ");
  const hash = emailSend.hashEmailRecipient(email);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, hmacRecipient(email));
  assert.equal(hash, emailSend.hashEmailRecipient("user@example.com"));
  assert.notEqual(hash, limit.hashClientKey(email));
  assert.notEqual(hash, limit.hashClientKey(`email-recipient:${email}`));
  const client = limit.hashClientKey("203.0.113.10");
  assert.match(client, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, client);
  process.env.SAJU_ACCESS_SECRET = " ";
  try {
    assert.equal(emailSend.hashEmailRecipient(email), null);
  } finally {
    process.env.SAJU_ACCESS_SECRET = secret;
  }
});

test("결과지 메일에는 요약과 링크만 있고 생년월일·휴대폰·이름은 없다", async () => {
  memory.viewResult = readyView();
  const result = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(result.ok, true);
  assert.equal(
    result.message,
    "메일을 보냈어요. 안 보이면 스팸함도 확인해 주세요.",
  );
  assert.equal(memory.sent.length, 1);
  const mail = memory.sent[0];
  assert.deepEqual(mail.to, [guestEmail]);
  assert.equal(mail.subject, "[쪽집게천사 운세통] 요청하신 결과지 안내");
  assert.match(mail.text, new RegExp(shownSummary));
  assert.match(mail.html, new RegExp(shownSummary));
  assert.equal(mail.text.includes("AI 가상 상담사입니다"), false);
  assert.match(mail.text, /정통 종합사주/);
  assert.match(
    mail.text,
    new RegExp(`https://angelsaju.com/ai-saju/report/${orderId}(?!\\?)`),
  );
  assert.match(
    mail.html,
    new RegExp(`https://angelsaju.com/ai-saju/report/${orderId}`),
  );
  assert.match(
    mail.text,
    /비회원은 다른 기기에서 열 때 주문할 때 입력한 이름과 휴대폰 번호로 한 번 조회해 주세요\./,
  );
  assertPrivate(mail);
  const inserted = memory.calls.find((call) => call.op === "insert");
  assert.equal(inserted.payload.kind, "report");
  assert.equal(inserted.payload.order_id, orderId);
  assert.equal(JSON.stringify(inserted.payload).includes("@"), false);
  assert.equal(JSON.stringify(inserted.payload).includes(guestEmail), false);
  assert.equal(memory.logs.join("\n").includes(guestEmail), false);
  assert.equal(memory.logs.join("\n").includes("1988"), false);
});

test("무료 풀이 메일은 다시 계산한 문장만 담고 화면 글과 생년월일은 받지 않는다", async () => {
  const form = previewForm();
  const preview = previewCalc.previewFromFields(form);
  assert.equal(preview.ok, true);
  const lines = emailSend.previewReadingLines(preview.preview);
  assert.equal(lines.includes(preview.preview.birthLabel), false);
  const result = await emailSend.deliverSajuPreviewEmail(form);
  assert.equal(result.ok, true);
  assert.equal(memory.productSlugs[0], "traditional-saju");
  const mail = memory.sent[0];
  assert.equal(mail.subject, "[쪽집게천사 운세통] 요청하신 무료 풀이");
  assert.match(mail.text, /정통 종합사주/);
  assert.match(
    mail.text,
    /https:\/\/angelsaju\.com\/ai-saju\/start\/traditional-saju\n/,
  );
  assert.ok(lines.some((line) => mail.text.includes(line)));
  assert.ok(lines.some((line) => mail.html.includes(line)));
  assert.equal(mail.text.includes(form.get("reading")), false);
  assertPrivate(mail);
  assert.equal(mail.text.includes(preview.preview.birthLabel), false);
  const inserted = memory.calls.find((call) => call.op === "insert");
  assert.equal(inserted.payload.kind, "preview");
  assert.equal(inserted.payload.order_id, null);
  assert.equal(JSON.stringify(inserted.payload).includes(guestEmail), false);
  assert.deepEqual(memory.reportIds, []);
});

test("동의가 없거나 결과지를 볼 수 없으면 보내지 않는다", async () => {
  memory.viewResult = readyView();
  const missing = await emailSend.deliverSajuReportEmail(
    reportForm({ emailConsent: null }),
  );
  assert.equal(missing.ok, false);
  assert.equal(memory.sent.length, 0);
  assert.equal(memory.rows.length, 0);
  assert.equal(memory.calls.length, 0);

  memory.viewResult = { ok: false, error: "no_access" };
  const denied = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(denied.ok, false);
  assert.equal(
    denied.message,
    "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
  );
  assert.equal(memory.sent.length, 0);
  assert.equal(memory.rows.length, 0);
  assert.deepEqual(memory.reportIds, [orderId]);

  memory.viewResult = readyView({ reportStatus: "generating", report: null });
  const waiting = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(waiting.ok, false);
  assert.equal(memory.sent.length, 0);

  const preview = await emailSend.deliverSajuPreviewEmail(
    previewForm({ emailConsent: null }),
  );
  assert.equal(preview.ok, false);
  assert.equal(memory.sent.length, 0);
  assert.equal(memory.rows.length, 0);
});

test("같은 접속은 1시간에 5통, 같은 주소는 24시간에 3통, 결과지는 주문마다 24시간에 3통이다", async () => {
  const clientHash = limit.hashClientKey("203.0.113.10");
  const recipientHash = emailSend.hashEmailRecipient(guestEmail);
  memory.rows = Array.from({ length: 5 }, (_, index) =>
    row({
      client_key_hash: clientHash,
      recipient_hash: `${index}`.padStart(64, "c"),
      created_at: ago(20 * 60 * 1000),
    }),
  );
  memory.viewResult = readyView();
  const limitedClient = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(limitedClient.ok, false);
  assert.equal(limitedClient.message, "잠시 후 다시 시도해 주세요.");
  assert.equal(memory.sent.length, 0);
  assert.equal(memory.rows.length, 5);
  assert.equal(memory.logs.join("\n").includes(guestEmail), false);

  memory.rows = Array.from({ length: 3 }, (_, index) =>
    row({
      client_key_hash: `${index}`.padStart(64, "d"),
      recipient_hash: recipientHash,
      created_at: ago(2 * hourMs),
    }),
  );
  const limitedRecipient = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(limitedRecipient.message, "잠시 후 다시 시도해 주세요.");
  assert.equal(memory.sent.length, 0);
  assert.equal(
    memory.rows.filter((item) => item.recipient_hash === recipientHash).length,
    3,
  );

  memory.rows = Array.from({ length: 3 }, (_, index) =>
    row({
      kind: "report",
      order_id: orderId,
      client_key_hash: `${index}`.padStart(64, "e"),
      recipient_hash: `${index}`.padStart(64, "f"),
      created_at: ago(3 * hourMs),
    }),
  );
  const limitedOrder = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(limitedOrder.message, "잠시 후 다시 시도해 주세요.");
  assert.equal(memory.sent.length, 0);

  const preview = await emailSend.deliverSajuPreviewEmail(
    previewForm({ email: "other@example.com" }),
  );
  assert.equal(preview.ok, true);
  assert.equal(memory.sent.length, 1);
  assert.equal(
    memory.rows.filter((item) => item.order_id === orderId).length,
    3,
  );

  memory.sent = [];
  memory.rows = [
    row({
      kind: "report",
      order_id: otherOrderId,
      client_key_hash: clientHash,
      recipient_hash: "1".padStart(64, "a"),
      created_at: ago(30 * 60 * 1000),
    }),
  ];
  const otherOrder = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(otherOrder.ok, true);
});

test("24시간이 지난 기록은 검사 전에 지우고, 발송 실패도 횟수에 남긴다", async () => {
  const clientHash = limit.hashClientKey("203.0.113.10");
  memory.rows = [
    row({
      client_key_hash: clientHash,
      created_at: ago(dayMs + hourMs),
    }),
    row({
      client_key_hash: clientHash,
      recipient_hash: "9".repeat(64),
      created_at: ago(2 * hourMs),
    }),
  ];
  memory.viewResult = readyView();
  memory.fetchStatus = 500;
  const failed = await emailSend.deliverSajuReportEmail(reportForm());
  assert.equal(failed.ok, false);
  assert.equal(
    failed.message,
    "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
  );
  assert.equal(
    memory.rows.some((item) => item.created_at < ago(dayMs)),
    false,
  );
  assert.equal(memory.rows.length, 2);
  assert.equal(memory.sent.length, 1);
  const ops = memory.calls.map((call) => call.op);
  assert.ok(ops.indexOf("delete") < ops.indexOf("select"));
  assert.ok(ops.indexOf("select") < ops.indexOf("insert"));
  assert.equal(
    memory.logs.some((line) => line.includes(guestEmail)),
    false,
  );
  assert.match(memory.logs.join("\n"), /request_failed/);

  memory.fetchStatus = 200;
  memory.sent = [];
  const again = await emailSend.deliverSajuReportEmail(
    reportForm({ email: "next@example.com" }),
  );
  assert.equal(again.ok, true);
  assert.equal(memory.rows.length, 3);
});

test("화면 버튼과 동의 문장이 결과지와 무료 풀이에 있다", () => {
  const form = read("components/ai-saju/email-request-form.tsx");
  const screen = read("components/ai-saju/report/report-screen.tsx");
  const preview = read("components/ai-saju/start/preview-step.tsx");
  const actions = read("lib/ai-saju/email-actions.ts");
  const server = read("lib/ai-saju/email-send.ts");
  assert.match(form, /이메일로 결과지 받기/);
  assert.match(form, /무료 풀이 이메일로 받기/);
  assert.match(
    form,
    /\[필수\] 이메일 발송을 위한 개인정보 수집·이용에 동의해요/,
  );
  assert.match(form, /요청하신 결과지 안내 메일 발송/);
  assert.match(form, /요청하신 무료 풀이 메일 발송/);
  assert.match(form, /보내기/);
  assert.match(form, /disabled=\{pending\}/);
  assert.match(form, /aria-expanded=\{open\}/);
  assert.match(screen, /<ReportEmailRequest/);
  assert.match(preview, /<PreviewEmailRequest/);
  assert.match(actions, /deliverSajuReportEmail/);
  assert.match(actions, /deliverSajuPreviewEmail/);
  assert.equal(server.includes("birthLabel"), false);
  assert.equal(server.includes("customerName"), false);
  assert.equal(server.includes("customer_phone"), false);
  assert.equal(actions.includes("export const dynamic"), false);
});

test("이메일 동의 안내는 목적만 다르고 네 줄을 보여 준다", () => {
  const form = read("components/ai-saju/email-request-form.tsx").replaceAll(
    "\r\n",
    "\n",
  );
  assert.match(form, /text-caption text-muted/);
  assert.match(
    form,
    /목적: \{purpose\}\s*\n\s*<br \/>\s*\n\s*\{consentItems\}\s*\n\s*<br \/>\s*\n\s*\{consentRetention\}\s*\n\s*<br \/>\s*\n\s*\{consentChoice\}/,
  );
  assert.equal(
    form.includes("요청하신 결과지 안내 메일 발송") &&
      form.includes("요청하신 무료 풀이 메일 발송"),
    true,
  );
  assert.match(form, /const consentItems = "항목: 이메일 주소"/);
  assert.match(
    form,
    /보유 기간: 발송 뒤 바로 파기\. 남용 방지를 위해 복원할 수 없게 바꾼 값만 24시간 보관/,
  );
  assert.match(
    form,
    /동의하지 않으면 메일은 받을 수 없지만, 화면에서는 그대로 볼 수 있어요\./,
  );
  assert.equal(form.includes("주소 원문은 발송 뒤 저장하지 않아요"), false);
});
