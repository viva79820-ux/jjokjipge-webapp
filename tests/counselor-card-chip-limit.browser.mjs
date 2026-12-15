// Local fixture only. No production database, secrets, or existing browser tabs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stop, until } from "./notices-browser-tools.mjs";

const [, , appPath, playwrightPath, screenshotPath] = process.argv;
const appDir = resolve(appPath);
const screenshotDir = resolve(screenshotPath);
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(playwrightPath));
const next = resolve(appDir, "node_modules/next/dist/bin/next");
assert.equal(existsSync(resolve(appDir, ".env.local")), false);

const manyId = "11111111-1111-4111-8111-111111111111";
const shortId = "22222222-2222-4222-8222-222222222222";
const productId = "33333333-3333-4333-8333-333333333333";
const topics = ["연애", "재물", "직업", "건강", "가족", "학업", "이사", "궁합"];
const counselors = [
  {
    id: manyId,
    slug: "chip-many",
    name: "상담사 태그",
    field: "saju",
    fields: ["saju", "tarot"],
    tags: topics,
    careers: [],
    intro: "태그 확인용 소개",
    description: "태그 확인용 설명",
    image_path: null,
    is_recommended: true,
    is_new: false,
    is_active: true,
    approval_status: "approved",
    sort_order: 1,
    stores: { name: "테스트 매장", slug: "store-one" },
    consult_products: [
      {
        id: productId,
        name: "테스트 상담",
        minutes: 30,
        price: 10000,
        is_active: true,
      },
    ],
  },
  {
    id: shortId,
    slug: "chip-short",
    name: "상담사 짧은",
    field: "tarot",
    fields: ["tarot"],
    tags: [],
    careers: [],
    intro: "",
    description: "",
    image_path: null,
    is_recommended: true,
    is_new: false,
    is_active: true,
    approval_status: "approved",
    sort_order: 2,
    stores: null,
    consult_products: [],
  },
];

const json = (res, body, status = 200) => {
  const list = Array.isArray(body) ? body : body ? [body] : [];
  res.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,HEAD,OPTIONS",
    "content-type": "application/json",
    "content-range": list.length
      ? `0-${list.length - 1}/${list.length}`
      : "*/0",
  });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const eq = (url, key) => url.searchParams.get(key)?.replace(/^eq\./, "");
const counselorRows = (url) =>
  counselors
    .filter((item) => {
      const active = eq(url, "is_active");
      const approval = eq(url, "approval_status");
      const slug = eq(url, "slug");
      if (active && String(item.is_active) !== active) return false;
      if (approval && item.approval_status !== approval) return false;
      if (slug && item.slug !== slug) return false;
      return true;
    })
    .map((item) => ({
      ...item,
      consult_products: item.consult_products.filter(
        (product) => product.is_active,
      ),
    }));

const fixture = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://fixture.invalid");
  if (req.method === "OPTIONS") {
    json(res, undefined, 204);
    return;
  }
  req.resume();
  if (url.pathname.startsWith("/auth/")) {
    json(res, { message: "no session" }, 401);
    return;
  }
  const table = url.pathname.split("/").at(-1);
  const object = req.headers.accept?.includes("object+json");
  if (table === "counselors") {
    const rows = counselorRows(url);
    json(res, object ? rows[0] || null : rows);
    return;
  }
  json(res, object ? null : []);
});
await new Promise((done) => fixture.listen(0, "127.0.0.1", done));

const port = 4396;
const origin = `http://127.0.0.1:${port}`;
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(systemroot|windir|path|pathext|temp|tmp|userprofile|localappdata|appdata|comspec|number_of_processors|homedrive|homepath|os|playwright_browsers_path)$/i.test(
        key,
      ),
    ),
  ),
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
};
const options = { cwd: appDir, env, stdio: "inherit", windowsHide: true };
const manyVisible = ["사주", "타로", "연애", "재물"];
const allChips = ["사주", "타로", ...topics];
let app;
let browser;

const textScale = `html { font-size: 200% !important; }
html {
  --text-display: 52px;
  --text-display--line-height: 68px;
  --text-title: 40px;
  --text-title--line-height: 56px;
  --text-subtitle: 34px;
  --text-subtitle--line-height: 48px;
  --text-body: 30px;
  --text-body--line-height: 44px;
  --text-label: 28px;
  --text-label--line-height: 40px;
  --text-caption: 26px;
  --text-caption--line-height: 36px;
  --text-price: 36px;
  --text-price--line-height: 48px;
  --text-logo: 40px;
  --text-logo--line-height: 48px;
  --text-fine: 24px;
  --text-fine--line-height: 32px;
}
body { font-size: 30px; line-height: 44px; }`;

