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
        if (name === "server-only") return {};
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

const { buildPreviewText } = loadTree("../lib/ai-saju/preview-text.ts");
const { previewSaju } = loadTree("../lib/ai-saju/preview-actions.ts");
const { calculateSaju } = loadTree("../lib/saju/index.ts");
const { sajuErrorMessage } = loadTree("../lib/ai-saju/order-rules.ts");

const DATE_MESSAGE = "없는 날짜예요. 생년월일을 다시 확인해 주세요.";
const CONSENT_MESSAGE = "개인정보 수집·이용에 동의해 주세요.";

function fields(overrides = {}) {
  return {
    productSlug: "traditional-saju",
    calendar: "solar",
    year: "2024",
    month: "2",
    day: "4",
    hour: "10",
    minute: "30",
    gender: "female",
    consent: "on",
    ...overrides,
  };
}

function toForm(values) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    form.set(key, String(value));
  }
  return form;
}

async function preview(overrides = {}) {
  const result = await previewSaju(null, toForm(fields(overrides)));
  assert.equal(result.ok, true);
  return result.preview;
}

test("8글자의 실제 오행과 단독 최다 및 0개를 보여 준다", async () => {
  const result = await preview();
  assert.equal(result.elementTotal, 8);
  assert.deepEqual(result.elements, {
    wood: 2,
    fire: 2,
    earth: 3,
    metal: 0,
    water: 1,
  });
  assert.deepEqual(result.pillars, [
    {
      position: "시주",
      glyphs: {
        stem: { hanja: "丁", hangul: "정", element: "fire" },
        branch: { hanja: "巳", hangul: "사", element: "fire" },
      },
    },
    {
      position: "일주",
      glyphs: {
        stem: { hanja: "戊", hangul: "무", element: "earth" },
        branch: { hanja: "戌", hangul: "술", element: "earth" },
      },
    },
    {
      position: "월주",
      glyphs: {
        stem: { hanja: "乙", hangul: "을", element: "wood" },
        branch: { hanja: "丑", hangul: "축", element: "earth" },
      },
    },
    {
      position: "연주",
      glyphs: {
        stem: { hanja: "癸", hangul: "계", element: "water" },
        branch: { hanja: "卯", hangul: "묘", element: "wood" },
      },
    },
  ]);
  assert.equal(result.termDayNotice, false);
  assert.equal(
    result.text.distribution,
    "여덟 글자에서 토(土)가 세 글자로 가장 많습니다.",
  );
  assert.match(result.text.dayMaster, /무토\(戊土\).*큰 산이나 넓은 땅/);
  assert.match(result.text.dailyAction, /내일도 쓸 물건 하나/);
  assert.match(
    result.text.zeroExplanation,
    /표에 보이는 여덟 글자에서 금\(金\)/,
  );
});

test("승인 시안의 임수 명식은 목·화·토를 이어 쓰는 생활 예시를 보여 준다", async () => {
  const result = await preview({ year: "1994", month: "5", day: "16" });
  assert.equal(result.elementTotal, 8);
  assert.deepEqual(result.elements, {
    wood: 3,
    fire: 2,
    earth: 2,
    metal: 0,
    water: 1,
  });
  assert.match(result.text.dayMaster, /임수\(壬水\).*넓은 바다나 큰 강/);
  assert.match(result.text.distribution, /목\(木\)이 세 글자로 가장 많습니다/);
  assert.match(result.text.example, /목은 배움과 확장, 화는 실행, 토는 정리/);
  assert.match(
    result.text.example,
    /방법 두세 가지를 메모하고, 방법 하나를 짧게 시험하고, 다음에 이어서 할 일을 달력에 기록/,
  );
  assert.match(
    result.text.zeroExplanation,
    /표에 보이는 여덟 글자에서 금\(金\)/,
  );
  assert.match(result.text.zeroExplanation, /글자의 자리와 태어난 계절/);
});

