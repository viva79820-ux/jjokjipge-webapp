import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

function exportedFunction(source, name) {
  const match = source.match(
    new RegExp(`export function ${name}[\\s\\S]*?\\n\\}`),
  );
  assert.ok(match, name);
  const compiled = ts.transpileModule(match[0], {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("exports", compiled)(commonjs.exports);
  return commonjs.exports[name];
}

function loadModule(path) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("exports", compiled)(commonjs.exports);
  return commonjs.exports;
}

const pay = read("components/ai-saju/start/pay-step.tsx");
const { orderIdFromPaymentId } = loadModule(
  "components/ai-saju/pay/payment-id.ts",
);
const canStartSajuPayment = exportedFunction(pay, "canStartSajuPayment");
const phoneDigits = exportedFunction(pay, "phoneDigits");
const isElevenDigitPhone = exportedFunction(pay, "isElevenDigitPhone");
const shortBirthLabel = exportedFunction(pay, "shortBirthLabel");
const uuid = "00000000-0000-4000-8000-000000000000";

test("결제 아이디에서 주문 아이디만 꺼낸다", () => {
  assert.equal(orderIdFromPaymentId(`saju-${uuid}`), uuid);
  assert.equal(orderIdFromPaymentId(`saju-${uuid.toUpperCase()}`), uuid);
  assert.equal(orderIdFromPaymentId(uuid), null);
  assert.equal(orderIdFromPaymentId("saju-not-a-uuid"), null);
  assert.equal(orderIdFromPaymentId("saju-"), null);
  assert.equal(orderIdFromPaymentId(""), null);
});

test("두 필수 동의가 있어야 결제할 수 있고 휴대폰은 숫자 11자리다", () => {
  assert.equal(canStartSajuPayment(false, false), false);
  assert.equal(canStartSajuPayment(true, false), false);
  assert.equal(canStartSajuPayment(false, true), false);
  assert.equal(canStartSajuPayment(true, true), true);
  assert.equal(phoneDigits("010-1234-5678"), "01012345678");
  assert.equal(phoneDigits("01012ab345678999"), "01012345678");
  assert.equal(isElevenDigitPhone("010123456"), false);
  assert.equal(isElevenDigitPhone("010123456789"), false);
  assert.equal(isElevenDigitPhone(phoneDigits("010-0000-0000")), true);
  assert.match(pay, /canStartSajuPayment\(withdrawalAgreed, privacyAgreed\)/);
  assert.match(pay, /formatMobileInput\(phone\)/);
  assert.match(pay, /nextMobileDigits\(/);
  assert.match(pay, /isElevenDigitPhone\(phone\)/);
});

test("생년월일 라벨은 결제 카드의 짧은 형태다", () => {
  assert.equal(
    shortBirthLabel("양력 1990년 5월 13일 · 시간 모름 · 남성"),
    "· 양력 1990.05.13 · 시간 모름",
  );
  assert.equal(
    shortBirthLabel("양력 1992년 8월 15일 · 14시 30분 · 여성"),
    "· 양력 1992.08.15 · 14:30",
  );
  assert.equal(
    shortBirthLabel("음력 2020년 윤4월 1일 · 시간 모름 · 남성"),
    "· 음력 2020.윤04.01 · 시간 모름",
  );
});

test("requestKey는 화면이 처음 그려질 때 한 번만 만든다", () => {
  assert.match(
    pay,
    /useState\(\(\) => crypto\.randomUUID\(\)\)|useRef\(crypto\.randomUUID\(\)\)/,
  );
});

test("주문 폼 이름과 결제 복귀 주소가 서버와 같다", () => {
  const order = read("lib/ai-saju/order-actions.ts");
  const block = order.match(/const formFields = \[([\s\S]*?)\] as const/);
  assert.ok(block);
  const fields = [...block[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
  assert.ok(fields.includes("consent"));
  for (const field of [...fields, "requestKey"]) {
    assert.match(pay, new RegExp(`name="${field}"`));
  }
  assert.match(pay, /\/ai-saju\/pay\/return/);
  assert.match(pay, /value=\{ready \? "on" : ""\}/);
});

test("입력값을 저장소나 이동 주소에 넣지 않는다", () => {
  const dirs = ["components/ai-saju/start/", "components/ai-saju/pay/"];
  for (const dir of dirs) {
    const absolute = fileURLToPath(new URL(`../${dir}`, import.meta.url));
    const files = readdirSync(absolute).filter(
      (name) => name.endsWith(".ts") || name.endsWith(".tsx"),
    );
    assert.ok(files.length > 0, dir);
    for (const name of files) {
      const source = read(`${dir}${name}`);
      assert.equal(source.includes("localStorage"), false, name);
      assert.equal(source.includes("sessionStorage"), false, name);
      assert.equal(source.includes("document.cookie"), false, name);
      for (const route of source.matchAll(
        /router\.(?:push|replace)\(\s*(`[^`]*`|"[^"]*"|'[^']*')/g,
      )) {
        assert.equal(
          /name|phone|birth|year|month|day|gender/.test(route[1]),
          false,
          `${name} ${route[1]}`,
        );
      }
    }
  }
});

test("결제 복귀 페이지는 스위치가 꺼지면 풀이로 보낸다", () => {
  const page = read("app/(site)/ai-saju/pay/return/page.tsx");
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(page, /<Suspense/);
  assert.match(page, /useSearchParams|PaymentReturn/);
  assert.equal(page.includes("export const dynamic"), false);
  assert.equal(page.includes("export const revalidate"), false);
  assert.equal(page.includes("export const runtime"), false);
  const flow = read("components/ai-saju/start/start-flow.tsx");
  assert.match(flow, /from "\.\/pay-step"/);
  assert.equal(flow.includes("pay-step-placeholder"), false);
});

test("결제 자리표시 파일은 없다", () => {
  const path = fileURLToPath(
    new URL(
      "../components/ai-saju/start/pay-step-placeholder.tsx",
      import.meta.url,
    ),
  );
  assert.equal(existsSync(path), false);
});
