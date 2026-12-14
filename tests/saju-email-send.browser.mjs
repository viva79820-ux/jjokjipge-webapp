import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stop, until } from "./notices-browser-tools.mjs";

const [, , appPath, playwrightPath] = process.argv;
const appDir = resolve(appPath);
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(playwrightPath));
const orderId = "30000000-0000-4000-8000-000000000002";
const productId = "30000000-0000-4000-8000-000000000012";
const accessKey = "fixture-saju-access-secret-32chars";
const port = 4414;
const origin = `http://127.0.0.1:${port}`;
const now = Date.now();
const toc = [
  "기질과 강점",
  "직업·사업",
  "재물과 소비",
  "계약·문서",
  "올해 흐름과 실천 조언",
];
const product = {
  id: productId,
  slug: "traditional-saju",
  name: "정통 종합사주",
  character_key: "dosa",
  summary: "타고난 기질을 살펴요.",
  list_price: 20000,
  price: 10000,
  toc,
  sort_order: 1,
};
const order = {
  id: orderId,
  order_no: "A-20261210-0001",
  product_name: "정통 종합사주",
  target_year: 2026,
  customer_name: "모의 주문",
  gender: "female",
  birth_input: {
    calendar: "solar",
    year: 1990,
    month: 5,
    day: 13,
    hour: null,
    minute: null,
  },
  chart: {
    year: { stem: "庚", branch: "午" },
    month: { stem: "辛", branch: "巳" },
    day: { stem: "辛", branch: "巳" },
    hour: null,
    elements: { wood: 0, fire: 3, earth: 0, metal: 3, water: 0 },
  },
  personal_purged_at: null,
  payment_method: "portone_test",
  payment_status: "paid",
  report_status: "ready",
  paid_at: new Date(now).toISOString(),
  expires_at: new Date(now + 86_400_000).toISOString(),
  product_id: productId,
  user_id: null,
};
const report = {
  content: {
    title: "정통 종합사주",
    headline: "할 일의 순서를 정하면 내 속도가 보입니다.",
    summary:
      "힘을 한곳에 모을 때 일이 풀리기 쉽습니다. 오늘 할 일 하나부터 골라 보세요.",
    closing: "오늘 한 발이면 충분합니다.",
    sections: toc.map((heading) => ({
      heading,
      body: "손에 잡히는 일부터 시작해 보세요.",
      highlight: "손에 잡히는 일",
      question: "어디부터 시작하면 좋을까요?",
      answer: "오늘 끝낼 수 있는 일 하나를 골라 보세요.",
    })),
    months: [],
    quarters: [],
  },
};

function filterValue(params, name) {
  const value = params.get(name);
  return value?.startsWith("eq.") ? value.slice(3) : value;
}

function send(response, status, body) {
  const rows = Array.isArray(body) ? body.length : 0;
  response.writeHead(status, {
    "content-type": "application/json",
    "content-range": rows ? `0-${rows - 1}/${rows}` : "*/0",
  });
  response.end(JSON.stringify(body));
}

const fixture = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (!url.pathname.startsWith("/rest/v1/")) {
    send(response, 401, { message: "Unauthorized" });
    return;
  }
  const table = url.pathname.split("/").at(-1);
  const object = request.headers.accept?.includes("vnd.pgrst.object");
  const id = filterValue(url.searchParams, "id");
  const slug = filterValue(url.searchParams, "slug");
  const reportOrderId = filterValue(url.searchParams, "order_id");
  let row = null;
  if (
    table === "saju_products" &&
    (slug === "traditional-saju" || id === productId)
  ) {
    row = product;
  }
  if (table === "saju_orders" && id === orderId) row = order;
  if (table === "saju_reports" && reportOrderId === orderId) row = report;
  if (object) {
    send(response, 200, row);
    return;
  }
  send(response, 200, row ? [row] : []);
});