test("시각 미상은 시·분이 함께 와도 시주 없이 6글자만 세고 절기 경계를 알린다", async () => {
  const result = await preview({ timeUnknown: "on" });
  assert.equal(result.elementTotal, 6);
  assert.deepEqual(result.elements, {
    wood: 2,
    fire: 0,
    earth: 3,
    metal: 0,
    water: 1,
  });
  assert.deepEqual(result.pillars[0], { position: "시주", glyphs: null });
  assert.equal(result.termDayNotice, true);
  assert.match(result.birthLabel, /시간 모름/);
  assert.equal(
    result.text.distribution,
    "출생 시각을 몰라 날짜로 계산한 여섯 글자에서 토(土)가 세 글자로 가장 많습니다.",
  );
  assert.match(
    result.text.zeroExplanation,
    /표에 보이는 여섯 글자에서 화\(火\), 금\(金\)/,
  );
  assert.match(
    result.text.example,
    /방법 두세 가지를 메모하고, 다음에 이어서 할 일을 달력에 기록/,
  );
  assert.doesNotMatch(result.text.example, /시험|걸린 시간/);
});

test("세 상품의 기존 풀이에서 명식과 최다 동률을 모두 보여 주고 말투를 유지한다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-09-30T14:59:59Z"),
  });
  const date = { month: "6", day: "16" };
  const traditional = await preview(date);
  const newyear = await preview({ ...date, productSlug: "newyear" });
  const love = await preview({ ...date, productSlug: "love-marriage" });
  for (const result of [traditional, newyear, love]) {
    assert.equal(result.elementTotal, 8);
    assert.deepEqual(result.elements, {
      wood: 1,
      fire: 2,
      earth: 1,
      metal: 2,
      water: 2,
    });
    assert.deepEqual(result.pillars, traditional.pillars);
    assert.match(
      result.text.distribution,
      /화\(火\), 금\(金\), 수\(水\)가 각각 두 글자로 가장 많/,
    );
    assert.equal(result.text.zeroExplanation, null);
    assert.match(
      result.text.example,
      /수는 관찰과 탐색, 화는 실행, 금은 기준 세우기/,
    );
    assert.match(
      result.text.example,
      /경험을 참고하고, 방법 하나를 짧게 시험하고, 연습에 걸린 시간을 기준으로 다음 연습 방법을 결정/,
    );
    assert.match(result.text.dayMaster, /신금\(辛金\).*다듬어진 보석/);
  }
  assert.equal(traditional.characterKey, "dosa");
  assert.match(traditional.text.dayMaster, /비유합니다\.$/);
  assert.equal(newyear.characterKey, "mago");
  assert.equal(newyear.text.newYear, undefined);
  assert.match(newyear.text.dayMaster, /^니가/);
  assert.match(newyear.text.example, /보래이\.$/);
  assert.match(newyear.text.dailyAction, /보래이\.$/);
  assert.equal(love.characterKey, "seonnyeo");
  assert.match(love.text.dayMaster, /비유해요\.$/);
  assert.match(love.text.example, /비유해요\./);
  assert.match(love.text.dailyAction, /한 문장으로 적어 보세요\.$/);
});

test("정통 종합사주 일간 10 × 최다 오행 5 조합을 생활 장면으로 풀어 쓴다", () => {
  const stems = [..."戊己庚辛壬癸甲乙丙丁"];
  const keys = ["wood", "fire", "earth", "metal", "water"];
  const labels = ["일·직업", "재물", "사람·관계", "문서·계약"];
  const forbidden =
    /반드시|절대|무조건|100%|질병|병에 걸|발병|사고|죽음|사망|이혼|소송|주식|코인|투자|금액|수익률|진단|치료|서명하[라세]|건강|법률|\d[\d,]*\s*원|\d+\s*(?:원|만원)/;
  const allFields = new Set();
  const headlines = new Set();
  for (const [index, stem] of stems.entries()) {
    const base = calculateSaju({
      calendar: "solar",
      year: 2024,
      month: 2,
      day: 4 + index,
      hour: 10,
      minute: 30,
    });
    assert.equal(base.ok, true);
    const { chart } = base;
    assert.equal(chart.day.stem, stem);
    for (const key of keys) {
      const elements = { wood: 1, fire: 1, earth: 1, metal: 1, water: 1 };
      elements[key] = 4;
      const preview = buildPreviewText({ ...chart, elements }, "dosa");
      const { headline, birthSeason, strengths, fatigue, fields } =
        preview.traditional;
      headlines.add(headline);
      allFields.add(JSON.stringify(fields));
      assert.match(headline, /사람입니다\.$/);
      assert.doesNotMatch(headline, /사람입니다\..+/);
      assert.match(birthSeason, index === 0 ? /겨울에 태어난/ : /봄에 태어난/);
      assert.equal(strengths.length, 2);
      assert.equal(fatigue.length, 2);
      assert.deepEqual(
        fields.map(({ label }) => label),
        labels,
      );
      for (const { text } of fields) {
        assert.match(text, /^[^.]+니다\.( [^.]+니다\.)?$/);
      }
      for (const line of [...strengths, ...fatigue, preview.dailyAction]) {
        assert.match(line, /^[^.]+니다\.$/);
      }
      assert.match(preview.dailyAction, /보시면 좋겠습니다\.$/);
      assert.doesNotMatch(
        JSON.stringify({ ...preview.traditional, action: preview.dailyAction }),
        forbidden,
      );
    }
  }
  assert.equal(headlines.size, 50);
  assert.equal(allFields.size, 50);
});

