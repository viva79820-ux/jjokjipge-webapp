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

const {
  calculateSaju,
  chartTenGods,
  countTenGroups,
  monthFlows,
  monthStartsOfSajuYear,
  tenGodOfBranch,
  tenGodOfStem,
  yearFlow,
} = loadTree("../lib/saju/index.ts");

function solarInput(year, month, day, hour, minute) {
  return { calendar: "solar", year, month, day, hour, minute };
}

function text(pillar) {
  if (!pillar) return null;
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

function seoulMinute(utcMs) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const map = {};
  for (const part of format.formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let year = Number(map.year);
  let month = Number(map.month);
  let day = Number(map.day);
  let hour = Number(map.hour);
  if (hour === 24) {
    hour = 0;
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  const pad = (value) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(Number(map.minute))}`;
}

test("갑일간은 천간 열 글자의 십신이 음양으로 갈린다", () => {
  const expected = {
    甲: "비견",
    乙: "겁재",
    丙: "식신",
    丁: "상관",
    戊: "편재",
    己: "정재",
    庚: "편관",
    辛: "정관",
    壬: "편인",
    癸: "정인",
  };
  for (const [stem, god] of Object.entries(expected)) {
    assert.equal(tenGodOfStem("甲", stem), god);
  }
});

test("갑일간의 지지 십신은 본기 천간으로 정한다", () => {
  assert.equal(tenGodOfBranch("甲", "子"), "정인");
  assert.equal(tenGodOfBranch("甲", "午"), "상관");
  assert.equal(tenGodOfBranch("甲", "巳"), "식신");
  assert.equal(tenGodOfBranch("甲", "亥"), "편인");
});

test("신일간은 화를 관으로, 목을 재로 본다", () => {
  assert.equal(tenGodOfStem("辛", "丙"), "정관");
  assert.equal(tenGodOfStem("辛", "丁"), "편관");
  assert.equal(tenGodOfStem("辛", "甲"), "정재");
  assert.equal(tenGodOfStem("辛", "乙"), "편재");
});

test("알 수 없는 글자의 십신은 null이다", () => {
  assert.equal(tenGodOfStem("甲", "A"), null);
  assert.equal(tenGodOfStem("甲乙", "丙"), null);
  assert.equal(tenGodOfBranch("甲", "子丑"), null);
  assert.equal(tenGodOfBranch("없는간", "子"), null);
  const chart = chartOf(solarInput(2000, 1, 1, 12, 0));
  const broken = { ...chart, day: { stem: "A", branch: "午" } };
  assert.equal(chartTenGods(broken), null);
  assert.equal(countTenGroups(broken), null);
});

test("2000-01-01 12:00 무토 일간의 십신과 다섯 묶음", () => {
  // 己卯·丙子·戊午·戊午. 일간 戊(양토).
  // 己 음토는 겁재, 卯 본기 乙은 정관, 丙 양화는 편인, 子 본기 癸는 정재.
  // 일주 천간은 일간, 午 본기 丁은 정인, 시주 戊는 비견, 시지 午도 정인.
  const chart = chartOf(solarInput(2000, 1, 1, 12, 0));
  assert.equal(
    [
      text(chart.year),
      text(chart.month),
      text(chart.day),
      text(chart.hour),
    ].join("·"),
    "己卯·丙子·戊午·戊午",
  );
  assert.deepEqual(chartTenGods(chart), {
    year: { stem: "겁재", branch: "정관" },
    month: { stem: "편인", branch: "정재" },
    day: { stem: "일간", branch: "정인" },
    hour: { stem: "비견", branch: "정인" },
  });
  assert.deepEqual(countTenGroups(chart), {
    비겁: 2,
    식상: 0,
    재성: 1,
    관성: 1,
    인성: 3,
  });
});

test("시간을 모르면 시주 십신이 없고 일간은 세지 않는다", () => {
  const chart = chartOf(solarInput(2000, 1, 1, null, null));
  assert.equal(chart.hour, null);
  assert.equal(text(chart.year), "己卯");
  assert.equal(text(chart.month), "丙子");
  assert.equal(text(chart.day), "戊午");
  const gods = chartTenGods(chart);
  assert.equal(gods.hour, null);
  assert.deepEqual(gods.day, { stem: "일간", branch: "정인" });
  assert.deepEqual(countTenGroups(chart), {
    비겁: 1,
    식상: 0,
    재성: 1,
    관성: 1,
    인성: 2,
  });
});

test("2027년 세운은 정미이고 월운 열두 절은 시간순이다", () => {
  const year = yearFlow(2027);
  assert.equal(year.year, 2027);
  assert.equal(text(year.pillar), "丁未");

  const flows = monthFlows(2027);
  const starts = monthStartsOfSajuYear(2027);
  assert.equal(flows.length, 12);
  assert.equal(starts.length, 12);
  assert.equal(text(flows[0].pillar), "壬寅");
  assert.match(flows[0].startSeoul, /^2027-02-0[345] \d{2}:\d{2}$/);

  const pillars = [
    "壬寅",
    "癸卯",
    "甲辰",
    "乙巳",
    "丙午",
    "丁未",
    "戊申",
    "己酉",
    "庚戌",
    "辛亥",
    "壬子",
    "癸丑",
  ];
  const terms = [
    [2027, "立春"],
    [2027, "惊蛰"],
    [2027, "清明"],
    [2027, "立夏"],
    [2027, "芒种"],
    [2027, "小暑"],
    [2027, "立秋"],
    [2027, "白露"],
    [2027, "寒露"],
    [2027, "立冬"],
    [2027, "大雪"],
    [2028, "小寒"],
  ];
  for (let index = 0; index < flows.length; index += 1) {
    const flow = flows[index];
    assert.equal(flow.index, index + 1);
    assert.equal(text(flow.pillar), pillars[index]);
    assert.equal(flow.branch, pillars[index][1]);
    assert.equal(
      flow.startUtcMs,
      beijingTerm(terms[index][0], terms[index][1]),
    );
    assert.equal(flow.startUtcMs, starts[index].utcMs);
    assert.equal(flow.branch, starts[index].branch);
    assert.equal(flow.startSeoul, seoulMinute(flow.startUtcMs));
    assert.match(flow.startSeoul, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    if (index > 0) {
      assert.ok(flow.startUtcMs > flows[index - 1].startUtcMs);
    }
  }
  const last = flows[11];
  assert.equal(text(last.pillar), "癸丑");
  assert.match(last.startSeoul, /^2028-01-\d{2} \d{2}:\d{2}$/);
});

test("1900년과 2099년 운은 있고 그 밖은 null이다", () => {
  assert.equal(text(yearFlow(1900).pillar), "庚子");
  assert.equal(text(yearFlow(2099).pillar), "己未");
  assert.equal(monthFlows(1900).length, 12);
  assert.equal(monthFlows(2099).length, 12);
  assert.equal(monthFlows(1900)[0].branch, "寅");
  assert.equal(monthFlows(2099)[11].branch, "丑");
  assert.equal(yearFlow(1899), null);
  assert.equal(yearFlow(2100), null);
  assert.equal(monthFlows(1899), null);
  assert.equal(monthFlows(2100), null);
  assert.equal(yearFlow(2027.5), null);
  assert.equal(monthFlows(2027.5), null);
});
