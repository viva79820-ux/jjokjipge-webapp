import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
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
const characterKeys = [
  "mago",
  "seonnyeo",
  "todak",
  "cheongnam",
  "dosa",
  "dasibom",
];
assert.equal(existsSync(resolve(appDir, ".env.local")), false);

const fixture = createServer((request, response) => {
  const isRestRequest = request.url.startsWith("/rest/v1/");
  response.writeHead(isRestRequest ? 200 : 401, {
    "content-type": "application/json",
    "content-range": "*/0",
  });
  response.end(
    isRestRequest ? "[]" : JSON.stringify({ message: "Unauthorized" }),
  );
});
await new Promise((done) => fixture.listen(0, "127.0.0.1", done));

const port = 4383;
const origin = `http://127.0.0.1:${port}`;
const introPath = "/ai-saju/characters/dosa";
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
  AI_PROVIDER: "mock",
};
const options = { cwd: appDir, env, stdio: "inherit", windowsHide: true };
const backButton = (page) =>
  page.getByRole("button", { name: "뒤로 가기", exact: true });
let app;
let browser;

try {
  const exitCode = await new Promise((done, reject) => {
    const build = spawn(process.execPath, [next, "build"], options);
    build.once("error", reject);
    build.once("close", done);
  });
  assert.equal(exitCode, 0);
  app = spawn(
    process.execPath,
    [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { ...options, detached: process.platform !== "win32" },
  );
  await until(async () => {
    try {
      return (await fetch(`${origin}/ai-saju`)).ok;
    } catch {
      return false;
    }
  }, "Next.js startup");

  mkdirSync(screenshotDir, { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const width of [360, 560]) {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      hasTouch: width === 360,
    });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );

    const page = await context.newPage();
    for (const key of characterKeys) {
      await page.goto(`${origin}/ai-saju/characters/${key}`);
      const button = backButton(page);
      await button.waitFor({ state: "visible" });
      const bounds = await button.boundingBox();
      const photo = page.locator("article img").first();
      await photo.evaluate(async (image) => image.decode());
      const photoBounds = await photo.boundingBox();
      assert.ok(bounds.width >= 44 && bounds.height >= 44);
      assert.equal(photoBounds.width, width);
      assert.equal(bounds.x - photoBounds.x, 16);
      assert.equal(bounds.y - photoBounds.y, 16);
      await page.screenshot({
        path: resolve(screenshotDir, `${key}-${width}.png`),
      });
    }

    const direct = await context.newPage();
    await direct.goto(origin + introPath);
    assert.equal(
      await direct.evaluate(() => window.navigation.canGoBack),
      false,
    );
    await backButton(direct).click();
    await direct.waitForURL(`${origin}/ai-saju`);

    const home = `${origin}/ai-saju?from=intro-back-test`;
    await page.goto(home);
    const introLink = page.locator(`a[href="${introPath}"]`).first();
    await introLink.click();
    await page.waitForURL(origin + introPath);
    await backButton(page).click();
    await page.waitForURL(home);
    await page.goForward();
    await page.waitForURL(origin + introPath);

    await context.close();
    console.log(
      `${width}px: 6 captures, direct fallback and browser back passed`,
    );
  }
} finally {
  await browser?.close();
  stop(app);
  fixture.close();
}