test("정통 종합사주는 계절에 맞춰 총평을 바꾸고 최다 동률은 월지와 일간부터 살핀다", () => {
  const input = {
    calendar: "solar",
    year: 1994,
    month: 5,
    day: 16,
    hour: 10,
    minute: 30,
  };
  const { chart } = calculateSaju(input);
  assert.equal(chart.day.stem, "壬");
  assert.equal(chart.month.branch, "巳");
  const scenes = new Set();
  for (const [month, season] of [
    [3, "봄"],
    [5, "여름"],
    [9, "가을"],
    [12, "겨울"],
  ]) {
    const { chart: seasonalChart } = calculateSaju({ ...input, month });
    const { traditional } = buildPreviewText(
      { ...chart, month: seasonalChart.month },
      "dosa",
    );
    assert.match(traditional.birthSeason, new RegExp(`^${season}에 태어난`));
    scenes.add(traditional.headline);
  }
  assert.equal(scenes.size, 4);

  for (const [elements, shared, scene] of [
    [
      { wood: 3, fire: 3, earth: 0, metal: 1, water: 1 },
      /목\(木\), 화\(火\)/,
      /실마리가 보이면 한 번 직접 해 보는/,
    ],
    [
      { wood: 3, fire: 1, earth: 1, metal: 0, water: 3 },
      /목\(木\), 수\(水\)/,
      /경험담에서 다음 길을 찾는/,
    ],
    [
      { wood: 0, fire: 1, earth: 3, metal: 3, water: 1 },
      /토\(土\), 금\(金\)/,
      /여러 갈래를 한 일정 안에 넣어 정리하는/,
    ],
  ]) {
    const text = buildPreviewText({ ...chart, elements }, "dosa");
    assert.match(text.distribution, shared);
    assert.match(text.traditional.headline, scene);
  }
});

test("정통 종합사주 가상 두 명의 무료 총평과 분야별 맛보기가 다르다", async () => {
  const timed = await preview({ year: "1994", month: "5", day: "16" });
  const leap = await preview({
    calendar: "lunar",
    year: "1995",
    month: "8",
    day: "1",
    leapMonth: "on",
    hour: "9",
    gender: "male",
  });
  assert.equal(timed.birthLabel, "양력 1994년 5월 16일 · 10시 30분 · 여성");
  assert.equal(leap.birthLabel, "음력 1995년 윤8월 1일 · 9시 30분 · 남성");
  assert.notEqual(
    timed.text.traditional.headline,
    leap.text.traditional.headline,
  );
  assert.notDeepEqual(
    timed.text.traditional.fields,
    leap.text.traditional.fields,
  );
  for (const productSlug of ["newyear", "love-marriage"]) {
    const { text } = await preview({ productSlug });
    assert.equal(text.traditional, undefined);
  }
});

