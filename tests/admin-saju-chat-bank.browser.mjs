import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stop, until } from "./notices-browser-tools.mjs";

const { chromium } = createRequire(import.meta.url)(
  process.env.CHAT_BANK_PLAYWRIGHT ?? "playwright",
);
const directory = resolve(process.argv[2]);
assert.ok(!readdirSync(directory).some((name) => /^\.env(?:\.|$)/.test(name)));
const next = resolve(directory, "node_modules/next/dist/bin/next");
const list = "/admin/saju-chat";
const adminId = "11111111-0000-4000-8000-000000000001";
const memberId = "11111111-0000-4000-8000-000000000002";
const user = {
  id: adminId,
  email: "admin@example.invalid",
  aud: "authenticated",
  role: "authenticated",
};
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const expires = Math.floor(Date.now() / 1000) + 3600;
const payload = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ ...user, sub: adminId, exp: expires })}`;
const signature = createHmac("sha256", "fixture")
  .update(payload)
  .digest("base64url");
const session = {
  access_token: `${payload}.${signature}`,
  refresh_token: "fixture",
  expires_at: expires,
  expires_in: 3600,
  token_type: "bearer",
  user,
};

const dueAt = "2025-12-01T04:00:00.000Z";
const state = {};
function reset() {
  const order = (prefix, paymentStatus, paymentMethod = "bank_transfer") => ({
    id: `${prefix}000000-0000-4000-8000-000000000001`,
    user_id: memberId,
    payment_status: paymentStatus,
    payment_method: paymentMethod,
    payment_id: null,
    kcp_tno: null,
    amount: 9900,
    currency: "KRW",
    deposit_due_at: dueAt,
    depositor_name: "가상입금자",
    paid_at: null,
    saju_chat_passes: null,
  });
  const deposit = order("ab", "pending");
  const partial = order("bc", "paid");
  const portone = order("cd", "paid", "portone_test");
  portone.payment_id = `saju-chat-${portone.id}`;
  const kcp = order("de", "paid", "kcp_test");
  kcp.payment_id = `c${kcp.id.replaceAll("-", "")}`;
  kcp.kcp_tno = "T1234567890123";
  state.rows = [deposit, partial, portone, kcp];
  state.refunds = [];
  state.calls = [];
  state.inProgress = true;
  state.deposit = deposit;
  state.partial = partial;
  state.portone = portone;
  state.kcp = kcp;
  issue(partial, 3);
  issue(portone, 2);
  issue(kcp, 1);
}

function issue(order, used = 0) {
  order.payment_status = "paid";
  order.paid_at = dueAt;
  return (order.saju_chat_passes ??= {
    id: randomUUID(),
    order_id: order.id,
    user_id: order.user_id,
    amount: order.amount,
    questions_total: 10,
    questions_used: used,
    payment_status: "paid",
    paid_at: dueAt,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    created_at: dueAt,
  });
}

function mutate(name, args) {
  state.calls.push([name, args]);
  if (name === "void_saju_chat_partial_refund") {
    const refund = state.refunds.find((row) => row.id === args.p_refund_id);
    const order = state.rows.find((row) => row.id === refund.order_id);
    refund.voided_at = dueAt;
    order.saju_chat_passes.payment_status = "paid";
    return [refund];
  }
  assert.equal(args.p_admin_id, adminId);
  if (name === "confirm_saju_chat_order_deposit") {
    return [issue(state.rows.find((row) => row.id === args.p_order_id))];
  }
  let refund = state.refunds.find((row) => row.id === args.p_refund_id);
  const order = state.rows.find(
    (row) => row.id === (refund?.order_id ?? args.p_order_id),
  );
  const kind = name.includes("_full_") ? "full" : "partial";
  assert.equal(order.payment_method, "bank_transfer");
  if (name.startsWith("prepare_")) {
    if (refund?.voided_at) return [refund];
    if (!refund) {
      refund = {
        id: args.p_refund_id,
        order_id: order.id,
        refund_kind: kind,
        received_at: args.p_received_at,
        eligibility_basis: args.p_eligibility_basis,
        expected_amount: null,
        applied_at: null,
        voided_at: null,
      };
      state.refunds.push(refund);
      order.saju_chat_passes.payment_status = "refund_pending";
    }
    const pending = order === state.partial && state.inProgress;
    refund.expected_amount = pending ? null : kind === "full" ? 9900 : 6930;
    return [refund];
  }
  assert.equal(args.p_refunded_amount, refund.expected_amount);
  refund.applied_at = dueAt;
  refund.bank_refund_reference = args.p_bank_refund_reference;
  order.saju_chat_passes.payment_status =
    kind === "full" ? "refunded" : "partially_refunded";
  if (kind === "full") order.payment_status = "refunded";
  return [refund];
}

reset();
const fixture = createServer(async (req, res) => {
  try {
    const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
    const table = pathname.split("/").at(-1);
    const json = (data) =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(data));
    if (pathname === "/auth/v1/user") return json(user);
    if (pathname.startsWith("/rest/v1/rpc/")) {
      assert.equal(req.headers.authorization, "Bearer fixture-secret");
      let body = "";
      for await (const chunk of req) body += chunk;
      return json(mutate(table, JSON.parse(body)));
    }
    if (table === "saju_chat_pass_uses" || table === "saju_chat_threads") {
      const matches =
        table === "saju_chat_pass_uses" &&
        state.inProgress &&
        searchParams.get("pass_id") ===
          `eq.${state.partial.saju_chat_passes.id}`
          ? 1
          : 0;
      return res.writeHead(200, { "content-range": `*/${matches}` }).end();
    }
    const tables = {
      profiles: [
        { id: adminId, role: "admin" },
        { id: memberId, role: "user", name: "가상회원" },
      ],
      saju_chat_orders: state.rows,
      saju_chat_passes: state.rows.flatMap((row) => row.saju_chat_passes ?? []),
      saju_chat_partial_refunds: state.refunds.map((row) => ({
        ...row,
        saju_chat_orders: { payment_method: "bank_transfer" },
      })),
    };
    const rows = (tables[table] ?? []).filter((row) =>
      [...searchParams].every(([key, value]) => {
        if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
        if (value.startsWith("in."))
          return value.slice(4, -1).split(",").includes(row[key]);
        if (value === "is.null") return row[key] === null;
        return true;
      }),
    );
    if (req.headers.prefer?.includes("count=exact")) {
      res.setHeader(
        "content-range",
        rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
      );
    }
    return json(rows);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});

await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${process.env.CHAT_BANK_TEST_PORT ?? 4377}`;
const options = {
  cwd: directory,
  stdio: "inherit",
  windowsHide: true,
  env: {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) =>
        /^(systemroot|windir|path|pathext|temp|tmp|userprofile|localappdata|appdata|comspec|number_of_processors|homedrive|homepath|os)$/i.test(
          name,
        ),
      ),
    ),
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
    SUPABASE_SECRET_KEY: "fixture-secret",
    AI_PROVIDER: "mock",
    AI_SAJU_ENABLED: "1",
    AI_SAJU_CHAT_ENABLED: "1",
  },
};
let app;
let browser;
try {
  const buildExit = await new Promise((done, reject) => {
    const build = spawn(process.execPath, [next, "build"], options);
    build.once("error", reject);
    build.once("exit", done);
  });
  assert.equal(buildExit, 0, "모형 빌드");

  app = spawn(
    process.execPath,
    [next, "start", "--hostname", "127.0.0.1", "--port", new URL(base).port],
    {
      ...options,
      detached: process.platform !== "win32",
    },
  );
  await until(
    () =>
      fetch(base + "/admin/login")
        .then((res) => res.ok)
        .catch(() => false),
    "관리자 모형 서버",
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const width of [360, 1280]) {
    for (const scale of [100, 200]) {
      reset();
      const context = await browser.newContext({
        viewport: { width, height: 800 },
        isMobile: width === 360,
        hasTouch: width === 360,
      });
      await context.addCookies([
        {
          name: "sb-127-auth-token",
          value: `base64-${encode(session)}`,
          url: base,
        },
      ]);
      const page = await context.newPage();
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === base
          ? route.continue()
          : route.abort(),
      );
      const open = async (path) => {
        await page.goto(base + path);
        await page.addStyleTag({
          content: `html { font-size: ${scale}% !important; }`,
        });
      };
      const checkLayout = async () => {
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth,
          ),
          false,
          `${width}/${scale} 화면 가로 넘침`,
        );
      };
      const button = (name) => page.getByRole("button", { name, exact: true });
      const showReview = async (name, texts, confirm) => {
        const before = state.calls.length;
        await button(name).click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        for (const value of texts)
          await dialog.getByText(value, { exact: true }).first().waitFor();
        assert.equal(state.calls.length, before, "확인 버튼 전에 DB 변경 없음");
        assert.equal(
          await dialog.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return (
              element.scrollWidth <= element.clientWidth &&
              element.scrollHeight <= element.clientHeight &&
              rect.top >= 0 &&
              rect.bottom <= window.innerHeight
            );
          }),
          true,
          `${width}/${scale} ${name} 대화상자 크기`,
        );
        await dialog
          .getByRole("button", { name: confirm, exact: true })
          .click();
      };
      await open(list);
      const visibleBadge = (text) =>
        page
          .locator("span.inline-flex")
          .filter({ hasText: text })
          .locator("visible=true");
      const visibleStatus = (text) =>
        page
          .getByRole("status")
          .filter({ hasText: text })
          .locator("visible=true");
      await page
        .getByText("가상회원", { exact: true })
        .locator("visible=true")
        .first()
        .waitFor();
      await visibleBadge("입금 기한 지남").waitFor();
      await checkLayout();
      await open(`${list}?order=${state.kcp.id}`);
      await page
        .getByText(state.kcp.kcp_tno, { exact: true })
        .locator("visible=true")
        .waitFor();
      await page
        .getByRole("heading", { name: "부분 환불", exact: true })
        .locator("visible=true")
        .waitFor();
      await button("전액 환불").waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "입금 확인", exact: true })
          .count(),
        0,
      );
      await checkLayout();
      await open(list);
      await showReview(
        "입금 확인",
        ["ab000000", "가상입금자", "9,900원", "2025. 12. 01. 13:00"],
        "입금 확인하고 발급",
      );
      await visibleBadge("발급 완료").waitFor();
      await page
        .getByText(state.deposit.saju_chat_passes.id.slice(0, 8), {
          exact: true,
        })
        .locator("visible=true")
        .first()
        .waitFor();

      for (const [row, label, kind, amount] of [
        [state.deposit, "전액 환불", "full", 9900],
        [state.partial, "부분 환불", "partial", 6930],
      ]) {
        await open(`${list}?order=${row.id}`);
        await page.getByLabel("환불 종류").selectOption(kind);
        await page.getByLabel("접수 시각 (한국 시간)").fill("2025-12-01T13:01");
        await page.getByLabel("환불 근거").fill("가상 접수 기록");
        await checkLayout();
        await showReview(
          "환불 접수",
          [label, "가상 접수 기록"],
          "이 내용으로 접수",
        );
        if (kind === "partial") {
          await visibleStatus("잠시 후 다시 확인해 주세요").waitFor();
          assert.equal(await page.getByLabel("송금 증빙").count(), 0);
          const firstId = state.refunds.at(-1).id;
          await showReview(
            "환불 준비 취소",
            [label, "미확정"],
            "준비 취소하기",
          );
          await page.getByLabel("환불 종류").selectOption(kind);
          await page
            .getByLabel("접수 시각 (한국 시간)")
            .fill("2025-12-01T13:01");
          await page.getByLabel("환불 근거").fill("가상 접수 기록");
          await showReview("환불 접수", [label], "이 내용으로 접수");
          await visibleStatus("잠시 후 다시 확인해 주세요").waitFor();
          const newId = state.refunds.at(-1).id;
          assert.notEqual(newId, firstId);
          state.inProgress = false;
          await showReview(
            "금액 다시 확인",
            [label, row.id.slice(0, 8)],
            "금액 확인",
          );
          await page.getByLabel("송금 증빙").waitFor();
          assert.equal(state.calls.at(-1)[1].p_refund_id, newId);
        }
        const evidence = `가상송금-${kind}-${"X".repeat(96)}`;
        await page.getByLabel("송금 증빙").fill(evidence);
        await page.getByLabel("실제 송금액 (원)").fill(String(amount));
        await checkLayout();
        await showReview(
          "송금 내역 확인",
          [evidence, row.id.slice(0, 8)],
          "송금 기록하기",
        );
        await visibleStatus(`${label} 송금을 기록했습니다.`).waitFor();
        await checkLayout();
      }
      await open(`${list}?order=${state.portone.id}`);
      await showReview(
        "전액 환불 반영",
        [state.portone.payment_id, "9,900원", "결제 완료"],
        "돌아가기",
      );
      await page.getByLabel("접수 시각 (한국 시간)").fill("2025-12-01T13:01");
      await page.getByLabel("환불 근거").fill("가상 포트원 접수");
      await showReview(
        "부분 환불 준비",
        [state.portone.payment_id, "가상 포트원 접수"],
        "돌아가기",
      );
      state.portone.saju_chat_passes.payment_status = "refund_pending";
      state.refunds.push({
        id: randomUUID(),
        order_id: state.portone.id,
        received_at: dueAt,
        eligibility_basis: "가상 포트원 접수",
        expected_amount: 7920,
        questions_to_revoke: 8,
        refund_kind: "partial",
        voided_at: null,
        applied_at: null,
      });
      await open(`${list}?order=${state.portone.id}`);
      await showReview(
        "부분 환불 반영",
        [state.portone.payment_id, "7,920원", "결제 완료", "환불 처리 중"],
        "돌아가기",
      );
      await button("부분 환불 반영").click();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal(
        await button("부분 환불 반영").evaluate(
          (element) => document.activeElement === element,
        ),
        true,
      );
      await checkLayout();
      await context.close();
      console.log(
        `Chrome ${width}px · 글자 ${scale}% · 입금 발급, 전액·부분 송금 환불, 포트원 대조 확인`,
      );
    }
  }
} finally {
  try {
    await browser?.close();
  } finally {
    stop(app);
    fixture.closeAllConnections();
    await new Promise((done) => fixture.close(done));
  }
}
