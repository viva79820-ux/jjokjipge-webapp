import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Lunar } = require("lunar-javascript");

function loadTree(specifier) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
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

const { calculateDaeun, calculateSaju, currentDaeun } = loadTree(
  "../lib/saju/index.ts",
);

const DAY_MS = 24 * 60 * 60 * 1000;

function solarInput(year, month, day, hour, minute) {
  return { calendar: "solar", year, month, day, hour, minute };
}

function text(pillar) {
  return pillar.stem + pillar.branch;
}

function chartOf(input) {
  const result = calculateSaju(input);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  return result.chart;
}

function beijingTerm(year, name) {
  const solar = Lunar.fromYmd(year, 6, 1).getJieQiTable()[name];
  assert.ok(solar, name);
  return (
    Date.UTC(
      solar.getYear(),
      solar.getMonth() - 1,
      solar.getDay(),
      solar.getHour(),
      solar.getMinute(),
      solar.getSecond(),
    ) -
    8 * 60 * 60 * 1000
  );
}

function assertPillars(result, pillars) {
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  assert.equal(result.list.length, 10);
  for (let index = 0; index < pillars.length; index += 1) {
    const item = result.list[index];
    assert.equal(item.index, index + 1);
    assert.equal(text(item.pillar), pillars[index]);
    assert.equal(item.startAge, result.startAge + 10 * index);
    assert.equal(item.startYear, 2000 + item.startAge);
  }
}

test("방향은 연간 음양과 성별로 정한다", () => {
  const yang = solarInput(2024, 6, 15, 12, 0);
  const yangChart = chartOf(yang);
  assert.equal(text(yangChart.year), "甲辰");
  assert.equal(text(yangChart.month), "庚午");

  const yangMale = calculateDaeun(yang, "male");
  const yangFemale = calculateDaeun(yang, "female");
  assert.equal(yangMale.ok, true);
  assert.equal(yangFemale.ok, true);
  assert.equal(yangMale.forward, true);
  assert.equal(yangFemale.forward, false);
  assert.equal(text(yangMale.list[0].pillar), "辛未");
  assert.equal(text(yangFemale.list[0].pillar), "己巳");

  const yin = solarInput(2019, 6, 15, 12, 0);
  const yinChart = chartOf(yin);
  assert.equal(text(yinChart.year), "己亥");
  assert.equal(text(yinChart.month), "庚午");

  const yinMale = calculateDaeun(yin, "male");
  const yinFemale = calculateDaeun(yin, "female");
  assert.equal(yinMale.ok, true);
  assert.equal(yinFemale.ok, true);
  assert.equal(yinMale.forward, false);
  assert.equal(yinFemale.forward, true);
  assert.equal(text(yinMale.list[0].pillar), "己巳");
  assert.equal(text(yinFemale.list[0].pillar), "辛未");
});

test("2000-01-01 12:00 기토 연간은 남자 역행, 여자 순행이다", () => {
  const input = solarInput(2000, 1, 1, 12, 0);
  const chart = chartOf(input);
  assert.equal(text(chart.year), "己卯");
  assert.equal(text(chart.month), "丙子");

  const birthUtc = Date.UTC(2000, 0, 1, 3, 0, 0);
  const backwardDays = (birthUtc - beijingTerm(1999, "大雪")) / DAY_MS;
  const forwardDays = (beijingTerm(2000, "小寒") - birthUtc) / DAY_MS;

  const male = calculateDaeun(input, "male");
  assertPillars(male, [
    "乙亥",
    "甲戌",
    "癸酉",
    "壬申",
    "辛未",
    "庚午",
    "己巳",
    "戊辰",
    "丁卯",
    "丙寅",
  ]);
  assert.equal(male.forward, false);
  assert.equal(male.days, backwardDays);
  assert.equal(male.startAge, 8);
  assert.ok(male.startAge >= 1 && male.startAge <= 10);

  const female = calculateDaeun(input, "female");
  assertPillars(female, [
    "丁丑",
    "戊寅",
    "己卯",
    "庚辰",
    "辛巳",
    "壬午",
    "癸未",
    "甲申",
    "乙酉",
    "丙戌",
  ]);
  assert.equal(female.forward, true);
  assert.equal(female.days, forwardDays);
  assert.equal(female.startAge, 2);
  assert.ok(female.startAge >= 1 && female.startAge <= 10);

  assert.equal(currentDaeun(male, 2007), null);
  assert.equal(currentDaeun(male, 2008).index, 1);
  assert.equal(text(currentDaeun(male, 2017).pillar), "乙亥");
  assert.equal(currentDaeun(male, 2018).index, 2);
  assert.equal(currentDaeun(male, male.list[9].startYear + 9).index, 10);
  assert.equal(currentDaeun(male, male.list[9].startYear + 10), null);
  assert.equal(currentDaeun(male, 2008.5), null);
  assert.equal(currentDaeun({ ok: false, error: "out_of_range" }, 2008), null);
});

test("절입 직후 역행은 대운수가 1이다", () => {
  const term = beijingTerm(2024, "立春");
  const birthUtc = Date.UTC(2024, 1, 4, 8, 28, 0);
  assert.ok(birthUtc > term);
  assert.ok(birthUtc - term < 2 * 60 * 1000);

  const input = solarInput(2024, 2, 4, 17, 28);
  const chart = chartOf(input);
  assert.equal(text(chart.year), "甲辰");
  assert.equal(text(chart.month), "丙寅");

  const female = calculateDaeun(input, "female");
  assert.equal(female.ok, true);
  assert.equal(female.forward, false);
  assert.equal(female.days, (birthUtc - term) / DAY_MS);
  assert.equal(female.startAge, 1);
  assert.equal(text(female.list[0].pillar), "乙丑");
  assert.equal(female.list[0].startYear, 2025);
});

test("시간을 모르면 정오로 대운을 계산한다", () => {
  const noon = calculateDaeun(solarInput(2000, 1, 1, 12, 0), "female");
  const unknown = calculateDaeun(solarInput(2000, 1, 1, null, null), "female");
  assert.equal(unknown.ok, true);
  assert.deepEqual(unknown, noon);
});

test("범위 밖과 잘못된 입력은 명식과 같은 오류다", () => {
  const cases = [
    solarInput(1899, 12, 31, 12, 0),
    solarInput(2100, 1, 1, 0, 0),
    solarInput(2024, 2, 31, 12, 0),
    solarInput(1987, 5, 10, 2, 30),
  ];
  for (const input of cases) {
    const daeun = calculateDaeun(input, "male");
    assert.deepEqual(daeun, calculateSaju(input));
    assert.equal(daeun.ok, false);
  }
  assert.deepEqual(calculateDaeun(solarInput(1899, 6, 1, 12, 0), "female"), {
    ok: false,
    error: "out_of_range",
  });
  assert.deepEqual(calculateDaeun(solarInput(2100, 6, 1, 12, 0), "male"), {
    ok: false,
    error: "out_of_range",
  });
  assert.equal(calculateDaeun(solarInput(1900, 1, 1, 0, 0), "male").ok, true);
  assert.equal(
    calculateDaeun(solarInput(2099, 12, 31, 23, 0), "female").ok,
    true,
  );
  assert.deepEqual(calculateDaeun(solarInput(2000, 1, 1, 12, 0), "other"), {
    ok: false,
    error: "invalid_date",
  });
});