test("2027년 정미 세운의 정·미 십신을 일간 열 가지에 맞게 풀어 쓴다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-09-30T15:00:00Z"),
  });
  // 2024-02-04부터 열흘은 무토부터 시작한다. 미(未)의 본기는 기토(己)다.
  const expected = [
    ["戊", "경험자가", "맡을 몫"],
    ["己", "낯선 자료", "같은 편"],
    ["庚", "정식 담당", "막힌 곳"],
    ["辛", "빠진 자리", "실마리"],
    ["壬", "다음번에도", "정식으로 맡아"],
    ["癸", "다른 곳에서 온 제안", "빈자리를 메워"],
    ["甲", "다른 방법", "정해진 때마다"],
    ["乙", "연습 삼아", "다음 일로 이어질 소식"],
    ["丙", "같이 하자는", "굳어 있던 방식"],
    ["丁", "비슷한 일을", "다시 해 달라"],
  ];
  const headlines = new Set();
  for (const [index, [stem, stemTheme, branchTheme]] of expected.entries()) {
    const { pillars, text } = await preview({
      day: String(4 + index),
      productSlug: "newyear",
    });
    assert.equal(pillars[1].glyphs.stem.hanja, stem);
    const reading = text.newYear;
    assert.ok(reading.headline);
    headlines.add(reading.headline);
    assert.ok(reading.fields[0].text.includes(stemTheme));
    assert.match(reading.overview, new RegExp(`정미.*${branchTheme}`));
  }
  assert.equal(headlines.size, 10);
  assert.equal((await preview()).text.newYear, undefined);
  assert.equal(
    (await preview({ productSlug: "love-marriage" })).text.newYear,
    undefined,
  );
});

test("일간 10 × 최다 오행 5 × 0글자 유무 2 조합을 만들고 문장과 어미를 검증한다", () => {
  const stems = [..."戊己庚辛壬癸甲乙丙丁"];
  const keys = ["wood", "fire", "earth", "metal", "water"];
  const labels = ["목(木)", "화(火)", "토(土)", "금(金)", "수(水)"];
  const headlines = new Set();
  const overviews = new Set();
  const fields = [new Set(), new Set(), new Set(), new Set()];
  for (const [index, stem] of stems.entries()) {
    const { chart } = calculateSaju({
      calendar: "solar",
      year: 2024,
      month: 2,
      day: 4 + index,
      hour: 10,
      minute: 30,
    });
    assert.equal(chart.day.stem, stem);
    for (const [main, label] of labels.entries()) {
      for (const hasGap of [false, true]) {
        const counts = hasGap ? [4, 2, 1, 1, 0] : [4, 1, 1, 1, 1];
        const elements = Object.fromEntries(
          keys.map((key, i) => [
            key,
            counts[(i - main + keys.length) % keys.length],
          ]),
        );
        const { dailyAction, ...text } = buildPreviewText(
          { ...chart, elements },
          "mago",
          true,
        );
        const {
          headline,
          overview,
          fields: previews,
          firstHalf,
          secondHalf,
          reportTeaser,
        } = text.newYear;
        headlines.add(headline);
        overviews.add(overview);
        assert.ok(overview.includes(stem));
        assert.ok(overview.includes(`${label} 4글자`));
        assert.match(overview, index === 0 ? /겨울에 태어난/ : /봄에 태어난/);
        assert.equal(Boolean(text.zeroExplanation), hasGap);
        assert.deepEqual(
          previews.map(({ label }) => label),
          ["일·공부", "돈", "사람·인연", "마음"],
        );
        previews.forEach(({ text }, i) => fields[i].add(text));
        assert.match(firstHalf, /봄.*여름/);
        assert.match(secondHalf, /여름.*겨울/);
        assert.match(reportTeaser, /결과지에서 달마다/);
        assert.match(dailyAction, /보래이\.$/);
        assert.doesNotMatch(
          JSON.stringify(text),
          /보[라래]이|말그래이|해 봐라/,
        );
        assert.doesNotMatch(
          JSON.stringify({ ...text, dailyAction }),
          /반드시|절대|무조건|100%|질병|병에 걸|사고|죽음|사망|이혼|소송|주식|코인|투자|\d+\s*(?:원|만원)/,
        );
        const endings = [
          headline,
          overview,
          ...previews.map(({ text }) => text),
          firstHalf,
          secondHalf,
          reportTeaser,
          text.zeroExplanation,
          dailyAction,
        ]
          .filter(Boolean)
          .flatMap((line) => line.match(/[^.!?]+[.!?]/g) ?? [])
          .map(
            (line) =>
              line.match(/(보래이|[데대]이|겠다|아이가|끼다|다)[.!?]$/)?.[1],
          )
          .map((ending) => (ending === "대이" ? "데이" : ending));
        assert.ok(endings.every(Boolean));
        assert.ok(
          endings.every(
            (ending, index) =>
              index < 2 ||
              ending !== endings[index - 1] ||
              ending !== endings[index - 2],
          ),
        );
      }
    }
  }
  assert.equal(headlines.size, 50);
  assert.equal(overviews.size, 100);
  for (const texts of fields) assert.equal(texts.size, 100);
});

