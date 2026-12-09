import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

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

const {
  SAJU_CONSENT_VERSION,
  normalizeKoreanMobile,
  parseLookupForm,
  parseSajuDepositorName,
  parseSajuOrderForm,
  sajuErrorMessage,
} = loadTree("../lib/ai-saju/order-rules.ts");
const { calculateSaju } = loadTree("../lib/saju/index.ts");

const DATE_MESSAGE = "없는 날짜예요. 생년월일을 다시 확인해 주세요.";
const TIME_MESSAGE = "태어난 시각을 다시 확인해 주세요.";
const LEAP_MESSAGE = "그해에는 그 달의 윤달이 없어요.";
const DST_MESSAGE =
  "서머타임 때문에 그 시각은 없었어요. 30분~1시간 뒤로 넣어 주세요.";
const RANGE_MESSAGE = "1900년부터 2099년 사이만 볼 수 있어요.";
const LOOKUP_MESSAGE = "이름과 휴대폰 번호를 확인해 주세요.";

function form(overrides = {}) {
  return {
    productSlug: "love-marriage",
    name: " 홍길동 ",
    phone: "01012345678",
    gender: "female",
    calendar: "solar",
    year: "1992",
    month: 8,
    day: "15",
    leapMonth: "on",
    timeUnknown: "false",
    hour: "14",
    minute: 30,
    consent: "on",
    ...overrides,
  };
}

function valueOf(raw) {
  const result = parseSajuOrderForm(raw);
  assert.equal(result.ok, true);
  return result.value;
}

test("휴대폰 번호는 숫자만 남겨 010-0000-0000으로 만든다", () => {
  for (const raw of ["010 1234 5678", "01012345678", "010-1234-5678"]) {
    assert.equal(normalizeKoreanMobile(raw), "010-1234-5678");
  }
  assert.equal(normalizeKoreanMobile("0101234567"), null);
  assert.equal(normalizeKoreanMobile("01112345678"), null);
});

test("입금자명은 양끝 공백을 빼고 보이는 글자와 20자 제한을 확인한다", () => {
  for (const name of ["가", "가".repeat(20), "모형 입금자", "테스트😀"]) {
    assert.deepEqual(parseSajuDepositorName(`  ${name}  `), {
      ok: true,
      value: name,
    });
  }
  for (const name of [
    "",
    " \t ",
    "\u200b\u3164\u2800",
    "가\u0000나",
    "가".repeat(21),
    null,
  ]) {
    assert.equal(parseSajuDepositorName(name).ok, false);
  }
});

test("양력과 시간이 있으면 주문 값과 명식을 만든다", () => {
  const value = valueOf(form());
  assert.deepEqual(Object.keys(value).sort(), [
    "birthInput",
    "chart",
    "consentVersion",
    "customerName",
    "customerPhone",
    "gender",
    "productSlug",
  ]);
  assert.equal(value.productSlug, "love-marriage");
  assert.equal(value.customerName, "홍길동");
  assert.equal(value.customerPhone, "010-1234-5678");
  assert.equal(value.gender, "female");
  assert.equal(value.consentVersion, SAJU_CONSENT_VERSION);
  assert.equal(value.consentVersion, "2026-12-saju-v2");
  assert.deepEqual(value.birthInput, {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
  });
  assert.equal(value.chart.version, "saju-calc-v1");
  assert.notEqual(value.chart.hour, null);
  assert.deepEqual(calculateSaju(value.birthInput), {
    ok: true,
    chart: value.chart,
  });
});

test("시간을 모르면 시주를 만들지 않는다", () => {
  const value = valueOf(
    form({
      timeUnknown: true,
      hour: "99",
      minute: "99",
      consent: true,
      gender: "male",
    }),
  );
  assert.equal(value.gender, "male");
  assert.equal(value.birthInput.hour, null);
  assert.equal(value.birthInput.minute, null);
  assert.equal(value.chart.hour, null);
  assert.equal(value.chart.version, "saju-calc-v1");
  assert.deepEqual(calculateSaju(value.birthInput), {
    ok: true,
    chart: value.chart,
  });
});

