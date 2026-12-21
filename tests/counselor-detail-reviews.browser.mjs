// Isolated HTTP fixture only. No real Supabase rows or credentials.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { runNextBuild } from "./next-build.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  browser,
  bypassPublicCache,
  delay,
  server,
  stop,
  until,
} from "./notices-browser-tools.mjs";

const counselorId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const productId = "33333333-3333-4333-8333-333333333333";
const hiddenBody = "숨긴 상담 후기입니다.";
const otherBody = "다른 상담사 후기입니다.";
const newestBody =
  "가장 최근 공개 후기입니다. 좁은 화면에서도 줄이 자연스럽게 바뀌는지 확인합니다.";
const secondBody = "둘째로 최근인 공개 후기입니다.";
const thirdBody = "셋째 공개 후기입니다.";
const fourthBody = "넷째 공개 후기는 목록에 남지만 상세에는 세 개만 보여요.";
const fifthBody = "다섯째 공개 후기는 상세 미리보기에서 빠져요.";
const emptyMessage = "아직 후기가 없어요. 상담이 끝나면 후기를 남길 수 있어요.";

const published = [
  ["review-1", newestBody, "2026-11-28T00:00:00.000Z"],
  ["review-2", secondBody, "2026-11-27T00:00:00.000Z"],
  ["review-3", thirdBody, "2026-11-26T00:00:00.000Z"],
  ["review-4", fourthBody, "2026-11-25T00:00:00.000Z"],
  ["review-5", fifthBody, "2026-11-24T00:00:00.000Z"],
];

function review(id, body, createdAt, options = {}) {
  return {
    id,
    counselor_id: options.counselorId ?? counselorId,
    product_id: null,
    author_name_masked: "홍*동",
    rating: 5,
    body,
    is_published: options.published ?? true,
    created_at: createdAt,
    updated_at: createdAt,
    counselor: { name: options.counselorId ? "상담사 B" : "상담사 A" },
    product: null,
  };
}

let mode = "none";
const issues = [];
const outDir = join("tmp", "counselor-reviews");
mkdirSync(outDir, { recursive: true });

function rowsForMode() {
  const hidden = review(
    "review-hidden",
    hiddenBody,
    "2026-11-30T00:00:00.000Z",
    {
      published: false,
    },
  );
  const other = review("review-other", otherBody, "2026-11-29T00:00:00.000Z", {
    counselorId: otherId,
  });
  const count = mode === "five" ? 5 : mode === "two" ? 2 : 0;
  return [
    hidden,
    other,
    ...published
      .slice(0, count)
      .map(([id, body, createdAt]) => review(id, body, createdAt)),
  ];
}