test("2027년 신년 풀이에서 입춘 기준 계절과 양력·시각 미상·음력 윤달 오행을 보여 준다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-02-01T00:00:00Z"),
  });
  const timed = await preview({
    productSlug: "newyear",
    year: "1994",
    month: "5",
    day: "16",
  });
  assert.match(timed.text.newYear.overview, /여름에 태어난 임수/);
  assert.match(timed.text.newYear.overview, /목\(木\) 3글자/);
  assert.match(timed.text.zeroExplanation, /금\(金\)/);

  const unknown = await preview({
    productSlug: "newyear",
    year: "1988",
    month: "11",
    day: "3",
    timeUnknown: "on",
    gender: "male",
  });
  assert.equal(unknown.elementTotal, 6);
  assert.match(unknown.text.newYear.overview, /가을에 태어난/);

  const leap = await preview({
    productSlug: "newyear",
    calendar: "lunar",
    year: "2020",
    month: "4",
    day: "1",
    leapMonth: "on",
    timeUnknown: "on",
    gender: "male",
  });
  assert.match(leap.birthLabel, /음력 2020년 윤4월 1일/);
  assert.match(leap.text.newYear.overview, /여름에 태어난/);
  assert.equal(leap.elementTotal, 6);
  const readings = [timed, unknown, leap].map(({ text }) => text.newYear);
  assert.equal(new Set(readings.map(({ headline }) => headline)).size, 3);
  assert.equal(new Set(readings.map(({ overview }) => overview)).size, 3);
  assert.equal(
    new Set(readings.map(({ fields }) => JSON.stringify(fields))).size,
    3,
  );
});

