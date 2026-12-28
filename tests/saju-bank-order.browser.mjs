// 실행: node tests/saju-bank-order.browser.mjs
// 별도 설치한 Playwright는 PLAYWRIGHT_MODULE에 패키지 경로를 지정한다.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac, generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const tmp = resolve(root, "tmp");
const host = "127.0.0.1";
const baselineRef = process.env.SAJU_BANK_ORDER_BASELINE;
const mockPayUrl = "https://payment.example.invalid/mock?preserved=%3D";
const accessSecret = "fixture-access-only-for-mock-orders";
const registrations = [];
const product = {
  id: "20000000-0000-4000-8000-000000000001",
  slug: "love-marriage",
  name: "모형 연애 사주",
  character_key: "seonnyeo",
  summary: "결과지 주문 검증용 상품",
  list_price: 50000,
  price: 39800,
  toc: ["연애 풀이"],
  is_visible: true,
  sort_order: 0,
};
const mockAccount = {
  bank: "모형은행",
  number: "0000-0000-0000",
  holder: "모형예금주",
};
const previousCardOrderId = "40000000-0000-4000-8000-000000000099";
const orders = [];
const lookupMember = { id: randomUUID(), aud: "authenticated" };
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const lookupSession = {
  access_token: [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: lookupMember.id, exp: expiresAt }),
    Buffer.from("fixture-signature").toString("base64url"),
  ].join("."),
  refresh_token: "fixture-refresh",
  expires_at: expiresAt,
  user: lookupMember,
};
let lookupOrder;
let usePreviousCardOrder = false;
let cardRequests = 0;

function json(res, status, body) {
  if (Array.isArray(body)) {
    const range = body.length ? `0-${body.length - 1}` : "*";
    res.setHeader("Content-Range", `${range}/${body.length}`);
  }
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const database = createServer(async (req, res) => {
  const url = new URL(req.url, "http://fixture.invalid");
  if (url.pathname === "/kcp-registration" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    registrations.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    return json(res, 200, {});
  }
  if (url.pathname === "/rest/v1/saju_products") {
    return json(res, 200, [product]);
  }
  if (url.pathname === "/rest/v1/saju_orders" && req.method === "GET") {
    const owner = url.searchParams.get("user_id");
    if (owner === `eq.${lookupMember.id}` || owner === "is.null") {
      return json(res, 200, lookupOrder ? [lookupOrder] : []);
    }
    const requestKey = url.searchParams.get("request_key")?.slice(3);
    const id = url.searchParams.get("id")?.slice(3);
    if (usePreviousCardOrder && requestKey) {
      return json(res, 200, [
        {
          id: previousCardOrderId,
          order_no: "A-20261209-0099",
          request_key: requestKey,
          product_name: product.name,
          amount: product.price,
          payment_method: "portone_test",
          payment_status: "pending",
          user_id: null,
        },
      ]);
    }
    return json(
      res,
      200,
      orders.filter(
        (order) =>
          (!requestKey || order.request_key === requestKey) &&
          (!id || order.id === id),
      ),
    );
  }
  if (url.pathname === "/rest/v1/saju_orders" && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const order = {
      id: randomUUID(),
      order_no: `A-20261209-${String(orders.length + 1).padStart(4, "0")}`,
      payment_status: "pending",
      ...payload,
    };
    orders.push(order);
    return json(res, 201, order);
  }
  if (
    url.pathname === "/auth/v1/user" &&
    req.headers.authorization === `Bearer ${lookupSession.access_token}`
  ) {
    return json(res, 200, lookupMember);
  }
  if (url.pathname.startsWith("/auth/")) return json(res, 401, {});
  return json(res, 200, []);
});

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill();
  await stopped;
}