test("음력 윤달은 그해에 있는 달만 받는다", () => {
  const value = valueOf(
    form({
      calendar: "lunar",
      year: "2020",
      month: "4",
      day: "1",
      leapMonth: "true",
      hour: 9,
      minute: "30",
    }),
  );
  assert.deepEqual(value.birthInput, {
    calendar: "lunar",
    year: 2020,
    month: 4,
    day: 1,
    isLeapMonth: true,
    hour: 9,
    minute: 30,
  });
  assert.deepEqual(value.chart.solar, { year: 2020, month: 5, day: 23 });
  assert.equal(value.chart.version, "saju-calc-v1");
  assert.deepEqual(calculateSaju(value.birthInput), {
    ok: true,
    chart: value.chart,
  });

  const missing = parseSajuOrderForm(
    form({
      calendar: "lunar",
      year: 2020,
      month: 5,
      day: 1,
      leapMonth: "on",
    }),
  );
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.errors, { birth: LEAP_MESSAGE });
});

test("없는 날짜, 서머타임, 범위 밖은 생년월일 오류로 모은다", () => {
  assert.equal(sajuErrorMessage("invalid_date"), DATE_MESSAGE);
  assert.equal(sajuErrorMessage("invalid_time"), TIME_MESSAGE);
  assert.equal(sajuErrorMessage("invalid_leap_month"), LEAP_MESSAGE);
  assert.equal(sajuErrorMessage("nonexistent_time"), DST_MESSAGE);
  assert.equal(sajuErrorMessage("out_of_range"), RANGE_MESSAGE);

  const cases = [
    [form({ year: 2024, month: 2, day: 30 }), DATE_MESSAGE],
    [
      form({ year: "1987", month: "5", day: "10", hour: "2", minute: "30" }),
      DST_MESSAGE,
    ],
    [
      form({ year: 1899, month: 6, day: 1, hour: 12, minute: 0 }),
      RANGE_MESSAGE,
    ],
    [form({ hour: 24, minute: 0 }), TIME_MESSAGE],
  ];
  for (const [raw, message] of cases) {
    const result = parseSajuOrderForm(raw);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, { birth: message });
  }
});

test("이름, 성별, 동의, 상품이 틀리면 칸마다 알린다", () => {
  const blank = parseSajuOrderForm(form({ name: " \n\t " }));
  assert.equal(blank.ok, false);
  assert.deepEqual(blank.errors, { name: "이름을 입력해 주세요." });

  const longName = parseSajuOrderForm(form({ name: "가".repeat(31) }));
  assert.equal(longName.ok, false);
  assert.deepEqual(longName.errors, {
    name: "이름은 30자까지 쓸 수 있어요.",
  });

  const fitted = valueOf(form({ name: "가".repeat(30) }));
  assert.equal(fitted.customerName, "가".repeat(30));

  const gender = parseSajuOrderForm(form({ gender: "" }));
  assert.equal(gender.ok, false);
  assert.deepEqual(gender.errors, { gender: "성별을 골라 주세요." });

  const consent = parseSajuOrderForm(form({ consent: "false" }));
  assert.equal(consent.ok, false);
  assert.deepEqual(consent.errors, {
    consent: "개인정보 수집·이용에 동의해 주세요.",
  });

  const many = parseSajuOrderForm(
    form({
      productSlug: "LOVE",
      name: "   ",
      phone: "01112345678",
      gender: "",
      year: 2024,
      month: 2,
      day: 30,
      consent: false,
    }),
  );
  assert.equal(many.ok, false);
  assert.deepEqual(many.errors, {
    productSlug: "상품을 다시 골라 주세요.",
    name: "이름을 입력해 주세요.",
    phone: "휴대폰 번호 11자리를 입력해 주세요.",
    gender: "성별을 골라 주세요.",
    birth: DATE_MESSAGE,
    consent: "개인정보 수집·이용에 동의해 주세요.",
  });
});

test("재조회 실패는 칸을 구분하지 않는다", () => {
  const rejected = [
    { name: "   ", phone: "01012345678" },
    { name: "홍길동", phone: "0101234567" },
    { name: "가".repeat(31), phone: "01112345678" },
    { name: "", phone: "" },
  ].map((raw) => parseLookupForm(raw));

  for (const result of rejected) {
    assert.deepEqual(result, { ok: false, error: LOOKUP_MESSAGE });
  }
  assert.deepEqual(rejected[0], rejected[1]);
  assert.deepEqual(rejected[1], rejected[2]);

  assert.deepEqual(
    parseLookupForm({ name: " 홍길동 ", phone: "010 1234 5678" }),
    {
      ok: true,
      value: {
        customerName: "홍길동",
        customerPhone: "010-1234-5678",
      },
    },
  );
});
