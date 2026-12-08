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

const { buildPreviewText } = loadTree("../lib/ai-saju/preview-text.ts");
const { previewSaju } = loadTree("../lib/ai-saju/preview-actions.ts");
const { calculateSaju } = loadTree("../lib/saju/index.ts");
const { sajuErrorMessage } = loadTree("../lib/ai-saju/order-rules.ts");

const MAGO_EXAMPLE =
  "니는 넓은 땅(무토)이다. 입력한 정보로 보면 불과 쇠 기운이 두드러지고 물 기운은 적다. 바쁠 땐 쉬는 시간도 미리 챙겨 두래이.";
const SEONNYEO_EXAMPLE =
  "당신은 넓은 땅(무토)의 기운을 타고났어요. 입력한 정보로 보면 불과 쇠 기운이 넉넉하고 물 기운은 조금 아쉬워요. 가끔은 혼자 쉬며 마음을 고요히 하는 시간이 필요해요.";
const DAY_MASTER =
  "나를 뜻하는 글자(일간)는 무토(戊土), 큰 산이나 넓은 땅 같은 흙의 기운이에요.";
const DATE_MESSAGE = "없는 날짜예요. 생년월일을 다시 확인해 주세요.";
const CONSENT_MESSAGE = "개인정보 수집·이용에 동의해 주세요.";

function counts(wood, fire, earth, metal, water) {
  return { wood, fire, earth, metal, water };
}

function chartOf(stem, elements) {
  return {
    year: { stem: "庚", branch: "午" },
    month: { stem: "辛", branch: "巳" },
    day: { stem, branch: "寅" },
    hour: null,
    elements,
    elementTotal: 6,
    solar: { year: 1990, month: 5, day: 13 },
    standardTime: {
      year: 1990,
      month: 5,
      day: 13,
      hour: null,
      minute: null,
    },
    flags: {
      dstAdjusted: false,
      lateNightNextDay: false,
      termDayUnknownTime: false,
    },
    version: "saju-calc-v1",
  };
}