function copySource(target, ref) {
  const git = (...args) => execFileSync("git", args, { cwd: root });
  const changed = ref
    ? new Set(
        git("diff", "--no-renames", "--name-only", "-z", ref, "--")
          .toString("utf8")
          .split("\0"),
      )
    : new Set();
  const files = (
    ref ? git("ls-tree", "-r", "--name-only", "-z", ref) : git("ls-files", "-z")
  )
    .toString("utf8")
    .split("\0")
    .filter((file) => file && !/^\.env(?:\.|$)/i.test(basename(file)));
  for (const file of files) {
    const output = join(target, file);
    mkdirSync(dirname(output), { recursive: true });
    if (changed.has(file)) {
      writeFileSync(output, git("show", `${ref}:${file}`));
    } else {
      copyFileSync(join(root, file), output);
    }
  }
  symlinkSync(
    join(root, "node_modules"),
    join(target, "node_modules"),
    "junction",
  );
}

async function checkWording(page, wording) {
  const text = page.getByText(wording, { exact: true });
  await text.scrollIntoViewIfNeeded();
  assert.ok(await text.isVisible(), wording);
  const { fits, lines, pageFits } = await text.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()];
    return {
      fits: rects.every(
        (rect) =>
          rect.left >= Math.max(0, bounds.left) - 1 &&
          rect.right <= Math.min(window.innerWidth, bounds.right) + 1,
      ),
      lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
      pageFits: document.documentElement.scrollWidth === window.innerWidth,
    };
  });
  assert.ok(fits && pageFits && lines > 0, wording);
  console.log(`360px (${lines}줄) ${wording}`);
}

async function press(locator) {
  await locator.waitFor();
  await locator.evaluate((element) => element.click());
}

async function fillOrder(page, startUrl, checkReportWording = false) {
  assert.equal((await page.goto(startUrl)).status(), 200);
  await page.getByLabel("년", { exact: true }).selectOption("1992");
  await page.getByLabel("월", { exact: true }).selectOption("8");
  await page.getByLabel("일", { exact: true }).selectOption("15");
  await page.getByRole("checkbox", { name: "태어난 시간을 몰라요" }).check();
  await page.getByText("여성", { exact: true }).click();
  await page.getByRole("checkbox", { name: /개인정보 수집·이용 동의/ }).check();
  await press(page.getByRole("button", { name: "무료 풀이 보기" }));
  await page.getByRole("heading", { name: "무료 미리보기" }).waitFor();
  if (checkReportWording) {
    await checkWording(page, "결제 확인일부터 1년 동안 다시 볼 수 있어요.");
  }
  await press(page.getByRole("button", { name: "결과지 주문하기" }));
  await page
    .getByRole("heading", { name: "결과지 주문", exact: true })
    .waitFor();
  await page.getByText(/주문한 뒤 24시간 안에 입금/).waitFor();
  if (checkReportWording) {
    await checkWording(
      page,
      "결과지를 열람할 수 있게 되기 전까지 취소를 요청하면 전액 환불해 드려요. 결과지를 열람할 수 있게 되면 청약철회가 제한될 수 있어요.",
    );
    await checkWording(
      page,
      "입금 확인일부터 1년 동안 다시 볼 수 있어요. 입금자명은 입금 확인일부터 1년 뒤 파기해요. 결제 기록은 법에 따라 5년",
    );
    await checkWording(
      page,
      "결과지를 만들지 못하면 다시 만들어 드리거나 환불해 드려요.",
    );
  }
  await page.getByLabel("이름", { exact: true }).fill("모형 주문자");
  assert.equal(
    await page.getByLabel("입금자명", { exact: true }).inputValue(),
    "모형 주문자",
  );
  await page.getByLabel("휴대폰 번호", { exact: true }).fill("01000000000");
  await page.getByRole("checkbox", { name: "모두 동의해요" }).check();
}

async function checkoutSnapshot(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  return page
    .locator("form")
    .filter({ has: page.locator("#saju-pay-name") })
    .evaluate((form) => {
      const box = (element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y + window.scrollY, width, height];
      };
      return {
        text: form.innerText,
        controls: [
          ...form.querySelectorAll("section,input:not([type=hidden]),a,button"),
        ]
          .filter((element) => element.checkVisibility())
          .map((element) => [element.tagName, box(element)]),
        fine: matchMedia("(hover: hover) and (pointer: fine)").matches,
        pageWidth: document.documentElement.scrollWidth,
      };
    });
}

