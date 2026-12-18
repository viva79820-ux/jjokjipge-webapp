import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stop, until } from "./notices-browser-tools.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CHAT_BANK_PLAYWRIGHT || "playwright");
const appDir = resolve(process.argv[2]);
const next = resolve(appDir, "node_modules/next/dist/bin/next");
assert.ok(
  !existsSync(resolve(appDir, ".env.local")),
  "모형 사본에 .env.local이 있음",
);

const memberId = "10000000-0000-4000-8000-000000000001";
const otherId = "10000000-0000-4000-8000-000000000002";
const bankName = "가상은행";
const accountNumber = "0000-0000-0000";
const holder = "가상예금주";
const listValidity =
  "결제 확인 후 발급되며, 발급일부터 14일 동안 질문 10개를 쓸 수 있어요.";
const validity =
  "입금 확인 후 발급되며, 발급일부터 14일 동안 질문 10개를 쓸 수 있어요.";
const refund =
  "14일 안에 사용한 질문이 없으면 전액, 일부 사용했다면 청약철회 기간 안에 답변을 받지 않은 질문 수에 비례해 환불해 드려요.";
const orders = new Map();
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const character = "todak";
const thread = {
  id: randomUUID(),
  user_id: memberId,
  character_key: character,
  gender: "female",
  chart: {},
  free_question_used: true,
};

function mockSession(id) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id,
    aud: "authenticated",
    role: "authenticated",
    email: "member@example.invalid",
  };
  const claims = encode({ ...user, sub: id, exp: expires });
  const header = encode({ alg: "HS256", typ: "JWT" });
  const signature = createHmac("sha256", "mock-only")
    .update(`${header}.${claims}`)
    .digest("base64url");
  return {
    access_token: `${header}.${claims}.${signature}`,
    refresh_token: "mock-only",
    expires_at: expires,
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
}

const member = mockSession(memberId);
const other = mockSession(otherId);
const sessions = new Map(
  [member, other].map((session) => [
    `Bearer ${session.access_token}`,
    session.user,
  ]),
);
const send = (res, status, value) =>
  res
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify(value));

const fixture = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
  const table = pathname.split("/").at(-1);
  if (pathname === "/auth/v1/user") {
    const user = sessions.get(req.headers.authorization);
    return user ? send(res, 200, user) : send(res, 401, { message: "invalid" });
  }
  if (table === "saju_chat_threads") {
    const own = searchParams.get("user_id") === `eq.${memberId}`;
    return send(res, 200, own ? [thread] : []);
  }
  if (req.headers.prefer?.includes("count=exact")) {
    res.setHeader("content-range", "*/0");
  }
  if (table !== "saju_chat_orders") return send(res, 200, []);

  if (req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const row = { id: randomUUID(), ...JSON.parse(body) };
    if (
      [...orders.values()].some(
        (saved) => saved.request_key === row.request_key,
      )
    ) {
      return send(res, 200, []);
    }
    orders.set(row.id, row);
    return send(res, 201, [row]);
  }
  const filters = [...searchParams].filter(([key]) => key !== "select");
  const matches = [...orders.values()].filter((row) =>
    filters.every(([key, value]) => value === `eq.${row[key]}`),
  );
  return send(res, 200, matches);
});