const fixture = createServer((request, response) => {
  const url = new URL(request.url, "http://fixture.invalid");
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader("Access-Control-Expose-Headers", "Content-Range");
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === "/fixture-control") {
    mode = url.searchParams.get("reviews") || "none";
    response.end(JSON.stringify({ mode }));
    return;
  }
  if (url.pathname.startsWith("/auth/")) {
    response.writeHead(401);
    response.end(JSON.stringify({ message: "no session" }));
    return;
  }
  const table = url.pathname.split("/").at(-1);
  const object = request.headers.accept?.includes("object+json");
  if (table === "counselors") {
    const slug = url.searchParams.get("slug")?.replace(/^eq\./, "");
    const row = {
      id: counselorId,
      slug: counselorId,
      name: "상담사 A",
      field: "tarot",
      fields: ["tarot"],
      tags: ["더미"],
      careers: ["더미 경력"],
      intro: "더미 소개",
      description: "",
      image_path: null,
      is_recommended: false,
      is_new: false,
      is_active: true,
      approval_status: "approved",
      stores: { name: "더미 매장", slug: "store-a" },
      consult_products: [
        {
          id: productId,
          name: "테스트 상담",
          minutes: 30,
          price: 10000,
        },
      ],
    };
    if (slug && slug !== counselorId) {
      response.end(object ? "null" : "[]");
      return;
    }
    response.end(JSON.stringify(object ? row : [row]));
    return;
  }
  if (table !== "reviews") {
    response.setHeader("Content-Range", "*/0");
    response.end(object ? "null" : "[]");
    return;
  }
  let selected = rowsForMode().filter((row) =>
    [...url.searchParams].every(([key, value]) => {
      if (!value.startsWith("eq.")) return true;
      return String(row[key]) === value.slice("eq.".length);
    }),
  );
  const order = url.searchParams.getAll("order").join(",");
  if (order) {
    selected.sort((left, right) => {
      for (const part of order.split(",")) {
        const [column, direction] = part.split(".");
        if (!column || left[column] === right[column]) continue;
        const compared = left[column] > right[column] ? 1 : -1;
        return direction === "desc" ? -compared : compared;
      }
      return 0;
    });
  }
  const count = selected.length;
  const offset = Number(url.searchParams.get("offset") || 0);
  const limit = Number(url.searchParams.get("limit") || selected.length);
  selected = selected.slice(offset, offset + limit);
  response.setHeader(
    "Content-Range",
    `0-${Math.max(selected.length - 1, 0)}/${count}`,
  );
  const columns = url.searchParams.get("select")?.split(",");
  const result = selected.map((row) =>
    columns
      ? Object.fromEntries(
          columns.map((column) => {
            const key = column.includes(":") ? column.split(":")[0] : column;
            return [key, row[key]];
          }),
        )
      : row,
  );
  response.end(JSON.stringify(object ? (result[0] ?? null) : result));
});

