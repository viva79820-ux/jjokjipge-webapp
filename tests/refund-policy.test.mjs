import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

function load(file, adapters = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    assert.ok(name in adapters, name);
    return adapters[name];
  }, exports);
  return exports;
}

const returnSentence =
  "반품 보낼 주소는 대구광역시 중구 동성로3길 39 (쪽집게천사 1호점)입니다.";
const businessAddress = "대구광역시 중구 공평로4길 23-10";

test("환불 방침의 반품 주소는 매장 주소이고 사업자 주소는 그대로다", () => {
  const config = load("../lib/site-config.ts");
  const legal = load("../lib/legal/business-info.ts", {
    "@/lib/site-config": config,
  });
  const source = read("content/legal/refund-policy.md").replaceAll(
    "\r\n",
    "\n",
  );
  const filled = legal.applyBusinessInfo(source);

  assert.equal(
    config.siteConfig.business.returnAddress,
    "대구광역시 중구 동성로3길 39 (쪽집게천사 1호점)",
  );
  assert.equal(config.siteConfig.business.address, businessAddress);
  assert.equal(config.siteConfig.business.registrationNumber, "272-30-01498");
  assert.equal(
    config.siteConfig.business.mailOrderNumber,
    "제2026-대구중구-0850호",
  );
  assert.equal(
    config.ftcBusinessInfoUrl(config.siteConfig.business.registrationNumber),
    "https://www.ftc.go.kr/bizCommPop.do?wrkr_no=2723001498",
  );
  assert.match(source, /반품 보낼 주소는 \{\{returnAddress\}\}입니다\./);
  assert.match(source, /주소 \{\{address\}\} · 전화 \{\{phone\}\}/);
  assert.equal(filled.includes(returnSentence), true);
  assert.match(filled, /주소 대구광역시 중구 공평로4길 23-10 · 전화/);
  assert.equal(filled.includes("{{returnAddress}}"), false);
  assert.equal(filled.includes("{{"), false);
});
