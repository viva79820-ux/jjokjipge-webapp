import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1";
const resultNotice =
  "입금이 확인된 날부터 2영업일 안에 주문하신 휴대폰 번호로 결과를 보내 드려요.";
const ageNotice = "만 14세 미만은 온라인으로 주문할 수 없어요.";
const consultId = "20000000-0000-4000-8000-000000000001";
const shippingId = "20000000-0000-4000-8000-000000000002";

const mock = createServer((req, res) => {
  const url = new URL(req.url, "http://mock.invalid");
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.headers.prefer?.includes("count=exact")) {
    res.setHeader("Content-Range", "*/0");
  }
  let data = [];
  if (url.pathname.endsWith("/products")) {
    const idFilter = url.searchParams.get("id");
    data = [consultId, shippingId]
      .filter((id) => !idFilter || idFilter.includes(id))
      .filter(() => !url.searchParams.has("name"))
      .map((id) => ({
        id,
        name: id === consultId ? "모형 타로 상담" : "모형 배송 상품",
        description: "모형 상품 설명",
        price: 12000,
        shipping_fee: id === shippingId ? 3000 : 0,
        image_path: null,
        image_alt: null,
        requires_shipping: id === shippingId,
        is_sold_out: false,
        is_published: true,
        is_limited: false,
        sort_order: 0,
        created_at: "2026-11-25T00:00:00Z",
      }));
    if (req.headers.prefer?.includes("count=exact")) {
      res.setHeader(
        "Content-Range",
        data.length ? `0-${data.length - 1}/${data.length}` : "*/0",
      );
    }
  } else if (url.pathname.endsWith("/rpc/create_shop_consult_order")) {
    data = [
      {
        order_number: "O-20261125-0001",
        subtotal_amount: 12000,
        shipping_fee_amount: 0,
        total_amount: 12000,
        order_status: "pending_payment",
        replayed: false,
      },
    ];
  } else if (url.pathname.startsWith("/auth/")) {
    res.statusCode = 401;
    data = { message: "no session" };
  }
  res.end(JSON.stringify(data));
});

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}

const tmp = join(root, "tmp");
mkdirSync(tmp, { recursive: true });
const copy = mkdtempSync(join(tmp, "shop-order-notice-"));
let app;
let browser;
try {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root })
    .toString("utf8")
    .split("\0")
    .filter((file) => file && !/^\.env(?:\.|$)/i.test(basename(file)));
  for (const file of files) {
    const output = join(copy, file);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(join(root, file), output);
  }
  symlinkSync(
    join(root, "node_modules"),
    join(copy, "node_modules"),
    "junction",
  );

  const mockPort = await listen(mock);
  const probe = createServer();
  const appPort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(path|pathext|systemroot|windir|comspec|temp|tmp|userprofile|appdata|localappdata)$/i.test(
        key,
      ),
    ),
  );
  const env = {
    ...inherited,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: `http://${host}:${mockPort}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
    SUPABASE_SECRET_KEY: "fixture-secret",
    BANK_TRANSFER_BANK_NAME: "모형 은행",
    BANK_TRANSFER_ACCOUNT_NUMBER: "0000-0000",
    BANK_TRANSFER_ACCOUNT_HOLDER: "모형 주문",
  };
  const lint = spawn("npm", ["run", "lint"], {
    cwd: copy,
    env,
    shell: process.platform === "win32",
    windowsHide: true,
    stdio: "inherit",
  });
  assert.equal((await once(lint, "exit"))[0], 0, "깨끗한 사본 lint");
  const runNext = (...args) =>
    spawn(process.execPath, ["node_modules/next/dist/bin/next", ...args], {
      cwd: copy,
      env,
      windowsHide: true,
      stdio: "inherit",
    });
  assert.equal((await once(runNext("build"), "exit"))[0], 0, "모형 빌드");
  app = runNext("start", "-H", host, "-p", String(appPort));
  const url = `http://${host}:${appPort}/shop/order`;
  for (let attempt = 0; ; attempt += 1) {
    if (
      await fetch(url)
        .then((res) => res.ok)
        .catch(() => false)
    )
      break;
    assert.ok(attempt < 80 && app.exitCode === null, "모형 서버 시작");
    await delay(250);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const shop = new URL("/shop", url).href;
  const badge = "사람 상담";
  const humanNotice = "상담사가 직접 봐 드리는 상품이에요. AI 사주와는 달라요.";
  for (const id of [consultId, shippingId]) {
    const page = await browser.newPage({
      viewport: { width: 360, height: 900 },
      isMobile: true,
      hasTouch: true,
    });
    const consult = id === consultId;
    await page.goto(shop);
    const card = page.locator(`article:has(a[href="/shop/${id}"])`);
    await card.waitFor();
    if (consult) await card.getByText(badge, { exact: true }).waitFor();
    else assert.equal(await card.getByText(badge, { exact: true }).count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );

    await card.getByRole("link").click();
    await page
      .getByRole("heading", {
        name: consult ? "모형 타로 상담" : "모형 배송 상품",
        exact: true,
      })
      .waitFor();
    const notice = page.getByText(humanNotice, { exact: true });
    if (consult) await notice.waitFor();
    else assert.equal(await notice.count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );

    await page.addInitScript((productId) => {
      localStorage.setItem(
        "jjokjipge:shop-cart",
        JSON.stringify([{ id: productId, quantity: 1 }]),
      );
    }, id);
    await page.goto(url);
    await page
      .getByText(consult ? "모형 타로 상담" : "모형 배송 상품", {
        exact: true,
      })
      .waitFor();
    const result = page.getByText(resultNotice, { exact: true });
    const age = page.getByText(ageNotice, { exact: true });
    if (consult) {
      await result.waitFor();
      await age.waitFor();
      for (const [name, value] of Object.entries({
        name: "모형 주문자",
        phone: "01000000000",
        email: "buyer@example.invalid",
        birthYear: "1990",
        birthMonth: "1",
        birthDay: "1",
        question: "모형 상담 질문입니다.",
      })) {
        await page.locator(`[name="${name}"]`).fill(value);
      }
      await page.locator('[name="calendar"]').selectOption("solar");
      await page.locator('[name="gender"]').selectOption("female");
      for (const name of [
        "birthTimeUnknown",
        "consultConsent",
        "privacyConsent",
        "withdrawalAcknowledgment",
      ]) {
        await page.locator(`[name="${name}"]`).check();
      }
      await page.locator('button[type="submit"]').click();
      await page
        .getByRole("heading", { name: "주문이 접수되었어요" })
        .waitFor();
      await result.waitFor();
      assert.equal(await age.count(), 0, "연령 안내는 주문서에만 표시");
    } else {
      assert.equal(await result.count(), 0, "배송 상품 결과 안내 미표시");
      assert.equal(await age.count(), 0, "배송 상품 연령 안내 미표시");
    }
    await page.close();
  }
  console.log("Chrome 360px 모형 천사샵 카드·상세·주문 검증 통과");
} finally {
  await browser?.close();
  if (app?.exitCode === null && app.signalCode === null) {
    const stopped = once(app, "exit");
    app.kill();
    await stopped;
  }
  if (mock.listening) await new Promise((resolve) => mock.close(resolve));
  rmSync(copy, { recursive: true, force: true });
}