function viewOptions(width) {
  return {
    viewport: { width, height: 850 },
    isMobile: width <= 375,
    hasTouch: width <= 375,
    timezoneId: "America/Los_Angeles",
  };
}

async function checkBankScreen(browser, base, startUrl, width) {
  const context = await browser.newContext(viewOptions(width));
  try {
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    await fillOrder(page, startUrl);
    assert.equal(
      await page.getByRole("radio", { name: "카드 결제" }).count(),
      0,
    );
    const screen = await checkoutSnapshot(page);
    assert.equal(screen.fine, width === 1440);
    return screen;
  } finally {
    await context.close();
  }
}

async function checkKcp(browser, base, startUrl, width) {
  const context = await browser.newContext(viewOptions(width));
  try {
    let capturePayment;
    const payment = new Promise((resolve) => {
      capturePayment = resolve;
    });
    await context.route("**/*", (route) => {
      const request = route.request();
      if (new URL(request.url()).origin === base) return route.continue();
      if (request.url() === mockPayUrl) {
        capturePayment({
          method: request.method(),
          fields: Object.fromEntries(new URLSearchParams(request.postData())),
        });
        return route.fulfill({
          contentType: "text/plain",
          body: "모형 결제창",
        });
      }
      return route.abort();
    });
    const page = await context.newPage();
    await fillOrder(page, startUrl);
    await page.getByRole("radio", { name: "카드 결제" }).waitFor();
    assert.equal(
      await page.getByRole("radio", { name: "무통장입금" }).isChecked(),
      true,
    );
    await page.getByRole("radio", { name: "카드 결제" }).check();
    assert.equal(await page.getByLabel("입금자명", { exact: true }).count(), 0);
    await page
      .getByText("테스트 결제 · 실제 청구 없음", { exact: true })
      .waitFor();
    await page.getByRole("button", { name: "카드 결제하기" }).click();
    await page.waitForURL(mockPayUrl);
    const order = orders.at(-1);
    assert.equal(order.payment_method, "kcp_test");
    assert.equal(order.depositor_name, null);
    assert.equal(order.payment_id, `r${order.id.replaceAll("-", "")}`);
    const registration = registrations.at(-1);
    assert.deepEqual(registration, {
      site_cd: "T0000",
      ordr_idxx: order.payment_id,
      good_mny: String(order.amount),
      good_name: order.product_name,
      pay_method: "CARD",
      reg_type: width === 375 ? "mobile" : "web",
      ret_URL: "https://angelsaju.com/api/kcp/return",
      fail_url: `https://angelsaju.com/ai-saju/pay/return?order=${order.id}&result=failed&code=approve_failed`,
    });
    assert.deepEqual(await payment, {
      method: "POST",
      fields: {
        site_cd: registration.site_cd,
        ordr_idxx: registration.ordr_idxx,
        good_mny: registration.good_mny,
        good_name: registration.good_name,
        currency: "410",
        pay_method: registration.pay_method,
        approval_key: "fixture-approval",
        Ret_URL: registration.ret_URL,
        PayUrl: mockPayUrl,
        shop_name: "쪽집게천사",
        shop_user_id: order.payment_id,
      },
    });

    const returnUrl = `${base}/ai-saju/pay/return?order=${order.id}`;
    if (width === 375) {
      await page.goto(`${returnUrl}&result=paid`);
      await page.getByText("결제 완료를 확인하지 못했어요.").waitFor();
      for (const [code, wording] of [
        ["cancelled", /결제를 취소했어요/],
        ["approve_failed", /승인하지 못했어요/],
        ["amount_mismatch", /금액이 주문과 달라요/],
        ["save_failed", /저장하지 못했어요/],
        ["invalid", /정보를 확인하지 못했어요/],
      ]) {
        await page.goto(`${returnUrl}&result=failed&code=${code}`);
        await page
          .getByRole("alert")
          .getByText("결제가 완료되지 않았어요.")
          .waitFor();
        await page.getByText(wording).waitFor();
      }
    }

    // 다른 작업의 복귀 라우트 대신 모형 DB의 승인 상태와 서명된 열람 쿠키를 준비한다.
    const live = width === 1440;
    order.payment_method = live ? "kcp_live" : "kcp_test";
    order.payment_status = "paid";
    order.paid_at = new Date().toISOString();
    order.expires_at = "2099-01-01T00:00:00.000Z";
    const payload = encode({ ids: [order.id], exp: Date.now() + 60_000 });
    const signature = createHmac("sha256", accessSecret)
      .update(payload)
      .digest("base64url");
    await context.addCookies([
      { name: "saju_access", value: `${payload}.${signature}`, url: base },
    ]);
    await page.goto(`${returnUrl}&result=paid`);
    const report = page.getByRole("link", { name: "결과지 보기", exact: true });
    await report.waitFor();
    assert.equal(
      await report.getAttribute("href"),
      `/ai-saju/report/${order.id}`,
    );
    await page
      .getByText(live ? "결제 완료" : "테스트 결제 · 실제 청구 없음", {
        exact: true,
      })
      .waitFor();
    if (live)
      assert.equal(
        await page.getByText("실제 청구 없음", { exact: false }).count(),
        0,
      );
    console.log(
      `${width}px 카드 결제창 모형 POST와 ${order.payment_method} 복귀 확인`,
    );
  } finally {
    await context.close();
  }
}

