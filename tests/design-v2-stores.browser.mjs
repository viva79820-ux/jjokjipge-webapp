// 매장 화면 전용 격리 검사. 실제 Supabase와 전화 발신은 쓰지 않는다. 포트 4333.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser, delay, stop, until } from "./notices-browser-tools.mjs";

const outDir = join("tmp", "design-v2-stores");
mkdirSync(outDir, { recursive: true });
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const dbPhoto = "stores/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png";
const brokenPhoto = "stores/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.png";
const longName = `긴매장${"가".repeat(40)}`;
const longAddress = `대구광역시 중구 동성로 테스트길 ${"나".repeat(40)}`;
const stores = [
  {
    id: "00000000-0000-4000-8000-000000000007",
    slug: "store-hidden",
    name: "숨긴매장",
    description: "비공개",
    address: "숨김 주소",
    hours: "비공개 시간",
    phone: "053-000-9999",
    image_path: dbPhoto,
    sort_order: -1,
    is_active: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000006",
    slug: "store-ambiguous",
    name: "1·2호점",
    description: "",
    address: "",
    hours: "",
    phone: "",
    image_path: null,
    sort_order: 5,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000005",
    slug: "store-placeholder",
    name: "주소확인매장",
    description: "",
    address: "[상세 주소 확인 필요]",
    hours: "",
    phone: "",
    image_path: null,
    sort_order: 4,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000004",
    slug: "store-long",
    name: longName,
    description: "긴 소개",
    address: longAddress,
    hours: "오전 10시\n오후 8시",
    phone: "010-1111-2222",
    image_path: brokenPhoto,
    sort_order: 3,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    slug: "store-local",
    name: "동성로 2호점",
    description: "로컬 외관",
    address: "대구 중구 동성로 2길 20",
    hours: "매일 12:00~20:00",
    phone: "053-000-2222",
    image_path: null,
    sort_order: 2,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    slug: "store-photo",
    name: "사진우선 1호점",
    description: "관리자 사진",
    address: "대구 중구 동성로 1길 10",
    hours: "월~금 11:00~21:00",
    phone: "053-000-1111",
    image_path: dbPhoto,
    sort_order: 1,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "store-first",
    name: "먼저 나오는 매장",
    description: "첫째 줄\n둘째 줄",
    address: "",
    hours: "",
    phone: "",
    image_path: null,
    sort_order: 0,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000008",
    slug: "store-joint",
    name: "쪽집게천사 사주타로1,2호점",
    description: "",
    address: "대구광역시 중구 동성로3길 39 1층 (지번: 삼덕동1가 17-15)",
    hours: "",
    phone: "0507-1498-0232",
    image_path: null,
    sort_order: 6,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000009",
    slug: "store-third",
    name: "쪽집게 사주타로 천사3호점",
    description: "",
    address: "대구광역시 중구 동성로3길 38 (지번: 삼덕동1가 28-26)",
    hours: "",
    phone: "010-5936-9559",
    image_path: null,
    sort_order: 7,
    is_active: true,
  },
  {
    id: "00000000-0000-4000-8000-00000000000a",
    slug: "store-joint-db",
    name: "쪽집게천사 사주타로1,2호점",
    description: "대표 사진",
    address: "대구광역시 중구 동성로3길 39 1층",
    hours: "",
    phone: "0507-1498-0232",
    image_path: dbPhoto,
    sort_order: 8,
    is_active: true,
  },
];
const counselor = (slug, name, storeSlug, extra = {}) => ({
  slug,
  name,
  field: "saju",
  fields: ["saju"],
  tags: ["사주"],
  careers: [],
  intro: "",
  description: "",
  image_path: null,
  is_recommended: false,
  is_new: false,
  is_active: true,
  approval_status: "approved",
  sort_order: 1,
  stores: { name: storeSlug, slug: storeSlug },
  consult_products: [],
  ...extra,
});
const counselors = [
  counselor("counselor-one", "상담사 하나", "store-photo"),
  counselor("counselor-two", "상담사 둘", "store-local", { sort_order: 2 }),
  counselor("counselor-hidden", "숨은상담사", "store-hidden"),
  counselor("counselor-pending", "대기상담사", "store-photo", {
    approval_status: "pending",
  }),
  counselor("counselor-inactive", "비활성상담사", "store-photo", {
    is_active: false,
  }),
];
const calls = [];
let mode = "ready";
const json = (res, body, status = 200) => {
  res.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
const sortRows = (rows, orderValue) => {
  if (!orderValue) return rows;
  const keys = orderValue.split(",").map((part) => {
    const [key, direction] = part.split(".");
    return { key, direction };
  });
  return [...rows].sort((a, b) => {
    for (const { key, direction } of keys) {
      if (a[key] === b[key]) continue;
      if (a[key] > b[key]) return direction === "desc" ? -1 : 1;
      return direction === "desc" ? 1 : -1;
    }
    return 0;
  });
};
const applyEq = (rows, params) =>
  rows.filter((row) => {
    for (const [key, value] of params.entries()) {
      if (!String(value).startsWith("eq.")) continue;
      if (String(row[key]) !== String(value).slice(3)) return false;
    }
    return true;
  });
const fixture = createServer(async (req, res) => {
  const url = new URL(req.url, "http://fixture.invalid");
  calls.push(`${req.method} ${url.pathname}${url.search}`);
  if (req.method === "OPTIONS") {
    json(res, undefined, 204);
    return;
  }
  if (url.pathname === "/control") {
    mode = JSON.parse(await readBody(req)).mode;
    json(res, { mode });
    return;
  }
  req.resume();
  if (url.pathname.startsWith("/auth/")) {
    json(res, { message: "no session" }, 401);
    return;
  }
  if (url.pathname.includes("/storage/")) {
    if (url.pathname.endsWith(dbPhoto)) {
      res.writeHead(200, {
        "content-type": "image/png",
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      });
      res.end(png);
      return;
    }
    json(res, { message: "missing" }, 404);
    return;
  }
  const table = url.pathname.split("/").at(-1);
  const object = req.headers.accept?.includes("object+json");
  if (table === "stores") {
    if (mode === "stores-error") {
      json(res, { message: "fixture failure", code: "XX000" }, 500);
      return;
    }
    if (mode === "empty") {
      json(res, []);
      return;
    }
    const visible =
      mode === "drop-photo"
        ? stores.filter((row) => row.slug !== "store-photo")
        : stores;
    const selected = sortRows(
      applyEq(visible, url.searchParams),
      url.searchParams.get("order"),
    );
    json(res, selected);
    return;
  }
  if (table === "counselors") {
    if (mode === "counselors-error") {
      json(res, { message: "fixture failure", code: "XX000" }, 500);
      return;
    }
    const selected = sortRows(
      applyEq(counselors, url.searchParams),
      url.searchParams.get("order"),
    );
    json(res, object ? selected[0] || null : selected);
    return;
  }
  json(res, object ? null : []);
});
await new Promise((done) => fixture.listen(0, "127.0.0.1", done));
const fakeUrl = `http://127.0.0.1:${fixture.address().port}`;
const port = 4333;
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: fakeUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
  SUPABASE_SECRET_KEY: "fixture-server-key",
};
let app;
let chrome;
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
    { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  app.stdout.on("data", () => {});
  app.stderr.on("data", () => {});
  await until(
    async () => {
      try {
        return (await fetch(base)).ok;
      } catch {
        return false;
      }
    },
    "dev server",
    120000,
  );
  chrome = await browser();
  const evaluate = (expression) => chrome.evaluate(expression);
  const go = async (path) => {
    await chrome.go(`${base}${path}`);
  };
  const shot = async (name, full = false) => {
    const { data } = await chrome.call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: full,
    });
    writeFileSync(join(outDir, name), Buffer.from(data, "base64"));
  };
  const emulate = async ({ width, height, fine }) => {
    await chrome.call("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: !fine,
    });
    await chrome.call("Emulation.setTouchEmulationEnabled", {
      enabled: !fine,
      maxTouchPoints: fine ? 1 : 5,
    });
    await chrome.call("Emulation.setEmulatedMedia", {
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
  const setMode = async (next) => {
    const response = await fetch(`${fakeUrl}/control`, {
      method: "POST",
      body: JSON.stringify({ mode: next }),
    });
    assert.equal(response.ok, true);
  };
  const slugs = () =>
    evaluate(
      `[...document.querySelectorAll("[data-store-slug]")].map((node) => node.getAttribute("data-store-slug"))`,
    );
  const card = (slug) =>
    `document.querySelector('[data-store-slug="${slug}"]')`;
  const inside = (slug, selector) =>
    `document.querySelector('[data-store-slug="${slug}"] ${selector}')`;
  const dataCalls = () =>
    calls.filter(
      (item) => item.includes("/stores?") || item.includes("/counselors?"),
    ).length;
  const selectStore = async (slug) => {
    const before = dataCalls();
    await evaluate(
      `document.querySelector('[data-store-slug="${slug}"] [data-store-select="${slug}"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "${slug}"`,
        ),
      `select ${slug}`,
    );
    await delay(400);
    assert.equal(dataCalls(), before, `refetch ${slug}`);
    assert.equal(await evaluate(`location.pathname`), "/stores");
    assert.equal(
      await evaluate(`new URL(location.href).searchParams.get("store")`),
      slug,
    );
    assert.equal(await evaluate(`location.hash`), `#store-${slug}`);
    assert.equal(
      await evaluate(`document.body.innerText.includes("먼저 나오는 매장")`),
      true,
    );
    assert.equal(
      await evaluate(
        `document.querySelector('[data-store-slug="${slug}"] [data-store-select]').getAttribute("aria-expanded")`,
      ),
      "true",
    );
  };

  await emulate({ width: 390, height: 844, fine: false });
  await go("/stores");
  await until(
    () => evaluate(`document.body.innerText.includes("먼저 나오는 매장")`),
    "stores",
  );
  assert.deepEqual(await slugs(), [
    "store-first",
    "store-photo",
    "store-local",
    "store-long",
    "store-placeholder",
    "store-ambiguous",
    "store-joint",
    "store-third",
    "store-joint-db",
  ]);
  assert.equal(
    await evaluate(`(() => {
      const hidden = (selector) => {
        const node = document.querySelector(selector);
        return !(node instanceof HTMLElement && node.checkVisibility());
      };
      return hidden("[data-store-gallery]") && hidden("[data-price-key]") && hidden("[data-selected-store]");
    })()`),
    true,
  );
  assert.equal(
    await evaluate(
      `document.body.innerText.includes("매장을 선택하면 사진과 참고 가격을 볼 수 있어요")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const buttons = [...document.querySelectorAll("[data-store-select]")].filter((node) => node.checkVisibility());
      return buttons.length > 0 && buttons.every((node) => node.getAttribute("aria-expanded") === "false" && node.getAttribute("aria-controls") === "store-detail" && node.querySelector("a") === null && node.closest("a") === null);
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`document.querySelectorAll("#store-prices").length`),
    1,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("숨긴매장")`),
    false,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("대기상담사")`),
    false,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("비활성상담사")`),
    false,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("숨은상담사")`),
    false,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("새벽 2시")`),
    false,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("화요일 휴무")`),
    false,
  );
  assert.equal(
    calls.some(
      (item) => item.includes("/stores?") && item.includes("is_active=eq.true"),
    ),
    true,
  );
  assert.equal(
    calls.some(
      (item) =>
        item.includes("/counselors?") &&
        item.includes("approval_status=eq.approved") &&
        item.includes("is_active=eq.true"),
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `${card("store-first")}.innerText.includes("첫째 줄") && ${card("store-first")}.innerText.includes("둘째 줄")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `${card("store-long")}.innerText.includes("오전 10시") && ${card("store-long")}.innerText.includes("오후 8시") && ${card("store-long")}.innerText.includes(${JSON.stringify(longName)}) && ${card("store-long")}.innerText.includes(${JSON.stringify(longAddress)})`,
    ),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const photo = ${card("store-photo")};
      const local = ${card("store-local")};
      return photo.innerText.includes("상담사 하나") && !photo.innerText.includes("상담사 둘") && local.innerText.includes("상담사 둘") && !local.innerText.includes("상담사 하나");
    })()`),
    true,
  );
  assert.equal(
    await evaluate(
      `${inside("store-photo", 'a[href="/consult/counselor-one"]')} !== null`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `${inside("store-photo", 'a[href^="tel:"]')}.getAttribute("href")`,
    ),
    "tel:0530001111",
  );
  assert.equal(
    await evaluate(
      `${inside("store-local", 'a[href^="tel:"]')}.getAttribute("href")`,
    ),
    "tel:0530002222",
  );
  assert.equal(
    await evaluate(
      `${inside("store-first", 'a[href^="tel:"]')}.getAttribute("href")`,
    ),
    "tel:0507-1498-0232",
  );
  const photoAddress = "대구 중구 동성로 1길 10";
  const localAddress = "대구 중구 동성로 2길 20";
  assert.equal(
    await evaluate(
      `${inside("store-photo", 'a[href*="map.naver.com"]')}.getAttribute("href")`,
    ),
    `https://map.naver.com/p/search/${encodeURIComponent(photoAddress)}`,
  );
  assert.equal(
    await evaluate(`(() => {
      const link = ${card("store-local")}.querySelector('a[href*="map.naver.com"]');
      return link.getAttribute("target") + "|" + link.getAttribute("rel") + "|" + link.getAttribute("href");
    })()`),
    `_blank|noopener noreferrer|https://map.naver.com/p/search/${encodeURIComponent(localAddress)}`,
  );
  assert.equal(
    await evaluate(
      `${inside("store-long", 'a[href*="map.naver.com"]')}.getAttribute("href")`,
    ),
    `https://map.naver.com/p/search/${encodeURIComponent(longAddress)}`,
  );
  assert.equal(
    await evaluate(
      `${inside("store-first", 'a[href*="map.naver.com"]')} === null && ${inside("store-placeholder", 'a[href*="map.naver.com"]')} === null && ${inside("store-ambiguous", 'a[href*="map.naver.com"]')} === null`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `${card("store-placeholder")}.innerText.includes("[상세 주소 확인 필요]")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(`${card("store-first")}.getAttribute("data-photo-source")`),
    "empty",
  );
  assert.equal(
    await evaluate(
      `${card("store-ambiguous")}.getAttribute("data-photo-source")`,
    ),
    "empty",
  );
  assert.equal(
    await evaluate(`${card("store-photo")}.getAttribute("data-photo-source")`),
    "db",
  );
  assert.equal(
    await evaluate(`${card("store-local")}.getAttribute("data-photo-source")`),
    "local",
  );
  const jointAddress =
    "대구광역시 중구 동성로3길 39 1층 (지번: 삼덕동1가 17-15)";
  const thirdAddress = "대구광역시 중구 동성로3길 38 (지번: 삼덕동1가 28-26)";
  assert.equal(
    await evaluate(`${card("store-joint")}.getAttribute("data-photo-source")`),
    "joint",
  );
  assert.equal(
    await evaluate(`${card("store-third")}.getAttribute("data-photo-source")`),
    "empty",
  );
  assert.equal(
    await evaluate(
      `${card("store-joint-db")}.getAttribute("data-photo-source")`,
    ),
    "db",
  );
  assert.equal(
    await evaluate(
      `${inside("store-joint", 'a[href^="tel:"]')}.getAttribute("href")`,
    ),
    "tel:050714980232",
  );
  assert.equal(
    await evaluate(
      `${inside("store-third", 'a[href^="tel:"]')}.getAttribute("href")`,
    ),
    "tel:01059369559",
  );
  assert.equal(
    await evaluate(
      `${inside("store-joint", 'a[href*="map.naver.com"]')}.getAttribute("href")`,
    ),
    `https://map.naver.com/p/search/${encodeURIComponent(jointAddress)}`,
  );
  assert.equal(
    await evaluate(
      `${inside("store-third", 'a[href*="map.naver.com"]')}.getAttribute("href")`,
    ),
    `https://map.naver.com/p/search/${encodeURIComponent(thirdAddress)}`,
  );
  assert.equal(
    await evaluate(`(() => {
      const card = ${card("store-joint")};
      const images = [...card.querySelectorAll("[data-store-photo]")].map((img) => img.getAttribute("src"));
      return card.innerText.includes("1호점 외관") && card.innerText.includes("2호점 외관") && images.some((src) => src.includes("store1.jpg")) && images.some((src) => src.includes("store2.jpg"));
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const card = ${card("store-third")};
      return card.innerText.includes("사진 준비 중") && !card.innerText.includes("1호점 외관") && card.querySelector("[data-store-photo]") === null && card.querySelector('[aria-label="매장 사진 자리"]') !== null;
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const card = ${card("store-joint-db")};
      const images = [...card.querySelectorAll("[data-store-photo]")].filter((img) => img.checkVisibility());
      return images.length === 1 && !images[0].src.includes("store1.jpg") && !images[0].src.includes("store2.jpg") && !card.innerText.includes("1호점 외관");
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const link = ${card("store-joint")}.querySelector('a[href^="tel:"]');
      link.addEventListener("click", (event) => event.preventDefault(), { once: true });
      link.click();
      const selected = [...document.querySelectorAll("[data-selected-store]")].some((node) => node.checkVisibility());
      return location.search + "|" + !selected;
    })()`),
    "|true",
  );
  assert.equal(
    await evaluate(`(() => {
      const link = ${card("store-third")}.querySelector('a[href*="map.naver.com"]');
      link.addEventListener("click", (event) => event.preventDefault(), { once: true });
      link.click();
      return ![...document.querySelectorAll("[data-selected-store]")].some((node) => node.checkVisibility());
    })()`),
    true,
  );
  const visiblePhotoReady = (slug, predicate) => `(() => {
    const img = [...document.querySelectorAll('[data-store-slug="${slug}"] [data-store-photo]')].find((node) => node.checkVisibility());
    if (!img) return false;
    if (img.naturalWidth === 0 && img.dataset.browserNudge !== "yes") {
      img.dataset.browserNudge = "yes";
      const src = img.currentSrc || img.src;
      img.loading = "eager";
      img.srcset = "";
      img.src = src;
      return false;
    }
    return ${predicate};
  })()`;
  await until(
    () =>
      evaluate(
        visiblePhotoReady(
          "store-photo",
          'img.naturalWidth === 1 && !img.src.includes("store1.jpg")',
        ),
      ),
    "db photo",
  );
  await until(
    () =>
      evaluate(
        visiblePhotoReady(
          "store-local",
          'img.src.includes("store2.jpg") && !img.src.includes("store1.jpg") && img.naturalWidth > 1',
        ),
      ),
    "local exterior",
  );
  assert.equal(
    await evaluate(
      `${inside("store-first", '[aria-label="매장 사진 자리"]')} !== null`,
    ),
    true,
  );
  await until(
    () =>
      evaluate(
        `(() => { const card = ${card("store-long")}; const placeholder = card.querySelector('[aria-label="매장 사진 자리"]'); const visible = [...card.querySelectorAll("[data-store-photo]")].some((node) => node.checkVisibility()); return !!placeholder && placeholder.checkVisibility() && !visible; })()`,
      ),
    "broken photo",
  );
  assert.equal(
    await evaluate(
      `getComputedStyle(${inside("store-photo", "[data-store-photo-frame]")}).height`,
    ),
    "200px",
  );
  await evaluate(`window.scrollTo(0, 640)`);
  await delay(50);
  await selectStore("store-photo");
  const stayed = await evaluate(`window.scrollY`);
  assert.ok(stayed > 200, `scroll jumped ${stayed}`);
  assert.equal(
    await evaluate(
      `[...document.querySelectorAll("[data-store-select]")].filter((node) => node.checkVisibility() && node.getAttribute("aria-expanded") === "true").length`,
    ),
    1,
  );
  assert.equal(
    await evaluate(`(() => {
      const images = [...document.querySelectorAll("[data-store-gallery] img")];
      return images.map((img) => img.alt).join("|");
    })()`),
    "상담 부스|타로 매트|상담사 번호 간판",
  );
  assert.equal(
    await evaluate(`(() => {
      const images = [...document.querySelectorAll("[data-store-gallery] img")];
      return images.every((img) => !img.src.includes("store1") && !img.src.includes("store2")) && document.querySelectorAll("[data-store-gallery] a").length === 0;
    })()`),
    true,
  );
  const thumb = await evaluate(`(() => {
    const box = document.querySelector("[data-store-gallery] .relative").getBoundingClientRect();
    return { width: Math.round(box.width), height: Math.round(box.height) };
  })()`);
  assert.deepEqual(thumb, { width: 240, height: 150 });
  const prices = await evaluate(`(() => {
    const section = document.querySelector("#store-prices");
    const color = getComputedStyle(section.querySelector('[data-price-key="naming"] span:last-child')).color;
    return {
      text: section.innerText,
      links: section.querySelectorAll("a").length,
      naming: !!section.querySelector('[data-price-key="naming"]'),
      color,
    };
  })()`);
  assert.equal(prices.links, 0);
  assert.equal(prices.naming, true);
  assert.equal(prices.color, "rgb(194, 37, 92)");
  assert.equal(prices.text.includes("매장 가격 기준"), true);
  assert.equal(prices.text.includes("1호점 가격판 기준"), true);
  assert.equal(
    prices.text.includes(
      "매장과 상담 내용에 따라 달라질 수 있으니 방문 전 매장에 확인해 주세요.",
    ),
    true,
  );
  assert.equal(
    prices.text.includes("제공된 동성로 1호점 가격판 판독 값"),
    false,
  );
  assert.equal(prices.text.includes("홈과 매장 화면에 보여줄 때는"), false);
  assert.equal(prices.text.includes("참고 가격임을 함께 표시한다"), false);
  assert.equal(prices.text.includes("consult_products"), false);
  assert.equal(prices.text.includes("결제 금액으로 쓰지 않는다"), false);
  assert.equal(prices.text.includes("일반 30,000원"), true);
  assert.equal(prices.text.includes("중고등 20,000원"), true);
  assert.equal(prices.text.includes("5,000원 (일반·중고등)"), true);
  assert.equal(prices.text.includes("1인 10,000원"), true);
  assert.equal(prices.text.includes("커플 15,000원"), true);
  assert.equal(prices.text.includes("작명"), true);
  assert.equal(prices.text.includes("300,000원"), true);
  assert.equal(
    prices.text.includes(
      "매장 방문 상담 참고 가격입니다. 선택한 매장의 확정 요금이 아닙니다.",
    ),
    true,
  );
  assert.equal(prices.text.includes("3호점 확정"), false);
  assert.equal(
    await evaluate(
      `document.body.innerText.includes("매장 내부 참고 사진") && document.body.innerText.includes("공통 소개 사진입니다.")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `document.querySelector("[data-consult-cta]").getAttribute("href")`,
    ),
    "/consult",
  );
  assert.equal(
    await evaluate(`(() => {
      const cards = [...document.querySelectorAll("[data-store-slug]")];
      return cards.every((card) => card.scrollWidth <= card.clientWidth + 1);
    })()`),
    true,
  );

  const drag = async () => {
    await evaluate(
      `document.querySelector("[data-store-gallery]").scrollIntoView({ block: "center" })`,
    );
    await delay(100);
    const before = await evaluate(`(() => {
      const image = document.querySelectorAll("[data-store-gallery] .relative")[2];
      return Math.round(image.getBoundingClientRect().left);
    })()`);
    const point = await evaluate(`(() => {
      const box = document.querySelector("[data-store-gallery]").getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`);
    await chrome.call("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: point.x,
      y: point.y,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    for (const step of [40, 80, 140, 200]) {
      await chrome.call("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: point.x - step,
        y: point.y,
        button: "left",
        buttons: 1,
      });
    }
    await chrome.call("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: point.x - 200,
      y: point.y,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });
    await delay(300);
    const after = await evaluate(`(() => {
      const image = document.querySelectorAll("[data-store-gallery] .relative")[2];
      return {
        left: Math.round(image.getBoundingClientRect().left),
        path: location.pathname,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    })()`);
    assert.equal(after.path, "/stores");
    assert.equal(after.overflow, false);
    assert.ok(after.left < before - 20, JSON.stringify({ before, after }));
  };
  await drag();

  await go("/stores#store-prices");
  await until(
    () => evaluate(`location.hash === "#store-prices"`),
    "price anchor",
  );
  await until(
    () =>
      evaluate(`(() => {
        const section = document.querySelector("#store-prices");
        const header = document.querySelector("[data-site-header]");
        if (!section || !header) return false;
        const top = section.getBoundingClientRect().top;
        const bottom = header.getBoundingClientRect().bottom;
        return top >= bottom - 1 && top <= bottom + 120;
      })()`),
    "price anchor position",
  );
  const anchor = await evaluate(`(() => {
    const section = document.querySelector("#store-prices");
    return {
      top: Math.round(section.getBoundingClientRect().top),
      header: Math.round(document.querySelector("[data-site-header]").getBoundingClientRect().bottom),
      naming: !!section.querySelector('[data-price-key="naming"]'),
      guide: section.innerText.includes("매장을 선택하면 사진과 참고 가격을 볼 수 있어요"),
      ids: document.querySelectorAll("#store-prices").length,
      selected: ![...document.querySelectorAll("[data-selected-store]")].some((node) => node.checkVisibility()),
    };
  })()`);
  assert.equal(anchor.naming, false);
  assert.equal(anchor.guide, true);
  assert.equal(anchor.ids, 1);
  assert.equal(anchor.selected, true);
  assert.ok(
    anchor.top >= anchor.header - 1 && anchor.top <= anchor.header + 120,
    JSON.stringify(anchor),
  );
  const anchorCalls = dataCalls();
  await evaluate(
    `document.querySelector('#store-prices [data-store-select="store-local"]').click()`,
  );
  await until(
    () =>
      evaluate(
        `document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-local" && !!document.querySelector('#store-prices [data-price-key="naming"]') && document.querySelectorAll("#store-prices").length === 1`,
      ),
    "anchor select",
  );
  await delay(400);
  assert.equal(dataCalls(), anchorCalls);
  assert.equal(
    await evaluate(
      `location.hash === "#store-store-local" && new URL(location.href).searchParams.get("store") === "store-local"`,
    ),
    true,
  );
  await until(
    () =>
      evaluate(`(() => {
        const target = document.getElementById("store-store-local");
        const header = document.querySelector("[data-site-header]");
        if (!target || !header) return false;
        const top = target.getBoundingClientRect().top;
        const bottom = header.getBoundingClientRect().bottom;
        return top >= bottom - 1 && top <= bottom + 120 && !!target.querySelector("[data-store-gallery]") && !!target.querySelector('[data-price-key="naming"]');
      })()`),
    "selected store scroll",
  );
  await shot("anchor-390.png", true);

  await selectStore("store-third");
  assert.equal(
    await evaluate(`(() => {
      const detail = document.querySelector("[data-selected-store]");
      const prices = document.querySelector("#store-prices").innerText;
      return detail.getAttribute("data-selected-store") === "store-third" && detail.innerText.includes("쪽집게 사주타로 천사3호점") && prices.includes("1호점 가격판 기준") && prices.includes("선택한 매장의 확정 요금이 아닙니다.") && !prices.includes("3호점 확정") && document.body.innerText.includes("공통 소개 사진입니다.");
    })()`),
    true,
  );
  await shot("third-390.png", true);
  const historyCalls = dataCalls();
  await evaluate(`history.back()`);
  await until(
    () =>
      evaluate(
        `new URL(location.href).searchParams.get("store") === "store-local" && document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-local"`,
      ),
    "back",
  );
  await delay(400);
  assert.equal(dataCalls(), historyCalls);
  await evaluate(`history.forward()`);
  await until(
    () =>
      evaluate(
        `new URL(location.href).searchParams.get("store") === "store-third" && document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-third"`,
      ),
    "forward",
  );

  await go("/stores#store-store-local");
  await until(
    () =>
      evaluate(`(() => {
        const target = document.getElementById("store-store-local");
        const header = document.querySelector("[data-site-header]");
        if (!target || !header) return false;
        const top = target.getBoundingClientRect().top;
        const bottom = header.getBoundingClientRect().bottom;
        return location.hash === "#store-store-local" && !new URL(location.href).searchParams.get("store") && target.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-local" && !!target.querySelector("[data-store-gallery]") && !!target.querySelector('[data-price-key="naming"]') && top >= bottom - 1 && top <= bottom + 120;
      })()`),
    "direct store hash",
  );

  const describeVisit = `(() => {
    const values = new URL(location.href).searchParams.getAll("store");
    const detail = document.querySelector("[data-selected-store]");
    const cardOf = (slug) => {
      const card = document.querySelector('[data-store-slug="' + slug + '"]');
      const photo = card ? card.querySelector("[data-store-photo]") : null;
      return {
        selected: card ? card.getAttribute("data-selected") : null,
        expanded: card
          ? card.querySelector("[data-store-select]").getAttribute("aria-expanded")
          : null,
        photo: card ? card.getAttribute("data-photo-source") : null,
        src: photo ? photo.src : "",
        visible: card instanceof HTMLElement && card.getClientRects().length > 0,
      };
    };
    const prices = document.querySelector("#store-prices");
    const gallery = document.querySelector("[data-store-gallery]");
    return {
      path: location.pathname,
      values,
      mark: window.__visitMark || null,
      detail: detail ? detail.getAttribute("data-selected-store") : null,
      detailVisible:
        detail instanceof HTMLElement && detail.getClientRects().length > 0,
      detailText: detail ? detail.innerText : "",
      local: cardOf("store-local"),
      third: cardOf("store-third"),
      pricesVisible:
        prices instanceof HTMLElement && prices.getClientRects().length > 0,
      priceText: prices ? prices.innerText : "",
      naming: !!(prices && prices.querySelector('[data-price-key="naming"]')),
      priceCount: document.querySelectorAll("#store-prices").length,
      galleryVisible:
        gallery instanceof HTMLElement && gallery.getClientRects().length > 0,
      gallery: gallery
        ? [...gallery.querySelectorAll("img")].map((img) => img.currentSrc || img.src)
        : [],
    };
  })()`;
  const matchesVisit = (snap, slug) => {
    if (!snap) return false;
    const card = slug === "store-local" ? snap.local : snap.third;
    const other = slug === "store-local" ? snap.third : snap.local;
    const name =
      slug === "store-local" ? "동성로 2호점" : "쪽집게 사주타로 천사3호점";
    const address =
      slug === "store-local"
        ? "대구 중구 동성로 2길 20"
        : "대구광역시 중구 동성로3길 38 (지번: 삼덕동1가 28-26)";
    return (
      snap.path === "/stores" &&
      snap.mark === "stores-restore" &&
      snap.values.length === 1 &&
      snap.values[0] === slug &&
      snap.detail === slug &&
      snap.detailVisible === true &&
      snap.detailText.includes(name) &&
      snap.detailText.includes(address) &&
      card.selected === "true" &&
      card.expanded === "true" &&
      card.visible === true &&
      other.selected === "false" &&
      other.expanded === "false" &&
      snap.local.photo === "local" &&
      snap.local.src.includes("store2.jpg") &&
      !snap.local.src.includes("store1.jpg") &&
      snap.third.photo === "empty" &&
      snap.third.src === "" &&
      snap.pricesVisible === true &&
      snap.naming === true &&
      snap.priceCount === 1 &&
      snap.priceText.includes("1호점 가격판 기준") &&
      snap.priceText.includes("선택한 매장의 확정 요금이 아닙니다.") &&
      !snap.priceText.includes("3호점 확정") &&
      snap.galleryVisible === true &&
      ["interior.jpg", "tarotmat.jpg", "signs.jpg"].every((name) =>
        snap.gallery.some((src) => src.includes(name)),
      )
    );
  };
  const waitVisit = async (slug) => {
    let snap = null;
    const end = Date.now() + 4000;
    while (Date.now() < end) {
      snap = await evaluate(describeVisit);
      if (matchesVisit(snap, slug)) return snap;
      await delay(100);
    }
    return snap;
  };
  await go("/stores?store=store-local");
  await until(
    () =>
      evaluate(
        `new URL(location.href).searchParams.get("store") === "store-local" && document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-local"`,
      ),
    "direct store-local",
  );
  await selectStore("store-third");
  await evaluate(`window.__visitMark = "stores-restore"`);
  await evaluate(`document.querySelector("[data-consult-cta]").click()`);
  await until(
    () =>
      evaluate(
        `location.pathname === "/consult" && window.__visitMark === "stores-restore"`,
      ),
    "consult from stores",
  );
  const consultCalls = dataCalls();
  await evaluate(`history.go(-2)`);
  const restored = await waitVisit("store-local");
  assert.equal(
    matchesVisit(restored, "store-local"),
    true,
    JSON.stringify(restored),
  );
  assert.equal(dataCalls(), consultCalls);
  await evaluate(`history.go(1)`);
  const forwarded = await waitVisit("store-third");
  assert.equal(
    matchesVisit(forwarded, "store-third"),
    true,
    JSON.stringify(forwarded),
  );
  assert.equal(dataCalls(), consultCalls);

  const direct = await (await fetch(`${base}/stores?store=store-local`)).text();
  assert.equal(direct.includes('data-selected-store="store-local"'), true);
  assert.equal(direct.includes('data-price-key="naming"'), true);
  assert.equal(direct.includes("숨긴매장"), false);
  const hidden = await (
    await fetch(`${base}/stores?store=store-hidden`)
  ).text();
  assert.equal(hidden.includes("data-selected-store="), false);
  assert.equal(hidden.includes("숨긴매장"), false);
  assert.equal(
    hidden.includes("선택한 매장을 공개 목록에서 찾을 수 없습니다."),
    true,
  );
  const missing = await (await fetch(`${base}/stores?store=missing`)).text();
  assert.equal(missing.includes("data-selected-store="), false);
  assert.equal(
    missing.includes("선택한 매장을 공개 목록에서 찾을 수 없습니다."),
    true,
  );
  const both = await (
    await fetch(`${base}/stores?store=store-photo&store=store-local`)
  ).text();
  assert.equal(both.includes("data-selected-store="), false);

  await go("/stores?store=store-hidden");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("선택한 매장을 공개 목록에서 찾을 수 없습니다.")`,
      ),
    "hidden selection",
  );
  assert.equal(
    await evaluate(
      `document.querySelector("[data-selected-store]") === null && document.querySelector("[data-store-gallery]") === null && document.querySelector("[data-price-key]") === null && !document.body.innerText.includes("숨긴매장")`,
    ),
    true,
  );
  await go("/stores?store=store-local#store-prices");
  await until(
    () =>
      evaluate(
        `document.querySelector("[data-selected-store]")?.getAttribute("data-selected-store") === "store-local"`,
      ),
    "direct selection",
  );
  await until(
    () =>
      evaluate(`(() => {
        const section = document.querySelector("#store-prices");
        const header = document.querySelector("[data-site-header]");
        if (!section || !header) return false;
        const top = section.getBoundingClientRect().top;
        const bottom = header.getBoundingClientRect().bottom;
        return top >= bottom - 1 && top <= bottom + 120 && !!section.querySelector('[data-price-key="naming"]');
      })()`),
    "direct price anchor",
  );
  const directAnchor = await evaluate(`(() => {
    const section = document.querySelector("#store-prices");
    return {
      top: Math.round(section.getBoundingClientRect().top),
      header: Math.round(
        document.querySelector("[data-site-header]").getBoundingClientRect()
          .bottom,
      ),
      naming: !!section.querySelector('[data-price-key="naming"]'),
    };
  })()`);
  assert.equal(directAnchor.naming, true);
  assert.ok(
    directAnchor.top >= directAnchor.header - 1 &&
      directAnchor.top <= directAnchor.header + 120,
    JSON.stringify(directAnchor),
  );
  await shot("selected-390.png", true);

  await emulate({ width: 390, height: 844, fine: false });
  await go("/stores");
  await until(
    () => evaluate(`!!document.querySelector("[data-store-list]")`),
    "list",
  );
  let focused = null;
  for (let index = 0; index < 40; index += 1) {
    await chrome.call("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await chrome.call("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    focused = await evaluate(`(() => {
      const node = document.activeElement;
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return {
        text: (node.getAttribute("aria-label") || node.textContent || "").trim().slice(0, 40),
        width: box.width,
        height: box.height,
        outline: style.outlineStyle,
      };
    })()`);
    if (
      focused.text.includes("길찾기") &&
      focused.height >= 44 &&
      focused.outline !== "none"
    )
      break;
  }
  assert.ok(focused?.text.includes("길찾기"), JSON.stringify(focused));
  assert.ok(
    focused.height >= 44 && focused.width >= 44,
    JSON.stringify(focused),
  );
  assert.notEqual(focused.outline, "none");

  const viewports = [
    ["phone-360.png", 360, 844, false],
    ["phone-390.png", 390, 844, false],
    ["phone-430.png", 430, 844, false],
    ["tablet-768.png", 768, 1024, false],
    ["tablet-1024.png", 1024, 1366, false],
    ["pc-1280.png", 1280, 900, true],
  ];
  const results = [];
  for (const [name, width, height, fine] of viewports) {
    await emulate({ width, height, fine });
    await go("/stores");
    await until(
      () =>
        evaluate(
          `(() => {
            const gallery = document.querySelector("[data-store-gallery]");
            const visible = gallery instanceof HTMLElement && gallery.checkVisibility();
            return document.body.innerText.includes("매장을 선택하면 사진과 참고 가격을 볼 수 있어요") && visible === ${fine};
          })()`,
        ),
      name,
    );
    assert.equal(
      await evaluate(`document.documentElement.scrollWidth > innerWidth + 1`),
      false,
      name,
    );
    await selectStore("store-first");
    await evaluate("window.scrollTo(0, 0)");
    const measured = await evaluate(`(() => {
      const shell = document.querySelector("[data-app-shell]");
      const bar = document.querySelector("[data-app-bar]");
      const page = document.querySelector("[data-store-page]");
      const pageStyle = getComputedStyle(page);
      const list = document.querySelector("[data-store-list]");
      const columns = getComputedStyle(list).gridTemplateColumns.split(" ").filter(Boolean).length;
      const gallery = document.querySelector("[data-store-gallery]");
      const track = gallery.querySelector(".flex");
      const price = document.querySelector("#store-prices");
      const overflows = (node) => !!node && node.scrollWidth > node.clientWidth + 1;
      return {
        fine: matchMedia("(hover: hover) and (pointer: fine)").matches,
        app: Math.round(shell.getBoundingClientRect().width),
        bar: Math.round(bar.getBoundingClientRect().width),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        columns,
        title: getComputedStyle(document.querySelector("h1")).fontSize,
        body: getComputedStyle(document.body).fontSize,
        galleryWider: track.scrollWidth > gallery.clientWidth + 1,
        paddingLeft: Math.round(parseFloat(pageStyle.paddingLeft)),
        paddingRight: Math.round(parseFloat(pageStyle.paddingRight)),
        content: Math.round(
          page.getBoundingClientRect().width -
            parseFloat(pageStyle.paddingLeft) -
            parseFloat(pageStyle.paddingRight) -
            parseFloat(pageStyle.borderLeftWidth) -
            parseFloat(pageStyle.borderRightWidth),
        ),
        maxWidth: pageStyle.maxWidth,
        inner: document.documentElement.clientWidth,
        cardOverflow: [...document.querySelectorAll("[data-store-slug]")].some(overflows),
        photoOverflow: [...document.querySelectorAll("[data-store-photo-frame]")].some(overflows),
        priceOverflow: overflows(price),
        galleryFrameOverflow: gallery.getBoundingClientRect().right > shell.getBoundingClientRect().right + 1,
      };
    })()`);
    await evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
    await delay(100);
    const stuck = await evaluate(`(() => {
      const header = document.querySelector("[data-site-header]");
      const nav = document.querySelector('nav[aria-label="주요 메뉴"]');
      if (!header || !nav) return null;
      return {
        top: Math.round(header.getBoundingClientRect().top),
        navTop: Math.round(nav.getBoundingClientRect().top),
        position: getComputedStyle(header).position,
        tabScroll: nav.scrollWidth > nav.clientWidth + 1,
        pageScroll: document.documentElement.scrollWidth > innerWidth + 1,
      };
    })()`);
    const covered = await evaluate(`(() => {
      const cta = document.querySelector("[data-consult-cta]");
      const bar = document.querySelector("[data-app-bar]");
      return cta.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 1;
    })()`);
    await evaluate("window.scrollTo(0, 0)");
    await shot(name, true);
    if (name === "phone-390.png") await shot("390-compare.png", true);
    results.push({ name, ...measured, covered, stuck });
    assert.equal(stuck?.pageScroll, false, name);
    if (!fine && width < 768) assert.equal(stuck?.tabScroll, true, name);
    else assert.equal(stuck?.tabScroll, false, name);
    assert.equal(measured.fine, fine, name);
    assert.equal(measured.overflow, false, name);
    assert.equal(measured.body, "15px", name);
    assert.equal(measured.cardOverflow, false, name);
    assert.equal(measured.photoOverflow, false, name);
    assert.equal(measured.priceOverflow, false, name);
    assert.equal(measured.galleryFrameOverflow, false, name);
    if (fine) {
      assert.equal(measured.maxWidth, "1200px", name);
      assert.equal(measured.paddingLeft, 40, name);
      assert.equal(measured.paddingRight, 40, name);
      assert.equal(measured.content, Math.min(1200, measured.inner - 80), name);
      assert.equal(measured.columns, 1, name);
      assert.equal(measured.title, "32px", name);
    } else {
      assert.equal(stuck?.position, "sticky", name);
      assert.equal(stuck?.top, 0, name);
      assert.ok(
        stuck && stuck.navTop >= 56 && stuck.navTop <= 64,
        JSON.stringify(stuck),
      );
      assert.equal(measured.title, "26px", name);
      assert.equal(measured.app, measured.bar, name);
      assert.equal(covered, true, name);
      const expectedPadding = width >= 768 ? 24 : 16;
      assert.equal(measured.paddingLeft, expectedPadding, name);
      assert.equal(measured.paddingRight, expectedPadding, name);
      if (width >= 768) {
        assert.equal(measured.app, width, name);
        assert.equal(measured.columns, 2, name);
      } else {
        assert.equal(measured.app, width, name);
        assert.equal(measured.columns, 1, name);
        assert.equal(measured.galleryWider, true, name);
      }
    }
  }
  await emulate({ width: 1280, height: 900, fine: true });
  await go("/stores?store=store-first");
  await until(
    () => evaluate(`!!document.querySelector("[data-store-gallery]")`),
    "pc gallery",
  );
  const gallery = await evaluate(`(() => {
    const frame = document.querySelector("[data-store-gallery]");
    const images = [...frame.querySelectorAll(".relative")];
    const tops = images.map((node) => Math.round(node.getBoundingClientRect().top));
    const box = frame.getBoundingClientRect();
    return {
      count: images.length,
      sameRow: tops.every((top) => Math.abs(top - tops[0]) <= 2),
      inside: images.every((node) => {
        const rect = node.getBoundingClientRect();
        return rect.left >= box.left - 1 && rect.right <= box.right + 1;
      }),
    };
  })()`);
  assert.equal(gallery.count, 3);
  assert.equal(gallery.sameRow, true);
  assert.equal(gallery.inside, true);

  await evaluate(`document.querySelector("[data-consult-cta]").click()`);
  await until(
    () => evaluate(`location.pathname === "/consult"`),
    "consult link",
  );
  await go("/stores");
  await until(
    () =>
      evaluate(`!!document.querySelector('a[href="/consult/counselor-one"]')`),
    "back",
  );
  await evaluate(
    `document.querySelector('a[href="/consult/counselor-one"]').click()`,
  );
  await until(
    () => evaluate(`location.pathname === "/consult/counselor-one"`),
    "counselor detail",
  );

  await emulate({ width: 390, height: 844, fine: false });
  await chrome.call("Network.enable");
  await chrome.call("Network.setExtraHTTPHeaders", {
    headers: { "Cache-Control": "no-cache" },
  });
  await setMode("drop-photo");
  await go("/stores?store=store-photo");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("선택한 매장을 공개 목록에서 찾을 수 없습니다.")`,
      ),
    "dropped store",
  );
  assert.equal(
    await evaluate(
      `!document.body.innerText.includes("사진우선 1호점") && !document.body.innerText.includes("대구 중구 동성로 1길 10") && document.querySelector("[data-selected-store]") === null && document.querySelector("[data-store-gallery]") === null && document.querySelector('[data-store-slug="store-local"] [aria-expanded="true"]') === null`,
    ),
    true,
  );
  await shot("missing-selection-390.png", true);

  await setMode("empty");
  await go("/stores");
  await until(
    () =>
      evaluate(`document.body.innerText.includes("공개된 매장이 없습니다.")`),
    "empty",
  );
  assert.equal(
    await evaluate(`document.querySelector("[data-store-slug]") === null`),
    true,
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector("#store-prices") && document.querySelector("[data-price-key]") === null`,
    ),
    true,
  );
  await shot("empty-390.png", true);

  await setMode("stores-error");
  await go("/stores");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("매장 정보를 불러오지 못했습니다.")`,
      ),
    "store error",
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("먼저 나오는 매장")`),
    false,
  );
  assert.equal(
    await evaluate(`!!document.querySelector('a[href="/stores"]')`),
    true,
  );
  await shot("error-390.png", true);

  await setMode("counselors-error");
  await go("/stores");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("상담사 연결을 불러오지 못했습니다.")`,
      ),
    "counselor error",
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("먼저 나오는 매장")`),
    true,
  );
  assert.equal(
    await evaluate(`document.body.innerText.includes("상담사 하나")`),
    false,
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[data-store-slug="store-photo"] a[href^="tel:"]').getAttribute("href")`,
    ),
    "tel:0530001111",
  );

  writeFileSync(
    join(outDir, "measurements.json"),
    JSON.stringify(results, null, 2),
  );
  console.log("PASS design v2 stores browser");
} finally {
  if (chrome) await chrome.close();
  stop(app);
  await new Promise((done) => fixture.close(done));
}
