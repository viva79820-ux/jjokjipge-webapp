import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const [, , appUrl, playwrightPath] = process.argv;
const origin = new URL(appUrl).origin;
assert.equal(new URL(origin).hostname, "127.0.0.1");
const require = createRequire(import.meta.url);
const { chromium } = require(
  playwrightPath ? resolve(playwrightPath) : "playwright",
);

async function verifyInput(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  let releaseScripts;
  const scriptsHeld = new Promise((resolve) => {
    releaseScripts = resolve;
  });

  try {
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (new URL(request.url()).origin !== origin) return route.abort();
      if (request.resourceType() === "script") await scriptsHeld;
      return route.continue();
    });

    await page.goto(`${origin}/ai-saju/start/newyear`, { waitUntil: "commit" });
    const form = page.locator("form").filter({
      has: page.getByRole("combobox", { name: "년", exact: true }),
    });
    const lunar = form.locator('label:has(input[value="lunar"])');
    const female = form.locator('label:has(input[value="female"])');
    const timeUnknown = form.getByRole("checkbox", {
      name: "태어난 시간을 몰라요",
    });
    const consent = form.getByRole("checkbox", {
      name: /개인정보 수집·이용 동의/,
    });
    const leapMonth = form.getByRole("checkbox", { name: "윤달", exact: true });
    const hour = form.getByRole("combobox", { name: "시", exact: true });
    const minute = form.getByRole("combobox", { name: "분", exact: true });

    await lunar.click();
    await female.click();
    await timeUnknown.check();
    await consent.check();
    await form
      .getByRole("combobox", { name: "년", exact: true })
      .selectOption("2023");
    await form
      .getByRole("combobox", { name: "월", exact: true })
      .selectOption("2");
    assert.equal(await lunar.locator("input").isChecked(), true);
    assert.equal(await leapMonth.count(), 0);
    assert.equal(await hour.isEnabled(), true);

    releaseScripts();
    await leapMonth.waitFor();
    await form
      .getByRole("combobox", { name: "일", exact: true })
      .selectOption("1");
    assert.equal(await lunar.locator("input").isChecked(), true);
    assert.equal(await female.locator("input").isChecked(), true);
    assert.match(await lunar.getAttribute("class"), /\bbg-brand\b/);
    assert.match(await female.getAttribute("class"), /\bborder-2\b/);
    assert.equal(await timeUnknown.isChecked(), true);
    assert.equal(await hour.isDisabled(), true);
    assert.equal(await minute.isDisabled(), true);
    assert.equal(await consent.isChecked(), true);
    await leapMonth.check();

    const actionRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" && !!request.headers()["next-action"],
    );
    await form
      .getByRole("button", { name: "무료 풀이 보기" })
      .evaluate((element) => element.click());
    const request = await actionRequest;
    const data = await new Response(request.postDataBuffer(), {
      headers: { "content-type": request.headers()["content-type"] },
    }).formData();
    // React prefixes the serialized FormData fields with the argument part ID.
    const formFieldPrefix = /^_\d+_/;
    const entries = [...data]
      .filter(([name]) => formFieldPrefix.test(name))
      .map(([name, value]) => [name.replace(formFieldPrefix, ""), value]);
    assert.deepEqual(Object.fromEntries(entries), {
      productSlug: "newyear",
      calendar: "lunar",
      year: "2023",
      month: "2",
      day: "1",
      gender: "female",
      timeUnknown: "on",
      consent: "on",
      leapMonth: "on",
    });
    await page
      .getByRole("heading", { name: "무료 미리보기", exact: true })
      .waitFor();
    assert.deepEqual(pageErrors, []);
  } catch (error) {
    const snapshot = await page
      .evaluate(() => {
        const form = document.querySelector("form");
        const invalid = form
          ? [...form.querySelectorAll("input, select, textarea")]
              .filter((node) => !node.checkValidity())
              .map((node) => ({
                name:
                  node.getAttribute("name") || node.getAttribute("aria-label"),
                validation: node.validationMessage,
              }))
          : [];
        return {
          alerts: [...document.querySelectorAll("[role=alert]")].map((node) =>
            node.textContent.trim(),
          ),
          invalid,
          values: form ? Object.fromEntries(new FormData(form)) : null,
        };
      })
      .catch(() => null);
    console.error("HYDRATION_DEBUG", JSON.stringify({ pageErrors, snapshot }));
    throw error;
  } finally {
    releaseScripts();
    await page.close();
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [360, 560]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width === 360,
      hasTouch: width === 360,
      serviceWorkers: "block",
    });
    try {
      for (let run = 1; run <= 10; run++) {
        await verifyInput(context);
        console.log(`${width}px ${run}/10`);
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
