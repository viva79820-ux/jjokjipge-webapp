// 격리된 HTTP 모형이다. 실제 Supabase 자격증명과 운영 자료는 쓰지 않는다.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { browser, delay, stop, until } from "./notices-browser-tools.mjs";

const discountId = "a11ce000-0000-4000-8000-000000000012";
const plainId = "a11ce000-0000-4000-8000-000000000011";
const uid = "99999999-9999-4999-8999-999999999999";
const user = {
  id: uid,
  aud: "authenticated",
  role: "authenticated",
  email: "fixture@example.invalid",
};
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const jwtHead = encode({ alg: "HS256", typ: "JWT" });
const jwtBody = encode({
  ...user,
  sub: uid,
  exp: Math.floor(Date.now() / 1000) + 3600,
});
const token = `${jwtHead}.${jwtBody}.${createHmac("sha256", "mock-only").update(`${jwtHead}.${jwtBody}`).digest("base64url")}`;
const products = [
  {
    id: discountId,
    name: "테스트 한정 부적",
    description: "할인 전 가격과 배송비가 있는 모형 상품",
    price: 29000,
    compare_at_price: 100000,
    shipping_fee: 3000,
    image_path: null,
    image_alt: null,
    is_published: true,
    is_sold_out: false,
    requires_shipping: true,
    is_limited: true,
    sort_order: 1,
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
  },
  {
    id: plainId,
    name: "천사부적 사랑·인연",
    description: "할인 전 가격이 없고 배송비가 0원인 모형 상품",
    price: 5000,
    compare_at_price: null,
    shipping_fee: 0,
    image_path: null,
    image_alt: null,
    is_published: true,
    is_sold_out: false,
    requires_shipping: true,
    is_limited: false,
    sort_order: 2,
    created_at: "2026-11-20T00:00:00.000Z",
    updated_at: "2026-11-20T00:00:00.000Z",
  },
];
const draft = {
  name: "테스트주문자",
  phone: "010-1234-5678",
  email: "buyer@example.invalid",
  postalCode: "41911",
  addressLine1: "대구광역시 중구 테스트로 1",
  addressLine2: "테스트 101호",
};

function send(res, status, body, count, offset = 0) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  if (count !== undefined) {
    const length = Array.isArray(body) ? body.length : 1;
    res.setHeader(
      "Content-Range",
      `${offset}-${Math.max(offset, offset + length - 1)}/${count}`,
    );
  }
  res.end(JSON.stringify(body));
}

function matches(row, params) {
  for (const [key, value] of params) {
    if (["select", "order", "offset", "limit"].includes(key)) continue;
    if (typeof value !== "string") continue;
    if (value.startsWith("eq.")) {
      if (String(row[key]) !== value.slice(3)) return false;
    } else if (value.startsWith("in.(") && value.endsWith(")")) {
      const ids = value
        .slice(4, -1)
        .split(",")
        .map((item) => item.trim().replaceAll('"', ""));
      if (!ids.includes(String(row[key]))) return false;
    }
  }
  return true;
}

const fixture = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://fixture.invalid");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET,POST,PATCH,DELETE,HEAD,OPTIONS",
  );
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (url.pathname === "/auth/v1/user") {
    if (req.headers.authorization !== `Bearer ${token}`) {
      send(res, 401, { message: "invalid" });
      return;
    }
    send(res, 200, user);
    return;
  }
  if (url.pathname.endsWith("/rpc/create_shop_order")) {
    if (req.headers.authorization !== "Bearer fixture-secret") {
      send(res, 401, { message: "secret" });
      return;
    }
    send(res, 200, [
      {
        order_number: "O-20261130-0001",
        subtotal_amount: 34000,
        shipping_fee_amount: 3000,
        total_amount: 37000,
        order_status: "pending_payment",
        replayed: false,
      },
    ]);
    return;
  }
  const table = url.pathname.split("/").at(-1);
  if (table === "profiles") {
    const profile = { id: uid, role: "admin" };
    if ((req.headers.accept || "").includes("vnd.pgrst.object"))
      send(res, 200, profile);
    else send(res, 200, [profile]);
    return;
  }
  if (table !== "products") {
    const object = (req.headers.accept || "").includes("vnd.pgrst.object");
    send(res, 200, object ? null : [], object ? undefined : 0);
    return;
  }
  let selected = products.filter((row) => matches(row, url.searchParams));
  const count = selected.length;
  const range = String(req.headers.range || "");
  const ranged = /^(\d+)-(\d+)$/.exec(range);
  const offset = ranged
    ? Number(ranged[1])
    : Number(url.searchParams.get("offset") || 0);
  const limit = ranged
    ? Number(ranged[2]) - offset + 1
    : url.searchParams.get("limit");
  if (limit != null) selected = selected.slice(offset, offset + Number(limit));
  if ((req.headers.accept || "").includes("vnd.pgrst.object")) {
    if (selected.length !== 1) {
      send(res, 406, { message: "row count" });
      return;
    }
    send(res, 200, selected[0]);
    return;
  }
  if (req.method === "HEAD") {
    res.statusCode = 200;
    res.setHeader("Content-Range", `*/${count}`);
    res.end();
    return;
  }
  send(res, 200, selected, count, offset);
});

