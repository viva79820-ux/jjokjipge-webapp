import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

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
    throw new Error("unexpected import");
  }, exports);
  return exports;
}

const { isCounselorDetailPath } = load("../lib/site-path.ts");
const { consultFieldParam, filterByField } = load("../lib/counselors/rules.ts");
const { consultPriceLabel, lowestPublicProduct } = load(
  "../lib/counselors/display.ts",
);

test("상담사 상세 경로만 공통 메뉴를 숨긴다", () => {
  assert.equal(isCounselorDetailPath("/consult/gayeon"), true);
  assert.equal(isCounselorDetailPath("/consult/book"), true);
  assert.equal(isCounselorDetailPath("/consult/gayeon/"), true);
  assert.equal(isCounselorDetailPath("/consult"), false);
  assert.equal(isCounselorDetailPath("/consult/"), false);
  assert.equal(isCounselorDetailPath("/consult/gayeon/book"), false);
  assert.equal(isCounselorDetailPath("/consult/gayeon/book/"), false);
  assert.equal(isCounselorDetailPath("/consult/gayeon/book?product=1"), false);
  assert.equal(isCounselorDetailPath("/stores"), false);
  assert.equal(isCounselorDetailPath("/"), false);
  assert.equal(isCounselorDetailPath(""), false);
  assert.equal(isCounselorDetailPath(null), false);
});

test("전화상담 분야 주소는 전체·타로·사주만 선택으로 읽는다", () => {
  assert.equal(consultFieldParam(undefined), "all");
  assert.equal(consultFieldParam("tarot"), "tarot");
  assert.equal(consultFieldParam("saju"), "saju");
  assert.equal(consultFieldParam("naming"), "all");
  assert.equal(consultFieldParam(""), "all");
  assert.deepEqual(consultFieldParam(["tarot"]), "all");
  assert.equal(consultFieldParam(["saju", "tarot"]), "all");
  assert.equal(consultFieldParam(["saju", "saju"]), "all");
  const people = [
    { id: "both", fields: ["saju", "tarot"] },
    { id: "tarot", fields: ["tarot"] },
    { id: "saju", fields: ["saju"] },
  ];
  assert.deepEqual(
    filterByField(people, consultFieldParam("tarot")).map((item) => item.id),
    ["both", "tarot"],
  );
  assert.deepEqual(
    filterByField(people, consultFieldParam("unknown")).map((item) => item.id),
    ["both", "tarot", "saju"],
  );
});

test("손님에게 보이는 결제 안내는 무통장입금만 말한다", () => {
  const steps = readFileSync(
    new URL("../components/counselor/consult-steps.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const booking = readFileSync(
    new URL("../components/booking/booking-form.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(steps, /무통장입금/);
  assert.equal(steps.includes("카드결제"), false);
  assert.equal(steps.includes("카드 결제"), false);
  assert.equal(steps.includes("입금 또는 카드결제"), false);
  assert.match(booking, /무통장입금/);
  assert.equal(booking.includes("카드결제"), false);
  assert.equal(booking.includes("카드 결제"), false);
});

test("목록 가격은 조회된 상품 중 최저가의 이름과 금액만 쓴다", () => {
  const products = [
    { name: "기본 상담", price: 30000 },
    { name: "짧은 상담", price: 5000 },
    { name: "같은 최저가", price: 5000 },
  ];
  assert.equal(lowestPublicProduct(products)?.name, "짧은 상담");
  assert.equal(consultPriceLabel(products), "짧은 상담 5,000원~");
  assert.equal(
    consultPriceLabel([{ name: "사주 30분", price: 30000 }]),
    "사주 30분 30,000원",
  );
  assert.equal(consultPriceLabel([]), null);
});