function readPills(root) {
  return [...root.querySelectorAll("span")].flatMap((node) => {
    const className = String(node.className);
    if (!className.includes("rounded-full") || !className.includes("bg-brand-soft"))
      return [];
    const style = getComputedStyle(node);
    return [
      {
        text: node.textContent.trim(),
        label: node.getAttribute("aria-label"),
        weight: style.fontWeight,
        color: style.color,
      },
    ];
  });
}

try {
  const exitCode = await new Promise((done, reject) => {
    const build = spawn(process.execPath, [next, "build"], options);
    build.once("error", reject);
    build.once("close", done);
  });
  assert.equal(exitCode, 0, "next build failed");
  app = spawn(
    process.execPath,
    [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { ...options, detached: process.platform !== "win32" },
  );
  await until(async () => {
    try {
      return (await fetch(origin)).ok;
    } catch {
      return false;
    }
  }, "Next.js startup");

  mkdirSync(screenshotDir, { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });

  const scenes = [
    {
      name: "360-200",
      width: 360,
      height: 780,
      fine: false,
      scale: true,
      shell: 360,
    },
    {
      name: "400",
      width: 400,
      height: 824,
      fine: false,
      scale: false,
      shell: 400,
    },
    {
      name: "desk-1440",
      width: 1440,
      height: 900,
      fine: true,
      scale: false,
      shell: 1440,
    },
  ];

  for (const scene of scenes) {
    const context = await browser.newContext({
      viewport: { width: scene.width, height: scene.height },
      hasTouch: !scene.fine,
      isMobile: !scene.fine,
    });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setEmulatedMedia", {
      media: "screen",
      features: scene.fine
        ? [
            { name: "hover", value: "hover" },
            { name: "pointer", value: "fine" },
          ]
        : [
            { name: "hover", value: "none" },
            { name: "pointer", value: "coarse" },
          ],
    });
    const open = async (path) => {
      await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });
      if (scene.scale) await page.addStyleTag({ content: textScale });
      await page
        .getByText("상담사 태그", { exact: false })
        .locator("visible=true")
        .first()
        .waitFor();
    };
    const pills = (selector) => page.locator(selector).evaluate(readPills);
    const assertLimited = (rows, visibleCount, hidden) => {
      assert.deepEqual(
        rows.map((row) => row.text),
        [...manyVisible.slice(0, visibleCount), `+${hidden}`],
      );
      assert.equal(rows[0].weight, "700");
      assert.equal(rows.at(-1).label, `외 ${hidden}개`);
      assert.equal(rows.at(-1).color, "rgb(107, 97, 117)");
      assert.equal(rows[0].color, "rgb(94, 47, 120)");
    };

    await open("/");
    assert.equal(
      await page.locator("[data-app-shell]").evaluate((node) =>
        Math.round(node.getBoundingClientRect().width),
      ),
      scene.shell,
      scene.name,
    );
    assertLimited(await pills('[data-home-recommend-card="chip-many"]'), 3, 7);
    assert.deepEqual(
      (await pills('[data-home-recommend-card="chip-short"]')).map(
        (row) => row.text,
      ),
      ["타로"],
    );
    const heights = await page
      .locator("[data-home-recommend-card]")
      .evaluateAll((nodes) =>
        nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
      );
    assert.equal(heights.length, 2, scene.name);
    assert.equal(heights[0], heights[1], `${scene.name} recommend height`);
    assertLimited(
      await pills('[data-home-list-item="chip-many"]'),
      4,
      6,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      true,
      `${scene.name} home overflow`,
    );
    await page.screenshot({
      path: resolve(screenshotDir, `home-${scene.name}.png`),
      fullPage: true,
    });

    await open("/consult");
    assertLimited(await pills('[data-counselor-list] li:first-child'), 4, 6);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      true,
      `${scene.name} consult overflow`,
    );
    await page.screenshot({
      path: resolve(screenshotDir, `consult-${scene.name}.png`),
      fullPage: true,
    });

    await open("/consult/chip-many");
    const detail = await pills("main");
    assert.deepEqual(
      detail.map((row) => row.text),
      allChips,
    );
    assert.equal(
      detail.some((row) => row.label),
      false,
    );
    await page.screenshot({
      path: resolve(screenshotDir, `detail-${scene.name}.png`),
      fullPage: true,
    });
    await context.close();
  }
  writeFileSync(
    resolve(screenshotDir, "result.txt"),
    "PASS chip limit 3/4/4 and detail shows all\n",
  );
} finally {
  await browser?.close();
  stop(app);
  await new Promise((done) => fixture.close(done));
}
