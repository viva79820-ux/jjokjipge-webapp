import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

function loadTree(specifier) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    if (existsSync(path) && statSync(path).isDirectory()) {
      const index = ["index.ts", "index.tsx", "index.js"]
        .map((item) => join(path, item))
        .find((item) => existsSync(item));
      if (index) return index;
    }
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "lunar-javascript") return require(name);
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const { formatMobileInput, nextMobileDigits } = loadTree(
  "../components/ai-saju/phone-input.ts",
);
const { normalizeKoreanMobile } = loadTree("../lib/ai-saju/order-rules.ts");
const pay = read("components/ai-saju/start/pay-step.tsx");
const lookup = read("components/ai-saju/me/lookup-form.tsx");

test("휴대폰 입력은 숫자 11자리까지 하이픈을 넣는다", () => {
  const cases = [
    ["", ""],
    ["0", "0"],
    ["010", "010"],
    ["0101", "010-1"],
    ["0101234", "010-1234"],
    ["01012345", "010-1234-5"],
    ["01012345678", "010-1234-5678"],
    ["010123456789", "010-1234-5678"],
    ["010 1234 5678", "010-1234-5678"],
    ["+82 10-1234-5678", "010-1234-5678"],
    ["abc010-12", "010-12"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(formatMobileInput(input), expected, input);
  }
  assert.equal(formatMobileInput("01012345678").replace(/\D/g, "").length, 11);
});

test("하이픈만 지워지면 옆 숫자를 하나 뺀다", () => {
  assert.equal(
    nextMobileDigits("0101234", "0101234", 3, "deleteContentBackward"),
    "011234",
  );
  assert.equal(
    nextMobileDigits("0101234", "010-123", 7, "deleteContentBackward"),
    "010123",
  );
});

test("서버는 하이픈 있는 번호와 숫자만 있는 번호를 같게 받는다", () => {
  const hyphenated = normalizeKoreanMobile("010-1234-5678");
  const digits = normalizeKoreanMobile("01012345678");
  assert.equal(hyphenated, "010-1234-5678");
  assert.equal(digits, hyphenated);
});

test("결제와 내 정보 입력칸이 같은 안내와 숫자 키보드를 쓴다", () => {
  for (const source of [pay, lookup]) {
    assert.match(source, /숫자만 입력하면 ‘-’가 자동으로 들어가요/);
    assert.equal(source.includes("‘-’ 없이 숫자 11자리"), false);
    assert.match(source, /maxLength=\{13\}/);
    assert.match(source, /inputMode="numeric"/);
    assert.match(source, /autoComplete="tel"/);
    assert.match(source, /formatMobileInput\(/);
    assert.match(source, /nextMobileDigits\(/);
  }
  assert.match(pay, /\{phone\.length\} \/ 11/);
  assert.match(pay, /isElevenDigitPhone\(phone\)/);
  assert.match(pay, /canStartSajuPayment\(withdrawalAgreed, privacyAgreed\)/);
  assert.match(pay, /disabled=\{\s*!ready\s*\|\|\s*pending\s*\|\|/);
  assert.match(lookup, /disabled=\{pending\}/);
  assert.equal(lookup.includes("maxLength={11}"), false);
});