function fields(overrides = {}) {
  return {
    productSlug: "newyear",
    calendar: "solar",
    year: "1990",
    month: "5",
    day: "13",
    timeUnknown: "on",
    gender: "male",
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

test("양력 1990-05-13 시간 모름 남은 마고 문장과 같다", async () => {
  const result = await preview();
  assert.equal(result.productSlug, "newyear");
  assert.equal(result.characterKey, "mago");
  assert.equal(result.characterText, MAGO_EXAMPLE);
  assert.equal(result.closing, "궁금한 거 있으면 물어봐라.");
  assert.equal(result.dayMasterExplain, DAY_MASTER);
  assert.deepEqual(result.elements, { 목: 1, 화: 2, 토: 1, 금: 2, 수: 0 });
  assert.equal(result.elementTotal, 6);
  const chart = calculateSaju({
    calendar: "solar",
    year: 1990,
    month: 5,
    day: 13,
    hour: null,
    minute: null,
  });
  assert.equal(chart.ok, true);
  assert.equal(result.termDayNotice, chart.chart.flags.termDayUnknownTime);
});

test("같은 명식의 선녀 문장", async () => {
  const result = await preview({ productSlug: "love-marriage" });
  assert.equal(result.characterKey, "seonnyeo");
  assert.equal(result.characterText, SEONNYEO_EXAMPLE);
  assert.equal(result.closing, "궁금한 게 있으면 편하게 물어보세요.");
  assert.equal(result.dayMasterExplain, DAY_MASTER);
});

test("정통 종합사주는 기존 명식과 오행을 쪽집게도사 풀이에 쓴다", async () => {
  for (const time of [
    { timeUnknown: "on", hour: "10", minute: "30" },
    { timeUnknown: undefined, hour: "10", minute: "30" },
  ]) {
    const result = await preview({ ...time, productSlug: "traditional-saju" });
    const original = await preview(time);
    assert.equal(result.productSlug, "traditional-saju");
    assert.equal(result.characterKey, "dosa");
    assert.equal(result.pillars[0].position, "시주");
    assert.equal(result.pillars[0].hanja === null, Boolean(time.timeUnknown));
    assert.equal(result.elementTotal, time.timeUnknown ? 6 : 8);
    assert.deepEqual(result.pillars, original.pillars);
    assert.deepEqual(result.elements, original.elements);
    assert.match(result.characterText, /이 명식에서는/);
    assert.notEqual(result.characterText, original.characterText);
  }
});

test("다섯 기운이 같으면 강약을 말하지 않는다", () => {
  const even = chartOf("戊", counts(1, 1, 1, 1, 1));
  const doubled = chartOf("戊", counts(2, 2, 2, 2, 2));
  const mago = buildPreviewText(even, "mago");
  const seonnyeo = buildPreviewText(even, "seonnyeo");
  assert.equal(
    mago.characterText,
    "니는 넓은 땅(무토)이다. 입력한 정보로 보면 다섯 기운이 고루 있다. 지금처럼 꾸준하면 된다.",
  );
  assert.equal(
    seonnyeo.characterText,
    "당신은 넓은 땅(무토)의 기운을 타고났어요. 입력한 정보로 보면 다섯 기운이 고루 어울려 있어요. 지금의 흐름을 믿고 천천히 가도 좋아요.",
  );
  assert.equal(
    buildPreviewText(doubled, "mago").characterText,
    mago.characterText,
  );
});

test("강한 오행만 있으면 약한 조언을 붙이지 않는다", () => {
  const text = buildPreviewText(chartOf("戊", counts(3, 1, 1, 1, 1)), "mago");
  assert.equal(
    text.characterText,
    "니는 넓은 땅(무토)이다. 입력한 정보로 보면 나무 기운이 두드러진다. 지금처럼 꾸준하면 된다.",
  );
  const soft = buildPreviewText(
    chartOf("戊", counts(3, 1, 1, 1, 1)),
    "seonnyeo",
  );
  assert.equal(
    soft.characterText,
    "당신은 넓은 땅(무토)의 기운을 타고났어요. 입력한 정보로 보면 나무 기운이 넉넉해요. 지금의 흐름을 믿고 천천히 가도 좋아요.",
  );
});

test("약한 오행만 있으면 첫 약한 기운의 조언을 쓴다", () => {
  const text = buildPreviewText(chartOf("戊", counts(1, 1, 1, 0, 0)), "mago");
  assert.equal(
    text.characterText,
    "니는 넓은 땅(무토)이다. 입력한 정보로 보면 쇠와 물 기운은 적다. 끊을 건 끊고 정할 건 정해야 일이 풀린다.",
  );
  const water = buildPreviewText(chartOf("戊", counts(1, 1, 1, 1, 0)), "mago");
  assert.match(
    water.characterText,
    /물 기운은 적다\. 바쁠 땐 쉬는 시간도 미리 챙겨 두래이\.$/,
  );
  const three = buildPreviewText(chartOf("戊", counts(0, 0, 0, 1, 1)), "mago");
  assert.match(three.characterText, /나무와 불 기운은 적다/);
  assert.equal(three.characterText.includes("흙"), false);
  const soft = buildPreviewText(
    chartOf("戊", counts(1, 1, 1, 0, 0)),
    "seonnyeo",
  );
  assert.equal(
    soft.characterText,
    "당신은 넓은 땅(무토)의 기운을 타고났어요. 입력한 정보로 보면 쇠와 물 기운이 조금 아쉬워요. 아닌 것은 부드럽게 선을 그어도 괜찮아요.",
  );
});

test("오행 이름은 받침에 따라 과와 와로 잇고 둘까지만 고른다", () => {
  const pairs = [
    [counts(2, 2, 1, 1, 1), "나무와 불 기운이 두드러진다."],
    [counts(1, 2, 1, 2, 1), "불과 쇠 기운이 두드러진다."],
    [counts(1, 1, 2, 2, 1), "흙과 쇠 기운이 두드러진다."],
    [counts(1, 1, 1, 2, 2), "쇠와 물 기운이 두드러진다."],
    [counts(2, 1, 2, 1, 2), "나무와 흙 기운이 두드러진다."],
    [counts(1, 2, 1, 1, 2), "불과 물 기운이 두드러진다."],
    [counts(1, 1, 2, 1, 2), "흙과 물 기운이 두드러진다."],
  ];
  for (const [elements, phrase] of pairs) {
    const text = buildPreviewText(
      chartOf("甲", elements),
      "mago",
    ).characterText;
    assert.equal(text.includes(phrase), true, phrase);
  }
  const tied = buildPreviewText(
    chartOf("甲", counts(2, 2, 2, 1, 1)),
    "mago",
  ).characterText;
  assert.equal(tied.includes("나무와 불 기운이 두드러진다."), true);
  assert.equal(tied.includes("흙"), false);
});

test("일간 열 글자의 설명과 짧은 상징이 있다", () => {
  const stems = [
    [
      "甲",
      "나를 뜻하는 글자(일간)는 갑목(甲木), 큰 나무 같은 나무의 기운이에요.",
      "니는 큰 나무(갑목)이다.",
      "당신은 큰 나무(갑목)의 기운을 타고났어요.",
    ],
    [
      "乙",
      "나를 뜻하는 글자(일간)는 을목(乙木), 풀과 꽃 같은 나무의 기운이에요.",
      "니는 풀꽃(을목)이다.",
      "당신은 풀꽃(을목)의 기운을 타고났어요.",
    ],
    [
      "丙",
      "나를 뜻하는 글자(일간)는 병화(丙火), 하늘의 해 같은 불의 기운이에요.",
      "니는 해(병화)이다.",
      "당신은 해(병화)의 기운을 타고났어요.",
    ],
    [
      "丁",
      "나를 뜻하는 글자(일간)는 정화(丁火), 촛불이나 등불 같은 불의 기운이에요.",
      "니는 등불(정화)이다.",
      "당신은 등불(정화)의 기운을 타고났어요.",
    ],
    [
      "戊",
      "나를 뜻하는 글자(일간)는 무토(戊土), 큰 산이나 넓은 땅 같은 흙의 기운이에요.",
      "니는 넓은 땅(무토)이다.",
      "당신은 넓은 땅(무토)의 기운을 타고났어요.",
    ],
    [
      "己",
      "나를 뜻하는 글자(일간)는 기토(己土), 곡식을 키우는 밭 같은 흙의 기운이에요.",
      "니는 밭흙(기토)이다.",
      "당신은 밭흙(기토)의 기운을 타고났어요.",
    ],
    [
      "庚",
      "나를 뜻하는 글자(일간)는 경금(庚金), 단단한 바위나 쇠 같은 쇠의 기운이에요.",
      "니는 바위(경금)이다.",
      "당신은 바위(경금)의 기운을 타고났어요.",
    ],
    [
      "辛",
      "나를 뜻하는 글자(일간)는 신금(辛金), 다듬어진 보석 같은 쇠의 기운이에요.",
      "니는 보석(신금)이다.",
      "당신은 보석(신금)의 기운을 타고났어요.",
    ],
    [
      "壬",
      "나를 뜻하는 글자(일간)는 임수(壬水), 넓은 바다나 큰 강 같은 물의 기운이에요.",
      "니는 큰 물(임수)이다.",
      "당신은 큰 물(임수)의 기운을 타고났어요.",
    ],
    [
      "癸",
      "나를 뜻하는 글자(일간)는 계수(癸水), 비나 이슬 같은 물의 기운이에요.",
      "니는 이슬비(계수)이다.",
      "당신은 이슬비(계수)의 기운을 타고났어요.",
    ],
  ];
  const even = counts(1, 1, 1, 1, 1);
  for (const [stem, explain, mago, seonnyeo] of stems) {
    const magoText = buildPreviewText(chartOf(stem, even), "mago");
    const seonnyeoText = buildPreviewText(chartOf(stem, even), "seonnyeo");
    assert.equal(magoText.dayMasterExplain, explain, stem);
    assert.equal(seonnyeoText.dayMasterExplain, explain, stem);
    assert.equal(magoText.characterText.startsWith(`${mago} `), true, stem);
    assert.equal(
      seonnyeoText.characterText.startsWith(`${seonnyeo} `),
      true,
      stem,
    );
  }
});

test("기둥은 시주 일주 월주 연주 순이고 시간을 모르면 시주가 비어 있다", async () => {
  const result = await preview();
  assert.deepEqual(
    result.pillars.map((pillar) => pillar.position),
    ["시주", "일주", "월주", "연주"],
  );
  assert.deepEqual(result.pillars, [
    { position: "시주", hanja: null, stemLabel: null, branchLabel: null },
    {
      position: "일주",
      hanja: { stem: "戊", branch: "寅" },
      stemLabel: "무 · 토",
      branchLabel: "인 · 목",
    },
    {
      position: "월주",
      hanja: { stem: "辛", branch: "巳" },
      stemLabel: "신 · 금",
      branchLabel: "사 · 화",
    },
    {
      position: "연주",
      hanja: { stem: "庚", branch: "午" },
      stemLabel: "경 · 금",
      branchLabel: "오 · 화",
    },
  ]);

  const timed = await preview({
    year: "1992",
    month: "8",
    day: "15",
    timeUnknown: "false",
    hour: "14",
    minute: "30",
    gender: "female",
  });
  assert.equal(timed.elementTotal, 8);
  assert.notEqual(timed.pillars[0].hanja, null);
  assert.equal(typeof timed.pillars[0].hanja.stem, "string");
  assert.equal(typeof timed.pillars[0].hanja.branch, "string");
  assert.equal(timed.pillars[0].stemLabel.includes(" · "), true);

  const term = await preview({
    year: "2024",
    month: "2",
    day: "4",
    timeUnknown: "on",
  });
  assert.equal(term.termDayNotice, true);
  assert.equal(term.pillars[0].hanja, null);
});

test("태어난 표기는 디자인 03 형식이다", async () => {
  const result = await preview();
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
  const result = await previewSaju(
    null,
    toForm(fields({ month: "2", day: "30" })),
  );
  assert.equal(result.ok, false);
  assert.equal(sajuErrorMessage("invalid_date"), DATE_MESSAGE);
  assert.deepEqual(result.errors, { birth: DATE_MESSAGE });
  assert.equal("preview" in result, false);
});

test("미리보기 파일은 DB와 로그를 부르지 않는다", () => {
  for (const path of [
    "../lib/ai-saju/preview-actions.ts",
    "../lib/ai-saju/preview-text.ts",
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    assert.equal(source.includes("createAdminClient"), false, path);
    assert.equal(source.includes("supabase"), false, path);
    assert.equal(source.includes("usage-log"), false, path);
    assert.equal(source.includes("console."), false, path);
  }
  const action = readFileSync(
    new URL("../lib/ai-saju/preview-actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(action, /"use server"/);
  assert.equal(typeof previewSaju, "function");
});
