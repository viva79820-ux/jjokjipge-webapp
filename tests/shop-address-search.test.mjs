import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");

function read(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

const search = read("../components/orders/address-search.tsx");
const checkout = read("../components/orders/order-checkout.tsx");
const layout = read("../app/layout.tsx");
const compiled = ts.transpileModule(search, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const loaded = { exports: {} };
new Function("exports", "require", "module", compiled)(
  loaded.exports,
  (id) => {
    if (id === "react/jsx-runtime")
      return { jsx: () => null, jsxs: () => null };
    if (id === "react")
      return {
        useEffect() {},
        useRef: (value) => ({ current: value }),
        useState: (value) => [value, () => {}],
      };
    if (id === "@/components/ui/button") return { Button: () => null };
    throw new Error(id);
  },
  loaded,
);
const { selectedAddressFields, postcodeScriptSrc } = loaded.exports;

test("카카오 우편번호 스크립트 주소와 객체 이름을 가이드대로 쓴다", () => {
  assert.equal(
    postcodeScriptSrc,
    "//t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js",
  );
  assert.match(search, /kakao\?\.Postcode/);
  assert.match(search, /\.embed\(wrap\)/);
  assert.equal(search.includes(".open("), false);
  assert.match(search, /주소 찾기/);
  assert.match(search, /닫기/);
  assert.match(
    search,
    /주소 찾기를 불러오지 못했어요. 주소를 직접 입력해 주세요./,
  );
});

test("스크립트는 주소 찾기를 누를 때만 불러온다", () => {
  assert.match(search, /script\.src = postcodeScriptSrc/);
  assert.match(search, /onClick=\{\(\) => void openSearch\(\)\}/);
  assert.equal(checkout.includes("postcode.v2.js"), false);
  assert.equal(layout.includes("postcode.v2.js"), false);
  assert.equal(layout.includes("kakao.Postcode"), false);
});

test("도로명이 있으면 도로명을, 없으면 지번을 기본 주소로 쓴다", () => {
  assert.deepEqual(
    selectedAddressFields({
      zonecode: "06236",
      roadAddress: "서울 강남구 테헤란로 1",
      jibunAddress: "서울 강남구 역삼동 1",
    }),
    {
      postalCode: "06236",
      addressLine1: "서울 강남구 테헤란로 1",
    },
  );
  assert.deepEqual(
    selectedAddressFields({
      zonecode: "41911",
      roadAddress: "  ",
      jibunAddress: "대구 중구 공평동 1",
    }),
    {
      postalCode: "41911",
      addressLine1: "대구 중구 공평동 1",
    },
  );
});

test("주문서 칸 이름과 직접 입력은 그대로다", () => {
  assert.match(checkout, /from "@\/components\/orders\/address-search"/);
  assert.match(checkout, /commitDraft\(\{ postalCode, addressLine1 \}\)/);
  assert.match(checkout, /order-address-line2/);
  assert.match(checkout, /name="postalCode"/);
  assert.match(checkout, /name="addressLine1"/);
  assert.match(checkout, /name="addressLine2"/);
  assert.match(checkout, /commitDraft\(\{ postalCode: event.target.value \}\)/);
  assert.match(
    checkout,
    /commitDraft\(\{ addressLine1: event.target.value \}\)/,
  );
});
