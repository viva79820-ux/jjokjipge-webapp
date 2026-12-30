import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stop, until } from "./notices-browser-tools.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CHAT_BANK_PLAYWRIGHT || "playwright");
const appDir = resolve(process.argv[2]);
const shots = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../screenshots/pass-entry",
);
const next = resolve(appDir, "node_modules/next/dist/bin/next");
assert.ok(
  !existsSync(resolve(appDir, ".env.local")),
  "모형 사본에 .env.local이 있음",
);
mkdirSync(shots, { recursive: true });

const memberId = "10000000-0000-4000-8000-000000000001";
const threadId = "10000000-0000-4000-8000-000000000010";
const passId = "10000000-0000-4000-8000-000000000011";
const recentCharacter = "seonnyeo";
const sharedPassNote =
  "상담권은 모든 상담사와의 대화에 쓸 수 있어요. 주문 후 이 상담사 방으로 안내해요.";
const orders = new Map();
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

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
const sessions = new Map([[`Bearer ${member.access_token}`, member.user]]);
const send = (res, status, value) =>
  res
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify(value));

const thread = {
  id: threadId,
  user_id: memberId,
  character_key: recentCharacter,
  created_at: "2026-12-10T01:00:00.000Z",
  last_used_at: "2026-12-13T01:00:00.000Z",
  guest_key_hash: null,
  gender: "female",
  birth_input: {
    calendar: "solar",
    year: 1990,
    month: 1,
    day: 15,
    hour: null,
    minute: null,
  },
};
const pass = {
  id: passId,
  user_id: memberId,
  order_id: "10000000-0000-4000-8000-000000000012",
  paid_at: "2026-12-01T01:00:00.000Z",
  expires_at: "2027-01-20T01:00:00.000Z",
  questions_total: 10,
  questions_used: 3,
  payment_status: "paid",
};

const fixture = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://127.0.0.1");
  const table = pathname.split("/").at(-1);
  const asObject = req.headers.accept?.includes("object+json") === true;
  if (pathname === "/auth/v1/user") {
    const user = sessions.get(req.headers.authorization);
    return user ? send(res, 200, user) : send(res, 401, { message: "invalid" });
  }
  if (table === "saju_chat_threads" && req.method === "GET") {
    return send(res, 200, asObject ? thread : [thread]);
  }
  if (table === "saju_chat_passes" && req.method === "GET") {
    return send(res, 200, [pass]);
  }
  if (table === "saju_chat_orders" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const row = { id: randomUUID(), ...JSON.parse(body) };
    orders.set(row.id, row);
    return send(res, 201, asObject ? row : [row]);
  }
  if (table === "saju_chat_orders" && req.method === "GET") {
    const id = new URL(req.url, "http://127.0.0.1").searchParams.get("id");
    const match = id?.startsWith("eq.")
      ? orders.get(id.slice(3))
      : [...orders.values()][0];
    if (asObject) return match ? send(res, 200, match) : send(res, 406, {});
    return send(res, 200, match ? [match] : []);
  }
  return send(res, 200, asObject ? null : []);
});

