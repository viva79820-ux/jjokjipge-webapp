import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(specifier) {
  const filename = fileURLToPath(new URL(specifier, import.meta.url));
  const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("require", "exports", "module", compiled)(
    (name) => {
      throw new Error(`Unexpected dependency: ${name}`);
    },
    commonjs.exports,
    commonjs,
  );
  return commonjs.exports;
}

const highlight = load("../lib/ai-saju/report-highlight.ts");

test("핵심 문구 나누기는 서버 전용이 아니고 화면 순서를 적는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/report-highlight.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.equal(source.includes("server-only"), false);
  assert.match(
    source,
    /splitParagraphs로 문단을 나눈 뒤 문단마다 splitHighlight/,
  );
});

test("splitHighlight는 없거나 처음 한 곳만 나눈다", () => {
  assert.deepEqual(highlight.splitHighlight("본문입니다"), {
    before: "본문입니다",
    mark: null,
    after: "",
  });
  assert.deepEqual(highlight.splitHighlight("본문입니다", "없는 말"), {
    before: "본문입니다",
    mark: null,
    after: "",
  });
  assert.deepEqual(highlight.splitHighlight("가나다라", "나다"), {
    before: "가",
    mark: "나다",
    after: "라",
  });
  assert.deepEqual(highlight.splitHighlight("가나 가나 가나", "가나"), {
    before: "",
    mark: "가나",
    after: " 가나 가나",
  });
});

test("splitParagraphs는 빈 줄과 줄바꿈으로 나누고 공백 문단을 뺀다", () => {
  assert.deepEqual(highlight.splitParagraphs("첫째 문단\n\n둘째 문단"), [
    "첫째 문단",
    "둘째 문단",
  ]);
  assert.deepEqual(highlight.splitParagraphs("한 줄\n두 줄"), [
    "한 줄",
    "두 줄",
  ]);
  assert.deepEqual(highlight.splitParagraphs("  첫째  \n \n  둘째  \n"), [
    "첫째",
    "둘째",
  ]);
  assert.deepEqual(highlight.splitParagraphs("가  나"), ["가  나"]);
});
