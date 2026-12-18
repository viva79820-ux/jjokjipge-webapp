import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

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

function loadSetSharedSiteHeaderHidden(source) {
  const start = source.indexOf("let sharedSiteHeaderRestore");
  const end = source.indexOf("\nfunction SharedSiteHeaderHidden");
  assert.ok(start >= 0, "sharedSiteHeaderRestore");
  assert.ok(end > start, "SharedSiteHeaderHidden");
  const compiled = ts.transpileModule(source.slice(start, end), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("exports", compiled)(commonjs.exports);
  assert.equal(typeof commonjs.exports.setSharedSiteHeaderHidden, "function");
  return commonjs.exports.setSharedSiteHeaderHidden;
}

function headerElement(display) {
  return { style: { display } };
}

function withSiteHeaderDocument(querySelector, run) {
  const previous = globalThis.document;
  globalThis.document = { querySelector };
  try {
    run();
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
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
const { readKcpPaymentReturn } = loadModule(
  "components/ai-saju/pay/payment-id.ts",
);
const canStartSajuPayment = exportedFunction(pay, "canStartSajuPayment");
const phoneDigits = exportedFunction(pay, "phoneDigits");
const isElevenDigitPhone = exportedFunction(pay, "isElevenDigitPhone");
const shortBirthLabel = exportedFunction(pay, "shortBirthLabel");
const uuid = "00000000-0000-4000-8000-000000000000";

test("KCP 복귀는 result와 유효한 주문 아이디를 사용하고 포트원 쿼리를 무시한다", () => {
  const parse = (query) => readKcpPaymentReturn(new URLSearchParams(query));
  assert.deepEqual(parse(`order=${uuid}&result=paid`), {
    result: "paid",
    orderId: uuid,
  });
  assert.deepEqual(parse(`order=${uuid}&result=paid&code=legacy`), {
    result: "paid",
    orderId: uuid,
  });
  for (const query of [
    `paymentId=saju-${uuid}`,
    `paymentId=saju-${uuid}&code=cancelled`,
    `order=saju-${uuid}&result=paid`,
    "result=paid",
  ]) {
    assert.deepEqual(parse(query), { result: "invalid" });
  }
});

test("KCP 실패 코드는 정해진 안내만 표시한다", () => {
  for (const [code, wording] of [
    ["cancelled", /결제를 취소했어요/],
    ["approve_failed", /승인하지 못했어요/],
    ["amount_mismatch", /금액이 주문과 달라요/],
    ["save_failed", /저장하지 못했어요/],
    ["invalid", /정보를 확인하지 못했어요/],
    ["toString", /정보를 확인하지 못했어요/],
    ["외부 오류 메시지", /정보를 확인하지 못했어요/],
  ]) {
    const parsed = readKcpPaymentReturn(
      new URLSearchParams({ order: uuid, result: "failed", code }),
    );
    assert.equal(parsed.result, "failed");
    assert.match(parsed.message, wording);
  }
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
  const checkout = read("lib/ai-saju/kcp-checkout-actions.ts");
  assert.match(checkout, /new URL\("\/ai-saju\/pay\/return", origin\)/);
  assert.equal(pay.includes("/ai-saju/pay/return"), false);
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

test("결과지 입금 대기 안내는 긴 줄을 칸 안에서 줄바꿈한다", () => {
  const receipt = pay.slice(
    pay.indexOf("function BankOrderReceipt"),
    pay.indexOf("export function PayStep"),
  );
  assert.ok(receipt.includes("결과지 주문을 접수했어요"));
  assert.match(receipt, /whitespace-nowrap">\(한국 시간\)/);
  assert.match(receipt, /min-w-0 wrap-anywhere/);
});

test("PC 결제 대기는 공통 헤더만 숨기고 같은 주소의 결제 폼은 유지한다", () => {
  const savedStart = pay.indexOf("if (saved)");
  const formStart = pay.indexOf("<form", savedStart);
  assert.ok(savedStart > 0);
  assert.ok(formStart > savedStart);
  const saved = pay.slice(savedStart, formStart);
  const form = pay.slice(formStart);
  assert.match(saved, /<SharedSiteHeaderHidden \/>/);
  assert.match(saved, /<PaymentWaiting/);
  assert.match(saved, /다시 확인하기/);
  assert.equal(form.includes("SharedSiteHeaderHidden"), false);
  assert.equal(form.includes("setSharedSiteHeaderHidden"), false);
  assert.match(
    pay,
    /useLayoutEffect\(\(\) => \{\n\s*setSharedSiteHeaderHidden\(true\);\n\s*return \(\) => \{\n\s*setSharedSiteHeaderHidden\(false\);/,
  );
  assert.match(
    pay,
    /router\.replace\(`\/ai-saju\/report\/\$\{saved\.orderId\}`\)/,
  );

  assert.equal(pay.includes("data-shared-header-display"), false);
  const hideFn = pay.slice(
    pay.indexOf("let sharedSiteHeaderRestore"),
    pay.indexOf("\nfunction SharedSiteHeaderHidden"),
  );
  const restoreFn = hideFn.slice(
    hideFn.indexOf("const restore = sharedSiteHeaderRestore"),
  );
  assert.ok(restoreFn.length > 0);
  assert.equal(restoreFn.includes("querySelector"), false);
  assert.equal(restoreFn.includes("document"), false);
  assert.match(
    restoreFn,
    /restore\.element\.style\.display = restore\.display/,
  );

  const setHidden = loadSetSharedSiteHeaderHidden(pay);
  const header = headerElement("block");
  let queries = 0;
  withSiteHeaderDocument(
    (selector) => {
      queries += 1;
      assert.equal(selector, "[data-site-header]");
      return header;
    },
    () => {
      setHidden(true);
      assert.equal(queries, 1);
      assert.equal(header.style.display, "none");
      setHidden(true);
      assert.equal(queries, 1);
      assert.equal(header.style.display, "none");
      setHidden(false);
      assert.equal(queries, 1, "기존 요소 원복");
      assert.equal(header.style.display, "block", "기존 요소 원복");

      header.style.display = "";
      setHidden(true);
      assert.equal(header.style.display, "none");
      setHidden(false);
      assert.equal(header.style.display, "", "기존 요소 원복");
      const queriesAfterRestore = queries;

      globalThis.document = {
        querySelector() {
          queries += 1;
          return null;
        },
      };
      setHidden(true);
      assert.equal(header.style.display, "");
      delete globalThis.document;
      setHidden(true);
      assert.equal(queries, queriesAfterRestore + 1);
      assert.equal(header.style.display, "");
    },
  );

  const absent = loadSetSharedSiteHeaderHidden(pay);
  const later = headerElement("flex");
  let current = null;
  let absentQueries = 0;
  withSiteHeaderDocument(
    (selector) => {
      absentQueries += 1;
      assert.equal(selector, "[data-site-header]");
      return current;
    },
    () => {
      absent(true);
      assert.equal(absentQueries, 1);
      current = later;
      absent(false);
      assert.equal(absentQueries, 1, "처음 헤더 없음");
      assert.equal(later.style.display, "flex", "처음 헤더 없음");
    },
  );

  const replaced = loadSetSharedSiteHeaderHidden(pay);
  const original = headerElement("block");
  const replacement = headerElement("flex");
  let visible = original;
  let replacedQueries = 0;
  withSiteHeaderDocument(
    (selector) => {
      replacedQueries += 1;
      assert.equal(selector, "[data-site-header]");
      return visible;
    },
    () => {
      replaced(true);
      assert.equal(replacedQueries, 1);
      assert.equal(original.style.display, "none");
      visible = replacement;
      replaced(false);
      assert.equal(replacedQueries, 1, "헤더 교체");
      assert.equal(original.style.display, "block", "헤더 교체");
      assert.equal(replacement.style.display, "flex", "헤더 교체");
    },
  );

  const returnPage = read("components/ai-saju/pay/payment-return.tsx");
  const sitePath = read("lib/site-path.ts");
  const chrome = read("components/site-chrome.tsx");
  assert.equal(returnPage.includes("SharedSiteHeaderHidden"), false);
  assert.equal(returnPage.includes("setSharedSiteHeaderHidden"), false);
  assert.match(sitePath, /export function isAiSajuPayReturnPath/);
  assert.equal(sitePath.includes("/ai-saju/start"), false);
  assert.match(chrome, /isAiSajuPayReturnPath\(pathname\)/);
  assert.equal(chrome.includes("setSharedSiteHeaderHidden"), false);
  const headerGate = chrome.slice(
    chrome.indexOf("function SiteHeaderGate"),
    chrome.indexOf("function BottomTabsGate"),
  );
  assert.equal(headerGate.includes("/ai-saju/start"), false);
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