await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const fixtureUrl = `http://127.0.0.1:${fixture.address().port}`;
assert.equal(fixtureUrl.startsWith("http://127.0.0.1:"), true);
const appPort = 4344;
const base = `http://127.0.0.1:${appPort}`;
const env = {
  ...process.env,
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: fixtureUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
};
assert.equal(env.NEXT_PUBLIC_SUPABASE_URL.includes("supabase.co"), false);
let app;
let page;
try {
  const build = await runNextBuild(env);
  assert.equal(build.status, 0, build.stdout + build.stderr);
  app = server(appPort, env);
  await until(async () => {
    try {
      return (await fetch(`${base}/consult/${counselorId}`)).ok;
    } catch {
      return false;
    }
  }, "counselor detail app");
  page = await browser();
  await bypassPublicCache(page, base);
  const go = async (path) => {
    await page.go(`${base}${path}`);
  };
  const setMode = async (next) => {
    const response = await fetch(
      `${fixtureUrl}/fixture-control?reviews=${next}`,
    );
    assert.equal(response.ok, true);
    mode = next;
  };
  const emulate = async ({ width, height, fine }) => {
    await page.call("Emulation.setDeviceMetricsOverride", {
      width,
      height,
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
    await delay(200);
  };
  const screenshot = async (name) => {
    const clip = await page.evaluate(`(() => ({
      width: Math.ceil(document.documentElement.clientWidth),
      height: Math.ceil(Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
      )),
    }))()`);
    const { data } = await page.call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      fromSurface: true,
      clip: { x: 0, y: 0, ...clip, scale: 1 },
    });
    writeFileSync(join(outDir, name), Buffer.from(data, "base64"));
  };
  const read = async () =>
    page.evaluate(`(() => {
      const shell = document.querySelector("[data-app-shell]");
      const text = document.body.innerText;
      const more = [...document.querySelectorAll("a")].find(
        (node) => node.textContent.trim() === "후기 모두 보기",
      );
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        shellWidth: shell ? Math.round(shell.getBoundingClientRect().width) : 0,
        client: document.documentElement.clientWidth,
        cards: document.querySelectorAll("[data-review-card]").length,
        more: more ? more.getAttribute("href") : "",
        empty: text.includes(${JSON.stringify(emptyMessage)}),
        hidden: text.includes(${JSON.stringify(hiddenBody)}),
        other: text.includes(${JSON.stringify(otherBody)}),
        newest: text.includes(${JSON.stringify(newestBody)}),
        second: text.includes(${JSON.stringify(secondBody)}),
        third: text.includes(${JSON.stringify(thirdBody)}),
        fourth: text.includes(${JSON.stringify(fourthBody)}),
        fifth: text.includes(${JSON.stringify(fifthBody)}),
        masked: text.includes("홍*동"),
        placeholder: text.includes("상담 후기는 준비 중이에요."),
      };
    })()`);

  const expectLayout = async (width, fine) => {
    const view = await read();
    assert.equal(view.overflow, false, JSON.stringify(view));
    assert.equal(view.placeholder, false);
    assert.equal(view.hidden, false);
    assert.equal(view.other, false);
    assert.equal(view.shellWidth, fine ? view.client : width);
    return view;
  };

  for (const [name, width, height, fine] of [
    ["360", 360, 844, false],
    ["pc1440", 1440, 900, true],
  ]) {
    await emulate({ width, height, fine });
    await setMode("none");
    await go(`/consult/${counselorId}`);
    await until(
      () =>
        page.evaluate(
          `document.body.innerText.includes(${JSON.stringify(emptyMessage)})`,
        ),
      "empty reviews",
    );
    const empty = await expectLayout(width, fine);
    assert.equal(empty.empty, true);
    assert.equal(empty.cards, 0);
    assert.equal(empty.more, "");
    assert.equal(empty.newest, false);
    await screenshot(`empty-${name}.png`);

    await setMode("two");
    await go(`/consult/${counselorId}`);
    await until(
      () =>
        page.evaluate(
          `document.body.innerText.includes(${JSON.stringify(secondBody)})`,
        ),
      "two reviews",
    );
    const two = await expectLayout(width, fine);
    assert.equal(two.cards, 2);
    assert.equal(two.newest, true);
    assert.equal(two.second, true);
    assert.equal(two.third, false);
    assert.equal(two.more, "");
    assert.equal(two.masked, true);
    assert.equal(two.empty, false);
    await screenshot(`two-${name}.png`);

    await setMode("five");
    await go(`/consult/${counselorId}`);
    await until(
      () => page.evaluate(`document.body.innerText.includes("후기 모두 보기")`),
      "five reviews",
    );
    const five = await expectLayout(width, fine);
    assert.equal(five.cards, 3);
    assert.equal(five.newest, true);
    assert.equal(five.second, true);
    assert.equal(five.third, true);
    assert.equal(five.fourth, false);
    assert.equal(five.fifth, false);
    assert.equal(five.more, `/reviews?counselor=${counselorId}`);
    assert.equal(five.masked, true);
    await screenshot(`five-${name}.png`);
  }

  await page.evaluate(`(() => {
    const link = [...document.querySelectorAll("a")].find(
      (node) => node.textContent.trim() === "후기 모두 보기",
    );
    link.click();
    return true;
  })()`);
  await until(
    () =>
      page.evaluate(
        `location.pathname === "/reviews" && location.search.includes(${JSON.stringify(`counselor=${counselorId}`)})`,
      ),
    "filtered reviews",
  );
  await until(
    () =>
      page.evaluate(
        `document.body.innerText.includes("선택한 상담사의 공개 후기만 보여 드려요.") && [...document.querySelectorAll("[data-review-card]")].filter((node) => node.checkVisibility()).length === 5`,
      ),
    "all counselor reviews",
  );
  const filtered = await read();
  assert.equal(filtered.hidden, false);
  assert.equal(filtered.other, false);
  assert.equal(filtered.fourth, true);
  assert.equal(filtered.fifth, true);
  assert.equal(filtered.masked, true);
  assert.deepEqual(issues, []);
  console.log("PASS counselor detail reviews 360/PC 560", outDir);
} finally {
  try {
    await page?.close();
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("EPERM"))
      throw error;
  } finally {
    stop(app);
    fixture.closeAllConnections();
    await new Promise((resolve) => fixture.close(resolve));
  }
}
