import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

function load(file) {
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
  )(() => {
    throw new Error("rules.ts는 다른 모듈을 부르지 않습니다.");
  }, exports);
  return exports;
}

const rules = load("../lib/counselors/rules.ts");
const eight = ["가", "나", "다", "라", "마", "바", "사", "아"];

test("compactChips는 앞에서부터 남기고 나머지 개수만 센다", () => {
  assert.deepEqual(rules.compactChips(eight, 3), {
    visible: ["가", "나", "다"],
    hiddenCount: 5,
  });
  assert.deepEqual(rules.compactChips(["가", "나"], 4), {
    visible: ["가", "나"],
    hiddenCount: 0,
  });
  assert.deepEqual(rules.compactChips(["나", "가", "나", "다"], 3), {
    visible: ["나", "가", "나"],
    hiddenCount: 1,
  });
  assert.deepEqual(eight, ["가", "나", "다", "라", "마", "바", "사", "아"]);
});

test("카드 3곳만 태그를 자르고 상세 화면은 전부 그린다", () => {
  const recommend = read("components/home/recommend.tsx");
  const directory = read("components/home/directory.tsx");
  const list = read("components/counselor/consult-list-card.tsx");
  const detail = read("app/(site)/consult/[id]/page.tsx");
  assert.match(recommend, /compactChips\(displayChips\(counselor\), 3\)/);
  assert.match(directory, /compactChips\(displayChips\(counselor\), 4\)/);
  assert.match(list, /compactChips\(displayChips\(counselor\), 4\)/);
  for (const source of [recommend, directory, list]) {
    assert.match(source, /aria-label=\{`외 \$\{hiddenCount\}개`\}/);
    assert.match(source, /text-muted/);
    assert.match(source, /primary=\{index === 0\}/);
  }
  assert.equal(detail.includes("compactChips"), false);
  assert.match(detail, /const chips = displayChips\(counselor\)/);
});
