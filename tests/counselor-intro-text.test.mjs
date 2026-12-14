import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function loadIntro() {
  const source = readFileSync(
    new URL(
      "../components/counselor/counselor-intro-text.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", output)(
    require,
    mod,
    mod.exports,
  );
  return mod.exports.CounselorIntroText;
}

const CounselorIntroText = loadIntro();

function html(description) {
  return renderToStaticMarkup(
    React.createElement(CounselorIntroText, { description }),
  );
}

test("기호가 없는 소개는 단락만 유지하고 접기 버튼은 아직 없다", () => {
  const plain = html("첫째 줄\n둘째 줄");
  assert.equal(plain.includes("<h3"), false);
  assert.equal(plain.includes("<ul"), false);
  assert.match(plain, /<p[^>]*>첫째 줄\n둘째 줄<\/p>/);
  assert.equal(plain.includes("소개 더 보기"), false);
  assert.equal(plain.includes("max-height"), false);
  assert.equal(plain.includes("aria-expanded"), false);

  const split = html("첫째 단락\n\n둘째 단락");
  assert.match(split, /<p[^>]*>첫째 단락<\/p>/);
  assert.match(split, /<p[^>]*>둘째 단락<\/p>/);
});

test("소제목과 이어진 목록을 기호 없이 나눈다", () => {
  const markup = html(
    "앞글\n\n◆ 상담 방식\n한 줄 설명\n- 첫째 항목\n- 둘째 항목\n이어지는 문장",
  );
  assert.match(markup, /<h3[^>]*>상담 방식<\/h3>/);
  assert.equal(markup.includes("◆"), false);
  assert.match(markup, /<p[^>]*>한 줄 설명<\/p>/);
  assert.match(markup, /<ul/);
  assert.match(markup, />첫째 항목</);
  assert.match(markup, />둘째 항목</);
  assert.equal(markup.includes("- 첫째"), false);
  assert.match(markup, /<p[^>]*>이어지는 문장<\/p>/);
  assert.match(markup, /<p[^>]*>앞글<\/p>/);
});

test("단락 첫 줄이 아니면 소제목으로 올리지 않는다", () => {
  const markup = html("본문\n◆ 중간 줄\n- 목록 항목");
  assert.equal(markup.includes("<h3"), false);
  assert.match(markup, /본문\n◆ 중간 줄/);
  assert.match(markup, />목록 항목</);
  assert.equal(markup.includes("- 목록 항목"), false);
});

test("상세 화면은 소개, 경력, 상담 메뉴 순서다", () => {
  const page = readFileSync(
    new URL("../app/(site)/consult/[id]/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const intro = page.indexOf(">소개</h2>");
  const career = page.indexOf(">경력</h2>");
  const menu = page.indexOf("<CounselorMenu");
  assert.ok(intro > 0 && career > intro && menu > career);
  assert.match(page, /<CounselorIntroText description=\{description\} \/>/);
  assert.match(page, /<ul className="flex list-none flex-col gap-2\.5 p-0">/);
});
