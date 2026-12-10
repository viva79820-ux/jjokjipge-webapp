import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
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
    const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find(
      (item) => existsSync(item) && statSync(item).isFile(),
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
        if (name === "server-only") return {};
        if (name === "@supabase/supabase-js") return require(name);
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

const { calculateSaju } = loadTree("../lib/saju/index.ts");
const { mockJson } = loadTree("../lib/ai/mock.ts");
const {
  CHARACTER_VOICE,
  COMMON_RULES,
  PRODUCT_GUIDE,
  REPORT_PROMPT_VERSION,
  REPORT_SCHEMA,
  REPORT_SCHEMA_NAME,
  buildReportRequest,
  validateReportContent,
} = loadTree("../lib/ai-saju/report/index.ts");

const NEWYEAR_TOC = [
  "달마다의 흐름",
  "재물과 소비",
  "직업·학업·이직",
  "대인관계와 귀인",
  "개운과 분기별 할 일",
];

const LOVE_TOC = [
  "배우자 상과 끌리는 이성",
  "인연이 오는 시기",
  "반복되는 갈등과 해결",
  "결혼 준비",
  "궁합과 관계 흐름",
];

const TRADITIONAL_TOC = [
  "기질과 강점",
  "직업·사업",
  "재물과 소비",
  "계약·문서",
  "올해 흐름과 실천 조언",
];

function chartOf(input) {
  const result = calculateSaju(input);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  return result.chart;
}

function solarChart(year, month, day, hour, minute) {
  return chartOf({ calendar: "solar", year, month, day, hour, minute });
}

function requestOf(result) {
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  return result.request;
}

function materialOf(request) {
  assert.equal(request.messages.length, 2);
  assert.equal(request.messages[1].role, "user");
  const content = request.messages[1].content;
  const prefix = "[명식 자료]\n";
  const suffix = "\n\n위 자료로 결과지를 써 줘.";
  assert.equal(content.startsWith(prefix), true);
  assert.equal(content.endsWith(suffix), true);
  const json = content.slice(prefix.length, content.length - suffix.length);
  return { json, data: JSON.parse(json) };
}

function ask(overrides) {
  return buildReportRequest({
    productSlug: "newyear",
    characterKey: "mago",
    toc: NEWYEAR_TOC,
    chart: solarChart(2000, 1, 1, 12, 0),
    gender: "male",
    targetYear: 2027,
    birthYear: 2000,
    ...overrides,
  });
}

function askTraditional(overrides) {
  return ask({
    productSlug: "traditional-saju",
    characterKey: "dosa",
    toc: TRADITIONAL_TOC,
    ...overrides,
  });
}

function section(heading, bodyLength = 200) {
  const highlight = "핵심";
  return {
    heading,
    body: highlight + "가".repeat(bodyLength - highlight.length),
    highlight,
    question: "이 흐름은 어떤가요?",
    answer: "답".repeat(80),
  };
}

function monthRows(count = 12) {
  return Array.from({ length: count }, () => ({
    keyword: "준비",
    tone: "steady",
  }));
}

function quarterRows(count = 4) {
  return Array.from({ length: count }, () => ({
    task: "한 가지 정하기",
  }));
}

function report(headings, overrides = {}, productSlug = "newyear") {
  const summaryHighlight = "요점";
  return {
    title: "신년 종합 결과",
    headline: "올해는 천천히 간다",
    summary: summaryHighlight + "요".repeat(48),
    summary_highlight: summaryHighlight,
    sections: headings.map((heading) => section(heading)),
    months: productSlug === "newyear" ? monthRows() : [],
    quarters: productSlug === "newyear" ? quarterRows() : [],
    closing: "올해는 천천히 가면 돼요.",
    ...overrides,
  };
}

test("신년 요청은 마고 말투와 2000-01-01 명식의 흐름을 담는다", () => {
  const request = requestOf(ask({}));
  assert.equal(REPORT_PROMPT_VERSION, "report-v6");
  assert.equal(request.schemaName, REPORT_SCHEMA_NAME);
  assert.equal(request.schemaName, "saju_report");
  assert.equal(request.schema, REPORT_SCHEMA);
  assert.equal(request.maxOutputTokens, 6000);
  assert.equal(request.temperature, 0.8);
  assert.equal(request.messages[0].role, "system");
  assert.equal(
    request.messages[0].content,
    `${COMMON_RULES}\n\n${CHARACTER_VOICE.mago()}\n\n${PRODUCT_GUIDE.newyear("2027년 신년운세")}`,
  );
  assert.match(request.messages[0].content, /마고할머니/);
  assert.match(request.messages[0].content, /2027년 신년운세/);
  assert.match(request.messages[0].content, /보래이/);
  assert.deepEqual(
    Array.from(
      request.messages[0].content.matchAll(/^\d\. (.+?):/gm),
      (match) => match[1],
    ).slice(-5),
    NEWYEAR_TOC,
  );

  const { data } = materialOf(request);
  assert.deepEqual(Object.keys(data), [
    "product",
    "toc",
    "gender",
    "age_band",
    "target_year",
    "pillars",
    "day_master",
    "elements",
    "ten_groups",
    "flags",
    "year_flows",
    "month_flows",
  ]);
  assert.equal(data.product, "2027년 신년운세");
  assert.deepEqual(data.toc, NEWYEAR_TOC);
  assert.equal(data.gender, "남성");
  assert.equal(data.age_band, "20대");
  assert.equal(data.target_year, 2027);
  assert.deepEqual(
    data.pillars.map((pillar) => pillar.position),
    ["연주", "월주", "일주", "시주"],
  );
  const day = data.pillars[2];
  assert.equal(day.hangul, "무오");
  assert.equal(day.hanja, "戊午");
  assert.equal(day.stem_ten_god, "일간");
  assert.equal(data.day_master.hangul, "무");
  assert.equal(data.day_master.hanja, "戊");
  assert.equal(data.day_master.element, "토");
  assert.equal(data.day_master.yin_yang, "양");
  assert.equal(data.elements.total, 8);
  assert.deepEqual(Object.keys(data.ten_groups), [
    "비겁",
    "식상",
    "재성",
    "관성",
    "인성",
  ]);
  assert.equal(data.flags.hour_unknown, false);
  assert.equal(data.year_flows.length, 1);
  assert.equal(data.year_flows[0].year, 2027);
  assert.equal(data.year_flows[0].hangul, "정미");
  assert.equal(data.year_flows[0].hanja, "丁未");
  assert.equal(data.month_flows.length, 12);
  assert.deepEqual(
    data.month_flows.map((month) => month.label),
    [
      "2월",
      "3월",
      "4월",
      "5월",
      "6월",
      "7월",
      "8월",
      "9월",
      "10월",
      "11월",
      "12월",
      "이듬해 1월",
    ],
  );
  for (const month of data.month_flows) {
    const [date] = month.start_seoul.split(" ");
    const [yearText, monthText] = date.split("-");
    const year = Number(yearText);
    const monthNumber = Number(monthText);
    const expected =
      year === 2028 && monthNumber === 1 ? "이듬해 1월" : `${monthNumber}월`;
    assert.equal(month.label, expected);
  }
  assert.equal(data.month_flows[0].hangul, "임인");
  assert.equal(data.month_flows[0].hanja, "壬寅");
  assert.match(
    data.month_flows[0].start_seoul,
    /^2027-\d{2}-\d{2} \d{2}:\d{2}$/,
  );
  assert.equal(Object.hasOwn(data.month_flows[0], "startUtcMs"), false);
});

test("신년운세 상품명에는 요청의 대상 연도가 들어간다", () => {
  const request = requestOf(ask({ targetYear: 2028 }));
  assert.match(request.messages[0].content, /상품: 2028년 신년운세/);
  assert.equal(materialOf(request).data.product, "2028년 신년운세");
});

test("연애 요청은 선녀 말투와 3년 흐름을 담는다", () => {
  const request = requestOf(
    ask({
      productSlug: "love-marriage",
      characterKey: "seonnyeo",
      toc: LOVE_TOC,
      gender: "female",
    }),
  );
  assert.equal(
    request.messages[0].content,
    `${COMMON_RULES}\n\n${CHARACTER_VOICE.seonnyeo()}\n\n${PRODUCT_GUIDE["love-marriage"]}`,
  );
  assert.match(request.messages[0].content, /선녀보살/);
  assert.match(request.messages[0].content, /연애·결혼 사주/);
  const { data, json } = materialOf(request);
  assert.equal(data.product, "연애·결혼 사주");
  assert.equal(data.gender, "여성");
  assert.deepEqual(
    data.year_flows.map((flow) => flow.year),
    [2027, 2028, 2029],
  );
  assert.equal(data.year_flows[0].hangul, "정미");
  assert.equal(data.year_flows[0].hanja, "丁未");
  assert.equal(Object.hasOwn(data, "month_flows"), false);
  assert.equal(json.includes("month_flows"), false);
});

test("정통 종합사주 요청은 도사 말투와 원국, 올해 세운만 담는다", () => {
  const request = requestOf(askTraditional());
  const prompt = request.messages[0].content;
  const guide = PRODUCT_GUIDE["traditional-saju"];
  assert.equal(
    prompt,
    `${COMMON_RULES}\n\n${CHARACTER_VOICE.dosa()}\n\n${guide}`,
  );
  assert.match(prompt, /캐릭터: 쪽집게도사/);
  assert.match(prompt, /차분한 합니다체/);
  assert.match(prompt, /시주를 추측하지 않는다/);
  assert.match(
    guide,
    /자료에 없는 간지나 날짜를 만들어 내지 않고, 수익이나 결과를 장담하지 않는다/,
  );
  assert.match(
    guide,
    /대운과 월별·분기별 풀이는 다루지 않으며 months와 quarters는 빈 배열로 둔다/,
  );
  assert.deepEqual(
    Array.from(guide.matchAll(/^\d\. (.+?):/gm), (match) => match[1]),
    TRADITIONAL_TOC,
  );

  const { data, json } = materialOf(request);
  const { month_flows: months, ...yearOnly } = materialOf(
    requestOf(ask({})),
  ).data;
  assert.equal(months.length, 12);
  assert.deepEqual(data, {
    ...yearOnly,
    product: "정통 종합사주",
    toc: TRADITIONAL_TOC,
  });
  assert.equal(json.includes("2000"), false);
  assert.deepEqual(
    data.year_flows.map((flow) => flow.year),
    [2027],
  );
});

test("정통 종합사주는 출생 시각을 모르면 시주를 자료에서 뺀다", () => {
  const chart = solarChart(2000, 1, 1, null, null);
  const { data } = materialOf(requestOf(askTraditional({ chart })));
  assert.equal(data.flags.hour_unknown, true);
  assert.equal(data.elements.total, 6);
  assert.deepEqual(
    data.pillars.map((pillar) => pillar.position),
    ["연주", "월주", "일주"],
  );
});

test("정통 종합사주 요청은 도사와 정해진 목차 순서를 요구한다", () => {
  for (const characterKey of ["mago", "seonnyeo"]) {
    assert.deepEqual(askTraditional({ characterKey }), {
      ok: false,
      error: "out_of_range",
    });
  }
  for (const [productSlug, toc] of [
    ["newyear", NEWYEAR_TOC],
    ["love-marriage", LOVE_TOC],
  ]) {
    assert.deepEqual(ask({ productSlug, toc, characterKey: "dosa" }), {
      ok: false,
      error: "out_of_range",
    });
  }
  assert.deepEqual(askTraditional({ toc: TRADITIONAL_TOC.slice(0, 4) }), {
    ok: false,
    error: "toc_count",
  });
  assert.deepEqual(askTraditional({ toc: [...TRADITIONAL_TOC].reverse() }), {
    ok: false,
    error: "heading_mismatch",
  });
});

test("정통 종합사주 모형 응답의 목차와 빈 달·분기 카드를 검사한다", async () => {
  const request = requestOf(askTraditional());
  const { toc } = materialOf(request).data;
  const response = await mockJson(request);
  assert.deepEqual(validateReportContent(response, toc, "traditional-saju"), {
    ok: true,
    warnings: [],
  });

  const sections = [...response.sections].reverse();
  const reordered = { ...response, sections };
  const reorderedToc = sections.map((item) => item.heading);
  for (const headings of [toc, reorderedToc]) {
    assert.deepEqual(
      validateReportContent(reordered, headings, "traditional-saju"),
      { ok: false, reason: "heading_mismatch" },
    );
  }

  for (const [extra, reason] of [
    [{ months: monthRows(1) }, "months_count"],
    [{ quarters: quarterRows(1) }, "quarters_count"],
    [{ major_flows: [] }, "invalid_shape"],
    [{ months: undefined }, "invalid_shape"],
  ]) {
    assert.deepEqual(
      validateReportContent({ ...response, ...extra }, toc, "traditional-saju"),
      { ok: false, reason },
    );
  }
});

test("시간을 모르면 시주를 빼고 모름 표시를 남긴다", () => {
  const unknown = requestOf(ask({ chart: solarChart(2000, 1, 1, null, null) }));
  const unknownData = materialOf(unknown).data;
  assert.equal(unknownData.flags.hour_unknown, true);
  assert.equal(unknownData.flags.term_day_unknown_time, false);
  assert.equal(
    unknownData.pillars.some((pillar) => pillar.position === "시주"),
    false,
  );
  assert.equal(unknownData.pillars.length, 3);
  assert.equal(unknownData.elements.total, 6);

  const termDay = requestOf(
    ask({
      chart: solarChart(2024, 2, 4, null, null),
      birthYear: 1990,
    }),
  );
  const termData = materialOf(termDay).data;
  assert.equal(termData.flags.hour_unknown, true);
  assert.equal(termData.flags.term_day_unknown_time, true);
  assert.equal(
    termData.pillars.some((pillar) => pillar.position === "시주"),
    false,
  );
});

test("명식 자료에 생년월일 원문과 양력·표준시를 넣지 않는다", () => {
  const { json } = materialOf(requestOf(ask({})));
  assert.equal(json.includes("2000-01-01"), false);
  assert.equal(json.includes("2000"), false);
  assert.equal(json.includes("solar"), false);
  assert.equal(json.includes("standardTime"), false);
  assert.equal(json.includes("standard_time"), false);
});

test("나이대는 10살 단위이고 경계는 10대와 70대 이상이다", () => {
  function band(birthYear) {
    return materialOf(requestOf(ask({ birthYear }))).data.age_band;
  }
  assert.equal(band(2008), "10대");
  assert.equal(band(2007), "20대");
  assert.equal(band(1952), "70대 이상");
});

test("결과지 검사는 목차 5개와 글자 수를 지킨다", () => {
  assert.deepEqual(
    validateReportContent(report(NEWYEAR_TOC), NEWYEAR_TOC, "newyear"),
    { ok: true, warnings: [] },
  );

  const fourSections = report(NEWYEAR_TOC.slice(0, 4));
  assert.equal(
    validateReportContent(fourSections, NEWYEAR_TOC, "newyear").ok,
    false,
  );

  const renamed = report(NEWYEAR_TOC);
  renamed.sections[1] = section("다른 제목");
  const heading = validateReportContent(renamed, NEWYEAR_TOC, "newyear");
  assert.equal(heading.ok, false);
  if (!heading.ok) assert.equal(heading.reason, "heading_mismatch");

  const shortBody = report(NEWYEAR_TOC);
  shortBody.sections[0] = section(NEWYEAR_TOC[0], 100);
  const body = validateReportContent(shortBody, NEWYEAR_TOC, "newyear");
  assert.equal(body.ok, false);
  if (!body.ok) assert.equal(body.reason, "body_length");

  const emptyClosing = report(NEWYEAR_TOC, { closing: "" });
  const closing = validateReportContent(emptyClosing, NEWYEAR_TOC, "newyear");
  assert.equal(closing.ok, false);
  if (!closing.ok) assert.equal(closing.reason, "empty_text");

  const longBody = report(NEWYEAR_TOC);
  longBody.sections[0] = section(NEWYEAR_TOC[0], 1200);
  assert.equal(
    validateReportContent(longBody, NEWYEAR_TOC, "newyear").ok,
    true,
  );
  longBody.sections[0] = section(NEWYEAR_TOC[0], 1201);
  assert.equal(
    validateReportContent(longBody, NEWYEAR_TOC, "newyear").ok,
    false,
  );
});

test("결과지 v6 프롬프트는 분기 기준과 금융·건강 규칙을 담는다", () => {
  assert.equal(REPORT_PROMPT_VERSION, "report-v6");
  assert.match(COMMON_RULES, /11\. headline은 그 해를 한 줄로 말하는/);
  assert.match(
    COMMON_RULES,
    /본문의 한 구절\(문장 전체가 아니라 핵심 구절\)을 글자 그대로 옮긴다\(30자 이내\)/,
  );
  assert.match(COMMON_RULES, /1분기 2~4월, 2분기 5~7월, 3분기 8~10월/);
  assert.match(COMMON_RULES, /4분기 11월~이듬해 1월/);
  assert.match(COMMON_RULES, /"1~3월" 같은 달력 분기를 쓰지 않는다/);
  assert.match(
    COMMON_RULES,
    /14\. 예금·적금·주식·코인·보험 같은 구체적 금융상품이나 투자를 권하지 않는다/,
  );
  assert.match(COMMON_RULES, /15\. 건강은 .* 같은 일반 조언까지만 쓴다/);
  assert.match(
    PRODUCT_GUIDE.newyear("2027년 신년운세"),
    /달 이름은 "양력 2월\(입춘 뒤\)"/,
  );
});

test("신년 결과지 프롬프트는 달력 분기 대신 1분기(2~4월)를 쓴다", () => {
  const prompt = PRODUCT_GUIDE.newyear("2027년 신년운세");
  assert.equal(prompt.includes("1~3월"), false);
  assert.equal(prompt.includes("10~12월"), false);
  assert.match(prompt, /1분기\(2~4월\)/);
});

test("v6은 자기소개와 근거 반복을 막고 첫 문장에 장의 핵심을 둔다", () => {
  assert.match(COMMON_RULES, /어디에도 자기소개를 넣지 않는다/);
  assert.match(COMMON_RULES, /사람인 척하거나 실제 인물이라고 주장하지 않는다/);
  assert.match(COMMON_RULES, /같은 세운.*두 장 이상에서 되풀이하지 않는다/);
  assert.match(COMMON_RULES, /첫 문장은 그 장의 핵심을 한 문장으로/);
  assert.match(COMMON_RULES, /같은 문장에서 생활 말로/);
  assert.match(COMMON_RULES, /각 장의 highlight 한 곳만/);
  assert.doesNotMatch(COMMON_RULES, /숨기지 않는다/);
  assert.match(
    COMMON_RULES,
    /달마다의 흐름" 첫 문장은 그해에 힘을 쓸 달과 조심할 달/,
  );
  assert.match(COMMON_RULES, /절기 기준 설명은 첫 문장으로 쓰지 않는다/);
  assert.match(COMMON_RULES, /원국 대신 "타고난 사주"/);
  assert.match(PRODUCT_GUIDE.newyear("2027년 신년운세"), /힘을 쓸 달과 조심할 달/);
  assert.match(
    PRODUCT_GUIDE["traditional-saju"],
    /일간과 타고난 사주의 오행 분포/,
  );
  assert.equal(
    PRODUCT_GUIDE["traditional-saju"].match(/올해 세운/g)?.length,
    1,
  );
});

test("꾸밈 칸이 틀려도 결과지 전체는 통과하고 경고만 남긴다", () => {
  const decorated = report(NEWYEAR_TOC);
  decorated.sections[0].highlight = "나".repeat(44);
  decorated.months = monthRows(11);
  decorated.quarters = quarterRows(3);
  const result = validateReportContent(decorated, NEWYEAR_TOC, "newyear");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.warnings, [
      "highlight_length",
      "highlight_not_in_body",
      "months_count",
      "quarters_count",
    ]);
  }

  const longHeadline = report(NEWYEAR_TOC, { headline: "가".repeat(41) });
  const headline = validateReportContent(longHeadline, NEWYEAR_TOC, "newyear");
  assert.equal(headline.ok, true);
  if (headline.ok) assert.deepEqual(headline.warnings, ["headline_length"]);

  const badTone = report(NEWYEAR_TOC);
  badTone.months[0] = { keyword: "준비", tone: "great" };
  const tone = validateReportContent(badTone, NEWYEAR_TOC, "newyear");
  assert.equal(tone.ok, true);
  if (tone.ok) assert.ok(tone.warnings.includes("month_tone"));

  const missingSummary = report(NEWYEAR_TOC, {
    summary_highlight: "다른점",
  });
  const summaryHighlight = validateReportContent(
    missingSummary,
    NEWYEAR_TOC,
    "newyear",
  );
  assert.equal(summaryHighlight.ok, true);
  if (summaryHighlight.ok) {
    assert.ok(
      summaryHighlight.warnings.includes("summary_highlight_not_in_summary"),
    );
  }

  const love = report(LOVE_TOC, {}, "love-marriage");
  assert.deepEqual(validateReportContent(love, LOVE_TOC, "love-marriage"), {
    ok: true,
    warnings: [],
  });
  love.months = monthRows(1);
  love.quarters = quarterRows(1);
  const loveMonths = validateReportContent(love, LOVE_TOC, "love-marriage");
  assert.equal(loveMonths.ok, true);
  if (loveMonths.ok) {
    assert.deepEqual(loveMonths.warnings, ["months_count", "quarters_count"]);
  }
});

