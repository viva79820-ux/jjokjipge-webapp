import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stop, until } from "./notices-browser-tools.mjs";

const [, , appPath, playwrightPath, screenshotPath] = process.argv;
const appDir = resolve(appPath);
const screenshots = resolve(screenshotPath);
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(playwrightPath));
const accessKey = randomBytes(32).toString("hex");
const now = Date.now();
const cases = [
  {
    slug: "newyear",
    id: "30000000-0000-4000-8000-000000000001",
    productId: "30000000-0000-4000-8000-000000000011",
    character: "mago",
    toc: [
      "달마다의 흐름",
      "재물과 소비",
      "직업·학업·이직",
      "대인관계와 귀인",
      "개운과 분기별 할 일",
    ],
    name: "신년운세",
    chart: null,
    flow: "12개월 기운 흐름표",
  },
  {
    slug: "traditional-saju",
    id: "30000000-0000-4000-8000-000000000002",
    productId: "30000000-0000-4000-8000-000000000012",
    character: "dosa",
    toc: [
      "기질과 강점",
      "직업·사업",
      "재물과 소비",
      "계약·문서",
      "올해 흐름과 실천 조언",
    ],
    name: "정통 종합사주",
    chart: {
      year: { stem: "庚", branch: "午" },
      month: { stem: "辛", branch: "巳" },
      day: { stem: "辛", branch: "巳" },
      hour: null,
      elements: { wood: 0, fire: 3, earth: 0, metal: 3, water: 0 },
    },
    flow: "10년 단위 기운 흐름표 · 대운",
  },
];

const fixture = createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const table = url.pathname.split("/").at(-1);
  const id = url.searchParams
    .get(table === "saju_reports" ? "order_id" : "id")
    ?.slice(3);
  const sample = cases.find(
    (entry) => id === entry.id || id === entry.productId,
  );
  let rows = [];
  if (sample && table === "saju_orders") {
    rows = [
      {
        id: sample.id,
        order_no: "A-20261210-0001",
        product_name: sample.name,
        target_year: 2027,
        customer_name: "모의 주문",
        gender: "male",
        birth_input: {
          calendar: "solar",
          year: 1990,
          month: 5,
          day: 13,
          hour: null,
          minute: null,
        },
        chart: sample.chart,
        payment_method: "portone_test",
        payment_status: "paid",
        report_status: "ready",
        paid_at: new Date(now).toISOString(),
        expires_at: new Date(now + 86_400_000).toISOString(),
        product_id: sample.productId,
        user_id: null,
      },
    ];
  }
  if (sample && table === "saju_products") {
    rows = [
      { slug: sample.slug, toc: sample.toc, character_key: sample.character },
    ];
  }
  if (sample && table === "saju_reports") {
    rows = [
      {
        content: {
          title: sample.name,
          headline: "할 일의 순서를 정하면 내 속도가 보입니다.",
          summary:
            "힘을 한곳에 모을 때 일이 풀리기 쉽습니다. 오늘 할 일 하나부터 골라 보세요.",
          closing: "오늘 한 발이면 충분합니다.",
          sections: sample.toc.map((heading) => ({
            heading,
            body: [
              "욕심을 덜고 손에 잡히는 일부터 시작해 보세요.",
              "정인은 먼저 해 본 사람의 도움을 받고 차근차근 배우는 힘입니다.",
              "새로운 일은 작은 단위로 나누면 무엇을 배울지 보입니다.",
              "정인은 혼자 막혔을 때 도움을 구하는 습관으로 이어집니다.",
              "일을 마친 뒤에는 수고한 점을 하나 적어 보세요.",
              "다음 주에는 새로 배운 방법을 한 번 써 보세요.",
              "작은 변화가 쌓이면 내 손에 익은 일이 늘어납니다.",
            ].join(" "),
            highlight: "손에 잡히는 일",
            question: "어디부터 시작하면 좋을까요?",
            answer:
              "오늘 할 일을 적고, 가장 먼저 끝낼 수 있는 일 하나를 골라 보세요.",
          })),
          months: [],
          quarters: [],
        },
      },
    ];
  }
  const rest = url.pathname.startsWith("/rest/v1/");
  response.writeHead(rest ? 200 : 401, {
    "content-type": "application/json",
    "content-range": rows.length
      ? `0-${rows.length - 1}/${rows.length}`
      : "*/0",
  });
  response.end(
    JSON.stringify(
      !rest
        ? { message: "Unauthorized" }
        : request.headers.accept?.includes("vnd.pgrst.object")
          ? (rows[0] ?? null)
          : rows,
    ),
  );
});