async function checkLookup(browser, base, member) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 850 },
    isMobile: true,
    hasTouch: true,
    timezoneId: "America/Los_Angeles",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === base
      ? route.continue()
      : route.abort(),
  );
  if (member) {
    await context.addCookies([
      {
        name: "sb-127-auth-token",
        value: "base64-" + encode(lookupSession),
        url: base,
      },
    ]);
  }
  const page = await context.newPage();
  const url = `${base}/ai-saju/me`;
  const states = [
    ["pending", "2099-01-01T15:30:00.000Z", "입금 대기"],
    [
      "pending",
      "2020-01-01T15:30:00.000Z",
      "입금 기한이 지났어요. 이미 입금하셨다면 확인 후 결과지를 만들어 드려요",
    ],
    ["cancelled", "2020-01-01T15:30:00.000Z", "취소된 주문이에요"],
  ];
  for (const [status, dueAt, label] of states) {
    lookupOrder = {
      id: randomUUID(),
      order_no: "A-20261209-0001",
      product_name: product.name,
      payment_method: "bank_transfer",
      payment_status: status,
      deposit_due_at: dueAt,
      amount: product.price,
      depositor_name: "모형 입금자",
    };
    let response = await page.goto(url);
    assert.equal(response.status(), 200);
    if (!member) {
      await page.getByLabel("이름", { exact: true }).fill("모형 주문자");
      await page.getByLabel("휴대폰 번호").pressSequentially("01000000000");
      const submitted = page.waitForResponse(
        (res) => res.url() === url && res.request().method() === "POST",
      );
      await page.getByRole("button", { name: "결과지 찾기" }).click();
      response = await submitted;
    }
    const order = page.locator("article").filter({ hasText: product.name });
    await order.getByText(label, { exact: true }).waitFor();
    const serialized = await response.text();
    const canPay = label === "입금 대기";
    assert.equal(serialized.includes(mockAccount.number), canPay, label);
    if (canPay) {
      for (const detail of [
        mockAccount.number,
        "39,800원",
        lookupOrder.depositor_name,
        "2099년 1월 2일 00:30 (한국 시간)",
      ]) {
        await order.getByText(detail).waitFor();
      }
    } else {
      assert.equal(await order.getByText("입금 안내").count(), 0);
    }
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
  }
  await context.close();
  console.log(
    `360px ${member ? "회원" : "비회원"} 결과지 주문 조회 3가지 통과`,
  );
}

mkdirSync(tmp, { recursive: true });
const copy = mkdtempSync(join(tmp, "saju-bank-order-"));
const baseline = baselineRef
  ? mkdtempSync(join(tmp, "saju-bank-order-"))
  : null;