await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${process.env.CHAT_PASS_ENTRY_PORT || 4348}`;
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
  BANK_TRANSFER_BANK_NAME: "가상은행",
  BANK_TRANSFER_ACCOUNT_NUMBER: "0000-0000-0000",
  BANK_TRANSFER_ACCOUNT_HOLDER: "가상예금주",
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

  async function openContext(width, session) {
    const mobile = width === 360;
    const context = await browser.newContext({
      viewport: { width: mobile ? 360 : 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: 1,
    });
    if (mobile) {
      await context.addInitScript(() => {
        const apply = () => {
          if (document.getElementById("pass-entry-text-scale")) return;
          const style = document.createElement("style");
          style.id = "pass-entry-text-scale";
          style.textContent = [
            "[data-chat-pass-entry] .text-caption,[data-chat-pass-ticket] .text-caption,dialog .text-caption{font-size:26px !important;line-height:36px !important}",
            "[data-chat-pass-entry] .text-label,[data-chat-pass-ticket] .text-label,dialog .text-label{font-size:28px !important;line-height:40px !important}",
            "dialog .text-body{font-size:30px !important;line-height:44px !important}",
            "dialog .text-lg{font-size:36px !important;line-height:44px !important}",
          ].join("");
          (document.head || document.documentElement).appendChild(style);
        };
        if (document.head) apply();
        else document.addEventListener("DOMContentLoaded", apply);
      });
    }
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
  }

  async function checkFrame(page, width) {
    const frame = await page.evaluate(() => ({
      width: document.querySelector("[data-app-shell]").getBoundingClientRect()
        .width,
      client: document.documentElement.clientWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      finePointer: matchMedia("(hover: hover) and (pointer: fine)").matches,
    }));
    assert.equal(frame.overflow, false);
    assert.equal(frame.finePointer, width !== 360);
    assert.equal(Math.round(frame.width), width === 360 ? width : frame.client);
  }

  async function openOrder(page, width, label) {
    await page.getByRole("button", { name: "상담권 구매" }).click();
    const dialog = page.getByRole("dialog", { name: "상담권 무통장입금 주문" });
    await dialog.waitFor();
    const select = dialog.getByLabel("대화할 상담사");
    assert.equal(await select.inputValue(), recentCharacter);
    await dialog
      .locator("p")
      .filter({ hasText: sharedPassNote })
      .locator("visible=true")
      .waitFor();
    assert.equal(await dialog.getByText("0000-0000-0000").count(), 0);
    await select.selectOption("mago");
    assert.equal(await select.inputValue(), "mago");
    const input = dialog.getByRole("textbox", { name: "입금자명" });
    await input.fill("가상입금");
    assert.equal(await input.inputValue(), "가상입금");
    const fitted = await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    );
    assert.equal(fitted, true);
    await page.screenshot({
      path: resolve(shots, `${width}-${label}-dialog.png`),
    });
    return dialog;
  }

  for (const width of [360, 1440]) {
    const context = await openContext(width, member);
    const page = await context.newPage();
    await page.goto(`${base}/ai-saju/chat`);
    const banner = page
      .locator("[data-chat-pass-entry]")
      .locator("visible=true");
    await banner.getByText("남은 질문 7개").waitFor();
    await banner.getByRole("button", { name: "상담권 구매" }).waitFor();
    if (width === 360) {
      assert.equal(
        await banner
          .locator(".text-caption")
          .first()
          .evaluate((element) => getComputedStyle(element).fontSize),
        "26px",
      );
    }
    await checkFrame(page, width);
    await page.screenshot({ path: resolve(shots, `${width}-chat-member.png`) });
    const dialog = await openOrder(page, width, "chat");
    if (width !== 360) {
      await Promise.all([
        page.waitForURL(/\/ai-saju\/chat\/orders\/[0-9a-f-]{36}$/),
        dialog.getByRole("button", { name: "무통장입금 주문하기" }).click(),
      ]);
      const order = [...orders.values()].at(-1);
      assert.equal(order.character_key, "mago");
      assert.equal(order.depositor_name, "가상입금");
      assert.equal(order.payment_method, "bank_transfer");
    }
    await page.goto(`${base}/ai-saju/me`);
    const ticket = page
      .locator("section")
      .filter({ hasText: "대화 상담권" })
      .first();
    await ticket.getByText("남은 질문 7개").waitFor();
    await ticket.getByRole("button", { name: "상담권 구매" }).waitFor();
    assert.equal(await ticket.getByText("준비 중").count(), 0);
    await checkFrame(page, width);
    await page.screenshot({ path: resolve(shots, `${width}-me-member.png`) });
    await openOrder(page, width, "me");
    await context.close();
    console.log(`${width}px 회원 내 정보·대화 탭 상담권 창 확인`);
  }

  for (const width of [360, 1440]) {
    const context = await openContext(width, null);
    const page = await context.newPage();
    await page.goto(`${base}/ai-saju/chat`);
    const banner = page
      .locator("[data-chat-pass-entry]")
      .locator("visible=true");
    await banner
      .getByText("로그인하면 상담권으로 이어서 물어볼 수 있어요")
      .waitFor();
    const login = banner.getByRole("link", { name: "로그인" });
    assert.equal(await login.getAttribute("href"), "/login?next=/ai-saju/chat");
    assert.equal(
      await page.getByRole("button", { name: "상담권 구매" }).count(),
      0,
    );
    await checkFrame(page, width);
    await page.screenshot({ path: resolve(shots, `${width}-chat-guest.png`) });
    await page.goto(`${base}/ai-saju/me`);
    const ticket = page
      .locator("section")
      .filter({ hasText: "대화 상담권" })
      .first();
    await ticket
      .getByText("로그인하면 상담권으로 이어서 물어볼 수 있어요")
      .waitFor();
    assert.equal(
      await ticket.getByRole("link", { name: "로그인" }).getAttribute("href"),
      "/login?next=/ai-saju/me",
    );
    assert.equal(
      await ticket.getByRole("button", { name: "상담권 구매" }).count(),
      0,
    );
    await checkFrame(page, width);
    await page.screenshot({ path: resolve(shots, `${width}-me-guest.png`) });
    await context.close();
    console.log(`${width}px 비회원 안내 확인`);
  }
} finally {
  try {
    await browser?.close();
  } finally {
    stop(app);
    fixture.close();
  }
}