test("결과지 스키마의 객체는 여분 칸 없이 모든 칸을 필수로 둔다", () => {
  const objects = [];
  function walk(schema) {
    assert.ok(["string", "array", "object"].includes(schema.type));
    if (schema.type === "object") {
      assert.equal(schema.additionalProperties, false);
      const keys = Object.keys(schema.properties);
      assert.deepEqual(schema.required, keys);
      objects.push(schema);
      for (const key of keys) walk(schema.properties[key]);
    }
    if (schema.type === "array") walk(schema.items);
  }
  walk(REPORT_SCHEMA);
  assert.equal(objects.length, 4);
  assert.deepEqual(REPORT_SCHEMA.required, [
    "title",
    "headline",
    "summary",
    "summary_highlight",
    "sections",
    "months",
    "quarters",
    "closing",
  ]);
  assert.deepEqual(REPORT_SCHEMA.properties.months.items.properties.tone.enum, [
    "good",
    "steady",
    "care",
  ]);
});

test("목차가 5개가 아니거나 범위 밖이면 예외 없이 거절한다", () => {
  const chart = solarChart(2000, 1, 1, 12, 0);
  const base = {
    productSlug: "newyear",
    characterKey: "mago",
    toc: NEWYEAR_TOC,
    chart,
    gender: "male",
    targetYear: 2027,
    birthYear: 2000,
  };
  assert.deepEqual(
    buildReportRequest({ ...base, toc: NEWYEAR_TOC.slice(0, 4) }),
    { ok: false, error: "toc_count" },
  );
  assert.equal(buildReportRequest({ ...base, targetYear: 1899 }).ok, false);
  assert.equal(buildReportRequest({ ...base, birthYear: 2030 }).ok, false);
  assert.equal(
    buildReportRequest({
      ...base,
      productSlug: "love-marriage",
      toc: LOVE_TOC,
      targetYear: 2099,
    }).ok,
    false,
  );
  assert.equal(buildReportRequest(null).ok, false);
});