function accessCookie() {
  const body = Buffer.from(
    JSON.stringify({ ids: [orderId], exp: now + 86_400_000 }),
  ).toString("base64url");
  const signature = createHmac("sha256", accessKey)
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

async function noHorizontalScroll(page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(extra <= 0, `가로로 ${extra}px 넘칩니다.`);
}

const consentLabel = "[필수] 이메일 발송을 위한 개인정보 수집·이용에 동의해요";

async function expands(page, triggerName, purpose) {
  const trigger = page.getByRole("button", { name: triggerName, exact: true });
  await trigger.scrollIntoViewIfNeeded();
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.equal(await page.getByRole("textbox", { name: "이메일" }).count(), 0);
  await trigger.click();
  const email = page.getByRole("textbox", { name: "이메일" });
  const consent = page.getByRole("checkbox", { name: consentLabel });
  await email.waitFor();
  await consent.waitFor();
  const notice = page.locator("p.text-muted").filter({
    hasText: `목적: ${purpose}`,
  });
  await notice.waitFor();
  const text = await notice.innerText();
  assert.match(text, /항목: 이메일 주소/);
  assert.match(
    text,
    /보유 기간: 발송 뒤 바로 파기\. 남용 방지를 위해 복원할 수 없게 바꾼 값만 24시간 보관/,
  );
  assert.match(
    text,
    /동의하지 않으면 메일은 받을 수 없지만, 화면에서는 그대로 볼 수 있어요\./,
  );
  assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  assert.equal(await page.getByRole("button", { name: "보내기" }).count(), 1);
  await noHorizontalScroll(page);
}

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
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
  SAJU_ACCESS_SECRET: accessKey,
  RESEND_API_KEY: "",
  AI_SAJU_ENABLED: "1",
  AI_PROVIDER: "mock",
};

let app;
let browser;
let logs = "";
try {
  await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
  env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${fixture.address().port}`;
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
    {
      cwd: appDir,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const keep = (chunk) => {
    logs = (logs + chunk).slice(-4000);
  };
  app.stdout.on("data", keep);
  app.stderr.on("data", keep);
  await until(
    async () => {
      try {
        return (await fetch(`${origin}/ai-saju`)).ok;
      } catch {
        return false;
      }
    },
    "Next.js startup",
    180000,
  );

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 360, height: 900 },
    isMobile: true,
    hasTouch: true,
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.addCookies([
    {
      url: origin,
      name: "saju_access",
      value: accessCookie(),
    },
  ]);
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.setDefaultNavigationTimeout(120000);

  await page.goto(`${origin}/ai-saju/report/${orderId}`);
  await page.getByRole("region", { name: "한눈에 보기" }).waitFor();
  await expands(page, "이메일로 결과지 받기", "요청하신 결과지 안내 메일 발송");

  await page.goto(`${origin}/ai-saju/start/traditional-saju`);
  await page.getByRole("combobox", { name: "년" }).selectOption("1990");
  await page.getByRole("combobox", { name: "월" }).selectOption("5");
  await page.getByRole("combobox", { name: "일" }).selectOption("13");
  await page.getByRole("combobox", { name: "시" }).selectOption("14");
  await page.getByRole("combobox", { name: "분" }).selectOption("41");
  await page.getByText("여성", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "(필수) 개인정보 수집·이용 동의" })
    .check();
  const previewButton = page.getByRole("button", { name: "무료 풀이 보기" });
  await previewButton.waitFor();
  // 하단 고정 막대는 앱 틀의 transform 때문에 Playwright 좌표가 화면 밖으로 잡힌다.
  await previewButton.evaluate((button) => button.click());
  await page.getByRole("button", { name: "무료 풀이 이메일로 받기" }).waitFor();
  await expands(
    page,
    "무료 풀이 이메일로 받기",
    "요청하신 무료 풀이 메일 발송",
  );
  console.log("SAJU_EMAIL_SEND_BROWSER_OK");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  stop(app);
  fixture.close();
  execFileSync("git", ["checkout", "--", "AGENTS.md"], {
    cwd: appDir,
    stdio: "ignore",
  });
}