await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${process.env.CHAT_BANK_TEST_PORT || 4337}`;
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(systemroot|windir|path|pathext|temp|tmp|userprofile|localappdata|appdata|comspec|number_of_processors|homedrive|homepath|os)$/i.test(
        key,
      ),
    ),
  ),
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
  AI_SAJU_ENABLED: "1",
  AI_SAJU_CHAT_ENABLED: "1",
  AI_PROVIDER: "mock",
  BANK_TRANSFER_BANK_NAME: bankName,
  BANK_TRANSFER_ACCOUNT_NUMBER: accountNumber,
  BANK_TRANSFER_ACCOUNT_HOLDER: holder,
};
const options = { cwd: appDir, env, stdio: "inherit", windowsHide: true };
let app;
let browser;

try {
  const status = await new Promise((resolve, reject) => {
    const build = spawn(process.execPath, [next, "build"], options);
    build.once("error", reject);
    build.once("close", resolve);
  });
  assert.equal(status, 0, "모형 빌드 실패");
  app = spawn(
    process.execPath,
    [next, "start", "--hostname", "127.0.0.1", "--port", new URL(base).port],
    { ...options, detached: process.platform !== "win32" },
  );
  await until(async () => {
    try {
      return (await fetch(`${base}/login`)).ok;
    } catch {
      return false;
    }
  }, "모형 서버");

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const contextFor = async (viewport, session) => {
    const mobile = viewport === 360;
    const context = await browser.newContext({
      viewport: { width: mobile ? 360 : 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    if (session) {
      await context.addCookies([
        {
          name: "sb-127-auth-token",
          value: "base64-" + encode(session),
          url: base,
        },
      ]);
    }
    return context;
  };

  async function checkFrame(page, width) {
    const frame = await page.evaluate(() => ({
      width: Math.round(
        document.querySelector("[data-app-shell]").getBoundingClientRect()
          .width,
      ),
      client: document.documentElement.clientWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      finePointer: matchMedia("(hover: hover) and (pointer: fine)").matches,
    }));
    const desktop = width !== 360;
    assert.equal(frame.overflow, false);
    assert.equal(frame.finePointer, desktop);
    assert.equal(frame.width, desktop ? frame.client : width);
  }

  async function checkCopy(locator, width) {
    await locator.waitFor();
    if (width !== 360) return;
    await locator.scrollIntoViewIfNeeded();
    const { wrapped, fits } = await locator.evaluate((element) => ({
      wrapped:
        element.clientHeight > parseFloat(getComputedStyle(element).lineHeight),
      fits:
        element.scrollWidth <= element.clientWidth &&
        element.scrollHeight <= element.clientHeight,
    }));
    assert.deepEqual({ wrapped, fits }, { wrapped: true, fits: true });
  }

  let recentOrderPath;
  for (const width of [360, 1440]) {
    const context = await contextFor(width, member);
    const page = await context.newPage();
    const screenshots = (state) =>
      page.screenshot({ path: resolve(appDir, `${width}-${state}.png`) });
    if (width === 360) {
      await page.goto(`${base}/ai-saju/chat`);
      await checkCopy(
        page.getByText(
          `이어지는 답은 상담권이 필요해요. 9,900원. ${listValidity}`,
          {
            exact: true,
          },
        ),
        width,
      );
      await checkFrame(page, width);
      await screenshots("list");
    }
    await page.goto(`${base}/ai-saju/chat/${character}`);
    await checkCopy(
      page.getByText(`${listValidity} ${refund}`, { exact: true }),
      width,
    );
    await checkFrame(page, width);
    if (width === 360) await screenshots("no-pass");
    await page.getByRole("button", { name: "상담권 9,900원" }).last().click();
    const dialog = page.getByRole("dialog", { name: "상담권 무통장입금 주문" });
    await dialog.getByText("9,900원", { exact: true }).waitFor();
    await dialog.getByText("주문 후 24시간").waitFor();
    await checkCopy(dialog.getByText(validity, { exact: true }), width);
    await checkCopy(dialog.getByText(refund, { exact: true }), width);
    assert.equal(await dialog.getByText(accountNumber).count(), 0);
    const widthInside = await dialog.evaluate(
      (element) => element.getBoundingClientRect().width,
    );
    assert.ok(widthInside < width);
    await checkFrame(page, width);
    const input = dialog.getByRole("textbox", { name: "입금자명" });
    assert.equal(
      await input.evaluate((element) => document.activeElement === element),
      true,
    );
    await input.fill("   ");
    const submit = dialog.getByRole("button", { name: "무통장입금 주문하기" });
    await submit.click();
    await dialog
      .getByRole("alert")
      .getByText("입금자명을 보이는 글자로 1~20자 적어 주세요.")
      .waitFor();
    await input.fill(" 가상 입금자 ");
    await dialog.getByRole("alert").waitFor({ state: "hidden" });
    await screenshots("form");
    await Promise.all([
      page.waitForURL(/\/ai-saju\/chat\/orders\/[0-9a-f-]{36}$/),
      submit.click(),
    ]);
    await dialog.waitFor({ state: "hidden" });
    recentOrderPath = new URL(page.url()).pathname;
    const order = orders.get(recentOrderPath.split("/").at(-1));
    assert.ok(order);
    assert.equal(order.payment_id, null);
    assert.equal(order.payment_method, "bank_transfer");
    assert.equal(order.depositor_name, "가상 입금자");
    assert.equal(order.character_key, character);
    await page.getByRole("heading", { name: "입금 대기" }).waitFor();
    await page.getByText(`${bankName} ${accountNumber}`).waitFor();
    await page.getByText(holder, { exact: false }).waitFor();
    await page
      .getByText("9,900원", { exact: true })
      .filter({ visible: true })
      .waitFor();
    await page.getByText("가상 입금자", { exact: true }).waitFor();
    const time = page.locator("time");
    assert.equal(await time.getAttribute("datetime"), order.deposit_due_at);
    assert.equal(
      await time.textContent(),
      new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        dateStyle: "long",
        timeStyle: "short",
      }).format(new Date(order.deposit_due_at)),
    );
    assert.match(
      (await page.request.get(page.url())).headers()["cache-control"],
      /no-store|private/,
    );
    await checkFrame(page, width);
    await screenshots("pending");

    order.deposit_due_at = new Date(Date.now() - 1_000).toISOString();
    await page.reload();
    await page
      .getByText(
        "입금 기한이 지났어요. 이미 입금하셨다면 확인 후 발급해 드려요",
      )
      .waitFor();
    assert.equal(
      await page.getByText(accountNumber, { exact: false }).count(),
      0,
    );
    await checkFrame(page, width);
    await screenshots("expired");

    const cancelled = {
      ...order,
      id: randomUUID(),
      payment_status: "cancelled",
    };
    orders.set(cancelled.id, cancelled);
    await page.goto(`${base}/ai-saju/chat/orders/${cancelled.id}`);
    await page.getByText("이 상담권 주문은 취소됐어요.").waitFor();
    await checkFrame(page, width);
    await screenshots("cancelled");

    order.payment_status = "paid";
    await page.goto(base + recentOrderPath);
    await page.getByRole("heading", { name: "상담권 발급 완료" }).waitFor();
    const returnLink = page.getByRole("link", { name: "대화방으로 가기" });
    assert.equal(
      await returnLink.getAttribute("href"),
      `/ai-saju/chat/${character}`,
    );
    await checkFrame(page, width);
    await screenshots("paid");
    await returnLink.click();
    await page.waitForURL(`${base}/ai-saju/chat/${character}`);
    await context.close();
    console.log(`${width}px 주문, 입금 대기, 기한 경과, 취소, 발급 완료 확인`);
  }

  for (const session of [other, null]) {
    const context = await contextFor(360, session);
    const page = await context.newPage();
    await page.goto(base + recentOrderPath);
    await page
      .getByRole("heading", { name: "주문을 찾을 수 없어요." })
      .waitFor();
    assert.equal(await page.getByText("상담권 발급 완료").count(), 0);
    await context.close();
  }
  console.log("다른 회원과 비회원의 주문 조회 차단 확인");
} finally {
  try {
    await browser?.close();
  } finally {
    stop(app);
    fixture.close();
  }
}