await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const port = 4334;
const base = `http://127.0.0.1:${port}`;
const shotDir = join(process.cwd(), "tmp", "shop-price-shipping");
const env = {
  ...process.env,
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
};
let app;
let page;
try {
  app = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { env, windowsHide: true, stdio: "inherit" },
  );
  await until(
    async () => {
      try {
        return (await fetch(`${base}/shop`)).ok;
      } catch {
        return false;
      }
    },
    "app",
    180000,
  );
  page = await browser();
  const session = {
    access_token: token,
    refresh_token: "mock-only",
    user,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: "bearer",
  };
  await page.call("Network.setCookie", {
    name: "sb-127-auth-token",
    value: `base64-${encode(session)}`,
    url: base,
    path: "/",
  });
  const text = (value) =>
    until(
      () =>
        page.evaluate(
          `document.body.innerText.includes(${JSON.stringify(value)})`,
        ),
      value,
    );
  const emulate = async ({ width, fine }) => {
    await page.call("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: !fine,
    });
    await page.call("Emulation.setTouchEmulationEnabled", {
      enabled: !fine,
      maxTouchPoints: fine ? 1 : 5,
    });
    await page.call("Emulation.setEmulatedMedia", {
      media: "screen",
      features: fine
        ? [
            { name: "hover", value: "hover" },
            { name: "pointer", value: "fine" },
          ]
        : [
            { name: "hover", value: "none" },
            { name: "pointer", value: "coarse" },
          ],
    });
    await delay(250);
  };
  const screenshot = async (name) => {
    mkdirSync(shotDir, { recursive: true });
    await page.evaluate(
      "document.querySelectorAll('nextjs-portal').forEach((node) => node.remove())",
    );
    const { data } = await page.call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    writeFileSync(join(shotDir, name), Buffer.from(data, "base64"));
  };
  const seed = () =>
    page.evaluate(`(() => {
      localStorage.setItem("jjokjipge:shop-cart", ${JSON.stringify(
        JSON.stringify([
          { id: discountId, quantity: 1 },
          { id: plainId, quantity: 1 },
        ]),
      )});
      sessionStorage.setItem("jjokjipge:order-checkout-draft", ${JSON.stringify(
        JSON.stringify(draft),
      )});
    })()`);
  const shellWidth = () =>
    page.evaluate(
      "Math.round(document.querySelector('[data-app-shell]').getBoundingClientRect().width)",
    );

  for (const viewport of [
    { name: "360", width: 360, fine: false, shell: 360 },
    { name: "1440", width: 1440, fine: true, shell: 0 },
  ]) {
    await emulate(viewport);
    await page.go(`${base}/shop`);
    await seed();
    await page.go(`${base}/shop`);
    await text("테스트 한정 부적");
    await text("한정판매");
    await text("100,000원");
    await text("29,000원");
    await text("배송비 3,000원");
    await text("천사부적 사랑·인연");
    await text("5,000원");
    assert.equal(
      await shellWidth(),
      viewport.fine
        ? await page.evaluate("document.documentElement.clientWidth")
        : viewport.shell,
    );
    await screenshot(`v2-list-${viewport.name}.png`);

    await page.go(`${base}/shop/${discountId}`);
    await text("테스트 한정 부적");
    await text("한정판매");
    await text("100,000원");
    await text("29,000원");
    await text("배송비 3,000원");
    assert.equal(
      await shellWidth(),
      viewport.fine
        ? await page.evaluate("document.documentElement.clientWidth")
        : viewport.shell,
    );
    await screenshot(`v2-detail-${viewport.name}.png`);

    await page.go(`${base}/shop/cart`);
    await text("상품 금액");
    await text("34,000원");
    await text("배송비");
    await text("3,000원");
    await text("총 결제 금액");
    await text("37,000원");
    assert.equal(
      await shellWidth(),
      viewport.fine
        ? await page.evaluate("document.documentElement.clientWidth")
        : viewport.shell,
    );
    await screenshot(`v2-cart-${viewport.name}.png`);

    await page.go(`${base}/shop/order`);
    await text("37,000원");
    await page.evaluate(
      "document.querySelector('[name=privacyConsent]').click()",
    );
    await page.button("무통장입금으로 주문하기");
    await text("주문이 접수되었어요");
    await text("상품 금액");
    await text("34,000원");
    await text("배송비");
    await text("3,000원");
    await text("총 입금액");
    await text("37,000원");
    await text("O-20261130-0001");
    assert.equal(
      await shellWidth(),
      viewport.fine
        ? await page.evaluate("document.documentElement.clientWidth")
        : viewport.shell,
    );
    await screenshot(`v2-complete-${viewport.name}.png`);

    await page.go(`${base}/admin/shop-products/${discountId}`);
    await text("할인 전 가격");
    await text("배송비");
    await until(async () => {
      const value = await page.evaluate(
        "document.querySelector('[name=compare_at_price]')?.value",
      );
      return value === "100000";
    }, "compare at input");
    assert.equal(
      await page.evaluate(
        "document.querySelector('[name=shipping_fee]')?.value",
      ),
      "3000",
    );
    assert.equal(
      await page.evaluate(
        "document.querySelector('[name=is_limited]')?.checked",
      ),
      true,
    );
    await text("한정판매");
    assert.equal(
      await shellWidth(),
      viewport.fine
        ? await page.evaluate("document.documentElement.clientWidth")
        : viewport.shell,
    );
    if (viewport.fine) {
      assert.equal(
        await page.evaluate(
          "Math.round(document.querySelector('[data-admin-nav]').getBoundingClientRect().width)",
        ),
        248,
      );
    }
    await screenshot(`v2-admin-editor-${viewport.name}.png`);
  }
  console.log("SHOP_PRICE_SHIPPING_SHOTS", shotDir);
} finally {
  if (page) await page.close().catch(() => {});
  stop(app);
  fixture.close();
}