test("신년운세 상품 목차는 유료 결과지 생성 규칙의 섹션 제목과 순서가 같다", () => {
  const { PRODUCT_GUIDE } = loadTree("../lib/ai-saju/report/prompt-text.ts");
  const migration = readFileSync(
    new URL(
      "../supabase/migrations/20261203130000_saju_products.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const toc = JSON.parse(
    migration.match(/'newyear',[\s\S]*?'(\[[^\r\n]*\])'::jsonb/)[1],
  );
  const headings = Array.from(
    PRODUCT_GUIDE.newyear("2027년 신년운세").matchAll(/^\d+\. ([^:]+):/gm),
    ([, heading]) => heading,
  );
  assert.equal(headings.length, 5);
  assert.deepEqual(toc, headings);
});

test("다섯 오행의 값과 실제 글자 수가 맞을 때만 문안을 만든다", () => {
  const { chart } = calculateSaju({
    calendar: "solar",
    year: 2024,
    month: 2,
    day: 4,
    hour: 10,
    minute: 30,
  });
  assert.ok(buildPreviewText(chart, "dosa"));
  for (const elementTotal of [0, 6, 7, 10]) {
    assert.equal(buildPreviewText({ ...chart, elementTotal }, "dosa"), null);
  }
  for (const values of [
    { wood: undefined },
    { wood: 1 },
    { wood: -1, earth: 6 },
    { wood: 1.5, earth: 3.5 },
  ]) {
    const elements = { ...chart.elements, ...values };
    assert.equal(buildPreviewText({ ...chart, elements }, "dosa"), null);
  }
});

test("목이나 금이 최다 목록의 끝에 오면 받침에 맞는 조사를 쓴다", () => {
  const { chart } = calculateSaju({
    calendar: "solar",
    year: 2024,
    month: 2,
    day: 4,
    hour: 10,
    minute: 30,
  });
  for (const [elements, expected] of [
    [{ wood: 3, fire: 2, earth: 2, metal: 0, water: 1 }, "목(木)이 세 글자로"],
    [{ wood: 2, fire: 1, earth: 0, metal: 3, water: 2 }, "금(金)이 세 글자로"],
  ]) {
    const text = buildPreviewText({ ...chart, elements }, "dosa");
    assert.ok(text.distribution.includes(expected), expected);
  }
});

test("열 가지 일간을 날짜로 계산해 전통적 비유를 보여 준다", async () => {
  const expected = [
    ["무토(戊土)", "큰 산이나 넓은 땅"],
    ["기토(己土)", "곡식을 키우는 밭"],
    ["경금(庚金)", "단단한 바위나 쇠"],
    ["신금(辛金)", "다듬어진 보석"],
    ["임수(壬水)", "넓은 바다나 큰 강"],
    ["계수(癸水)", "비나 이슬"],
    ["갑목(甲木)", "큰 나무"],
    ["을목(乙木)", "풀과 꽃"],
    ["병화(丙火)", "하늘의 해"],
    ["정화(丁火)", "촛불이나 등불"],
  ];
  for (const [index, [name, metaphor]] of expected.entries()) {
    const result = await preview({ day: String(4 + index) });
    assert.equal(
      result.text.dayMaster,
      `태어난 날의 첫 글자인 일간은 ${name}입니다. 사주에서는 ${metaphor}에 비유합니다.`,
    );
  }
});

test("태어난 표기는 디자인 03 형식이다", async () => {
  const result = await preview({
    year: "1990",
    month: "5",
    day: "13",
    timeUnknown: "on",
    gender: "male",
  });
  assert.equal(result.birthLabel, "양력 1990년 5월 13일 · 시간 모름 · 남성");
  const timed = await preview({
    year: "1992",
    month: "8",
    day: "15",
    timeUnknown: "false",
    hour: "14",
    minute: "30",
    gender: "female",
  });
  assert.equal(timed.birthLabel, "양력 1992년 8월 15일 · 14시 30분 · 여성");
  const leap = await preview({
    calendar: "lunar",
    year: "2020",
    month: "4",
    day: "1",
    leapMonth: "on",
    timeUnknown: "on",
    gender: "male",
  });
  assert.equal(leap.birthLabel, "음력 2020년 윤4월 1일 · 시간 모름 · 남성");
});

test("동의가 없으면 미리보기를 만들지 않는다", async () => {
  const result = await previewSaju(
    null,
    toForm(fields({ consent: undefined })),
  );
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, { consent: CONSENT_MESSAGE });
  assert.equal("preview" in result, false);
});

test("없는 날짜는 생년월일 오류 메시지를 돌려준다", async () => {
  const result = await previewSaju(null, toForm(fields({ day: "30" })));
  assert.equal(result.ok, false);
  assert.equal(sajuErrorMessage("invalid_date"), DATE_MESSAGE);
  assert.deepEqual(result.errors, { birth: DATE_MESSAGE });
  assert.equal("preview" in result, false);
});

test("미리보기 파일은 DB와 로그를 부르지 않는다", () => {
  for (const path of [
    "../lib/ai-saju/preview-actions.ts",
    "../lib/ai-saju/preview-calculation.ts",
    "../lib/ai-saju/preview-text.ts",
    "../lib/ai-saju/newyear-preview-copy.ts",
    "../lib/ai-saju/traditional-preview-copy.ts",
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8").replace(
      /\r\n/g,
      "\n",
    );
    assert.equal(source.includes("createAdminClient"), false, path);
    assert.equal(source.includes("supabase"), false, path);
    assert.equal(source.includes("usage-log"), false, path);
    assert.equal(source.includes("generateJson"), false, path);
    assert.equal(source.includes("console."), false, path);
  }
  const action = readFileSync(
    new URL("../lib/ai-saju/preview-actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(action, /"use server"/);
  assert.equal(typeof previewSaju, "function");
});