let app;
let browser;
try {
  copySource(copy);
  const databasePort = await listen(database);
  const portProbe = createServer();
  const appPort = await listen(portProbe);
  portProbe.close();
  await once(portProbe, "close");
  const base = `http://${host}:${appPort}`;
  const startUrl = `${base}/ai-saju/start/${product.slug}`;
  const inherited = Object.fromEntries(
    Object.keys(process.env)
      .filter((key) =>
        /^(path|pathext|systemroot|windir|comspec|temp|tmp|userprofile|appdata|localappdata)$/i.test(
          key,
        ),
      )
      .map((key) => [key, process.env[key]]),
  );
  const env = {
    ...inherited,
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    AI_SAJU_ENABLED: "1",
    AI_PROVIDER: "mock",
    NEXT_PUBLIC_SUPABASE_URL: `http://${host}:${databasePort}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
    SUPABASE_SECRET_KEY: "fixture-secret",
    SAJU_ACCESS_SECRET: accessSecret,
    NEXT_PUBLIC_PORTONE_STORE_ID: "mock-store",
    NEXT_PUBLIC_PORTONE_CHANNEL_KEY: "mock-channel",
    BANK_TRANSFER_BANK_NAME: mockAccount.bank,
    BANK_TRANSFER_ACCOUNT_NUMBER: mockAccount.number,
    BANK_TRANSFER_ACCOUNT_HOLDER: mockAccount.holder,
  };
  const windows = process.platform === "win32";
  async function buildApp(cwd) {
    const build = spawn(
      windows ? "cmd.exe" : "npm",
      windows ? ["/d", "/c", "npm run build"] : ["run", "build"],
      { cwd, env, windowsHide: true, stdio: "inherit" },
    );
    assert.equal((await once(build, "exit"))[0], 0, "모형 빌드");
  }
  async function startApp(cwd, extraEnv = {}, preload = []) {
    app = spawn(
      process.execPath,
      [
        ...preload,
        "node_modules/next/dist/bin/next",
        "start",
        "-H",
        host,
        "-p",
        String(appPort),
      ],
      {
        cwd,
        env: { ...env, ...extraEnv },
        windowsHide: true,
        stdio: "inherit",
      },
    );
    for (let attempt = 0; ; attempt += 1) {
      if (
        await fetch(startUrl)
          .then((res) => res.ok)
          .catch(() => false)
      )
        return;
      assert.ok(attempt < 80 && app.exitCode === null, "모형 서버 시작");
      await delay(250);
    }
  }

  await buildApp(copy);
  await startApp(copy);
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    env: inherited,
  });
  const screens = new Map();
  for (const width of [375, 1440]) {
    screens.set(width, await checkBankScreen(browser, base, startUrl, width));
  }
  for (const width of [360, 1440]) {
    const context = await browser.newContext({
      ...viewOptions(width),
    });
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (new URL(url).origin === base) return route.continue();
      if (url === "https://cdn.portone.io/v2/browser-sdk.js") {
        cardRequests += 1;
        return route.fulfill({
          contentType: "application/javascript",
          body: `window.PortOne = { requestPayment: async (input) => {
            window.mockCardRequest = input;
            return { code: "cancelled", message: "사용자가 결제를 취소하였습니다." };
          } };`,
        });
      }
      return route.abort();
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    if (width === 360) {
      assert.equal((await page.goto(`${base}/ai-saju`)).status(), 200);
      await checkWording(page, "결제 확인일부터 1년 다시 보기");
    }
    await fillOrder(page, startUrl, width === 360);
    await page.getByLabel("입금자명", { exact: true }).fill(" 모형 입금자 ");
    await press(page.getByRole("button", { name: "결과지 주문하기" }));
    const receipt = page.locator("section").filter({
      has: page.getByRole("heading", { name: "결과지 주문을 접수했어요" }),
    });
    await receipt.waitFor();
    const order = orders.at(-1);
    assert.equal(orders.length, width === 360 ? 1 : 2);
    assert.equal(order.payment_method, "bank_transfer");
    assert.equal(
      order.deposit_due_at,
      new Date(Date.parse(order.created_at) + 86_400_000).toISOString(),
    );
    assert.equal(order.depositor_name, "모형 입금자");
    const deadline = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(order.deposit_due_at));
    for (const text of [
      order.order_no,
      "39,800원",
      order.depositor_name,
      mockAccount.number,
      mockAccount.holder,
      deadline,
      "한국 시간",
      "입금 대기",
    ]) {
      await receipt.getByText(text, { exact: false }).waitFor();
    }
    assert.equal(
      await receipt
        .getByRole("link", { name: "내 정보로 가기" })
        .getAttribute("href"),
      "/ai-saju/me",
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    assert.deepEqual(pageErrors, []);
    assert.equal(cardRequests, 0);

    if (width === 1440) {
      order.payment_status = "paid";
      await page.goto(`${base}/ai-saju/pay/return?paymentId=saju-${order.id}`);
      await page.getByText("결제 정보를 찾지 못했어요.").waitFor();
      assert.equal(
        (await context.cookies()).some(({ name }) => name === "saju_access"),
        false,
      );

      usePreviousCardOrder = true;
      await fillOrder(page, startUrl);
      await press(page.getByRole("button", { name: "결과지 주문하기" }));
      await page.getByText("이 주문은 카드 결제로 진행할 수 없어요.").waitFor();
      assert.equal(cardRequests, 0);
      assert.equal(orders.length, 2);
      assert.deepEqual(pageErrors, []);
      usePreviousCardOrder = false;
    }
    await context.close();
    console.log(`${width}px 무료 풀이 → 무통장 주문 → 접수 안내 통과`);
  }
  console.log("포트원 쿼리 완료 처리 차단 및 기존 테스트 카드 주문 유지 통과");
  await checkLookup(browser, base, true);
  await checkLookup(browser, base, false);

  await stop(app);
  const mockFetch = join(copy, "mock-kcp-fetch.mjs");
  writeFileSync(
    mockFetch,
    `
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (!url.hostname.endsWith(".kcp.co.kr")) return originalFetch(input, init);
      if (url.href !== "https://stg-spl.kcp.co.kr/std/brpay/treg" || init.method !== "POST") {
        throw new Error("Unexpected KCP request in local fixture");
      }
      const { site_cd, ordr_idxx, good_mny, good_name, pay_method, reg_type, ret_URL, fail_url } =
        JSON.parse(init.body);
      await originalFetch("http://${host}:${databasePort}/kcp-registration", {
        method: "POST",
        body: JSON.stringify({ site_cd, ordr_idxx, good_mny, good_name, pay_method, reg_type, ret_URL, fail_url }),
      });
      return Response.json({
        Code: "0000", PayUrl: ${JSON.stringify(mockPayUrl)},
        approvalKey: "fixture-approval", traceNo: "fixture-trace", paymentMethod: "CARD",
      });
    };
  `,
  );
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await startApp(
    copy,
    {
      KCP_ENV: "test",
      KCP_SITE_CD: "T0000",
      KCP_CERT_INFO: "-----BEGIN CERTIFICATE-----YWJj-----END CERTIFICATE-----",
      KCP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
      KCP_PRIVATE_KEY_PASSWORD: "",
    },
    ["--import", pathToFileURL(mockFetch).href],
  );
  for (const width of [375, 1440])
    await checkKcp(browser, base, startUrl, width);
  assert.equal(registrations.length, 2);

  if (baseline) {
    await stop(app);
    copySource(baseline, baselineRef);
    await buildApp(baseline);
    await startApp(baseline);
    for (const [width, screen] of screens) {
      assert.deepEqual(
        screen,
        await checkBankScreen(browser, base, startUrl, width),
      );
      console.log(
        `${width}px 무통장 결제 화면의 문구·배치가 ${baselineRef}와 일치`,
      );
    }
  }
} finally {
  await browser?.close();
  await stop(app);
  database.closeAllConnections();
  database.close();
  for (const directory of [copy, baseline].filter(Boolean)) {
    assert.ok(resolve(directory).startsWith(`${tmp}${sep}saju-bank-order-`));
    rmSync(directory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  }
}