let app;
let browser;
try {
  assert.equal(existsSync(resolve(appDir, ".env.local")), false);
  await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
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
    SUPABASE_SECRET_KEY: "fixture-server",
    SAJU_ACCESS_SECRET: accessKey,
    AI_SAJU_ENABLED: "1",
    AI_PROVIDER: "mock",
  };
  const options = { cwd: appDir, env, stdio: "inherit", windowsHide: true };
  const build =
    process.platform === "win32"
      ? spawn(process.env.ComSpec, ["/d", "/s", "/c", "npm run build"], options)
      : spawn("npm", ["run", "build"], options);
  const buildCode = await new Promise((done, reject) => {
    build.once("error", reject);
    build.once("close", done);
  });
  assert.equal(buildCode, 0);

  const appPort = 4386;
  const origin = `http://127.0.0.1:${appPort}`;
  app = spawn(
    process.execPath,
    [
      resolve(appDir, "node_modules/next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    { ...options, detached: process.platform !== "win32" },
  );
  await until(async () => {
    try {
      return (await fetch(`${origin}/ai-saju`)).ok;
    } catch {
      return false;
    }
  }, "Next.js startup");

  mkdirSync(screenshots, { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 360, height: 1200 },
    isMobile: true,
    hasTouch: true,
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const cookie = Buffer.from(
    JSON.stringify({
      ids: cases.map(({ id }) => id),
      exp: now + 86_400_000,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", accessKey)
    .update(cookie)
    .digest("base64url");
  await context.addCookies([
    { url: origin, name: "saju_access", value: `${cookie}.${signature}` },
  ]);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const capture = (locator, sample, part) =>
    locator.screenshot({
      path: resolve(screenshots, `${sample.slug}-${part}.png`),
    });
  for (const sample of cases) {
    await page.goto(`${origin}/ai-saju/report/${sample.id}`);
    const overview = page.getByRole("region", { name: "한눈에 보기" });
    await overview.waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
    const links = overview
      .getByRole("navigation", { name: "목차" })
      .getByRole("link");
    assert.equal(await links.count(), 5);
    assert.equal(await overview.getByText("내 사주 키워드").count(), 1);
    await capture(overview, sample, "overview");

    await links.first().click();
    assert.equal(new URL(page.url()).hash, "#s1");
    const chapter = page.locator("#s1");
    const top = await chapter.evaluate(
      (node) => node.getBoundingClientRect().top,
    );
    assert.ok(top >= 55 && top <= 112, `목차 이동 뒤 장 위치: ${top}px`);
    const details = chapter.locator("details");
    const more = chapter.getByText("다음 주에는 새로 배운 방법을", {
      exact: false,
    });
    assert.equal(await more.isVisible(), false);
    assert.equal(
      await chapter.getByRole("button", { name: "정인", exact: true }).count(),
      1,
    );
    await chapter.getByRole("button", { name: "정인", exact: true }).click();
    await chapter
      .getByText("경험자의 도움을 받아 차근차근 배우는 힘")
      .waitFor();
    await chapter.getByRole("button", { name: "정인", exact: true }).click();
    await details.getByText("더 읽기").click();
    await more.waitFor({ state: "visible" });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
    await details.getByText("접기").click();
    await more.waitFor({ state: "hidden" });
    await capture(chapter, sample, "chapter");

    const flow = page.getByRole("heading", { name: sample.flow }).locator("..");
    if (sample.slug === "newyear") {
      const scroller = flow.getByRole("region");
      assert.ok(
        await scroller.evaluate((node) => node.scrollWidth > node.clientWidth),
      );
      assert.equal(await scroller.getByRole("listitem").count(), 12);
      assert.ok(
        await scroller.evaluate((node) => {
          node.scrollLeft = node.scrollWidth;
          const scrolled = node.scrollLeft > 0;
          node.scrollLeft = 0;
          return scrolled;
        }),
      );
    } else {
      assert.equal(await flow.getByRole("listitem").count(), 10);
      assert.equal(await flow.locator('[aria-current="true"]').count(), 1);
    }
    await capture(flow, sample, "flow");
    assert.deepEqual(pageErrors, []);
    console.log(`360px Chrome 확인 · ${sample.slug}`);
  }
} finally {
  await browser?.close();
  stop(app);
  if (fixture.listening) await new Promise((done) => fixture.close(done));
}
