import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Lunar, Solar } = require("lunar-javascript");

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

const { branchInfo, calculateSaju, stemInfo } = loadTree(
  "../lib/saju/index.ts",
);

const seoulFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Seoul",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "longOffset",
});

const RAT_HOUR = {
  甲: "甲子",
  乙: "丙子",
  丙: "戊子",
  丁: "庚子",
  戊: "壬子",
  己: "甲子",
  庚: "丙子",
  辛: "戊子",
  壬: "庚子",
  癸: "壬子",
};

const ELEMENT = {
  甲: "wood",
  乙: "wood",
  丙: "fire",
  丁: "fire",
  戊: "earth",
  己: "earth",
  庚: "metal",
  辛: "metal",
  壬: "water",
  癸: "water",
  子: "water",
  丑: "earth",
  寅: "wood",
  卯: "wood",
  辰: "earth",
  巳: "fire",
  午: "fire",
  未: "earth",
  申: "metal",
  酉: "metal",
  戌: "earth",
  亥: "water",
};

function solarInput(year, month, day, hour, minute, extra) {
  return {
    calendar: "solar",
    year,
    month,
    day,
    hour,
    minute,
    ...extra,
  };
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

function errorOf(input) {
  const result = calculateSaju(input);
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

function dayText(year, month, day) {
  return Solar.fromYmd(year, month, day).getLunar().getDayInGanZhi();
}

function beijingTerm(year, name) {
  const solar = Lunar.fromYmd(year, 6, 1).getJieQiTable()[name];
  assert.ok(solar, name);
  return {
    year: solar.getYear(),
    month: solar.getMonth(),
    day: solar.getDay(),
    hour: solar.getHour(),
    minute: solar.getMinute(),
    second: solar.getSecond(),
  };
}

function termUtc(term) {
  return (
    Date.UTC(
      term.year,
      term.month - 1,
      term.day,
      term.hour,
      term.minute,
      term.second,
    ) -
    8 * 60 * 60 * 1000
  );
}

function wallOf(utcMs) {
  const map = {};
  for (const part of seoulFormat.formatToParts(new Date(utcMs))) {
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
  return {
    year,
    month,
    day,
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
    offset: map.timeZoneName,
  };
}

function around(term) {
  const utc = termUtc(term);
  return {
    utc,
    before: wallOf(utc - 60 * 1000),
    after: wallOf(utc + 60 * 1000),
  };
}

function atWall(wall) {
  return solarInput(wall.year, wall.month, wall.day, wall.hour, wall.minute);
}

function independentElements(pillars) {
  const elements = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 };
  for (const pillar of pillars) {
    elements[ELEMENT[pillar.stem]] += 1;
    elements[ELEMENT[pillar.branch]] += 1;
  }
  return elements;
}

test("천간과 지지의 한글, 오행, 음양", () => {
  assert.deepEqual(stemInfo("甲"), {
    hangul: "갑",
    element: "wood",
    yinYang: "yang",
  });
  assert.deepEqual(stemInfo("癸"), {
    hangul: "계",
    element: "water",
    yinYang: "yin",
  });
  assert.deepEqual(branchInfo("子"), {
    hangul: "자",
    element: "water",
    yinYang: "yang",
  });
  assert.deepEqual(branchInfo("亥"), {
    hangul: "해",
    element: "water",
    yinYang: "yin",
  });
  assert.equal(stemInfo("甲子"), null);
  assert.equal(branchInfo("子丑"), null);
  assert.equal(stemInfo(""), null);
  for (const char of Object.keys(ELEMENT)) {
    const info = char in RAT_HOUR ? stemInfo(char) : branchInfo(char);
    assert.equal(info.element, ELEMENT[char]);
  }
});

test("2024년 입춘 1분 전후는 연주와 월주가 바뀐다", () => {
  // 패키지 베이징 2024-02-04 16:27:07 = UTC 08:27:07 = 서울 17:27:07 (+09:00)
  const term = beijingTerm(2024, "立春");
  assert.deepEqual(term, {
    year: 2024,
    month: 2,
    day: 4,
    hour: 16,
    minute: 27,
    second: 7,
  });
  const { before, after } = around(term);
  assert.equal(before.offset, "GMT+09:00");
  assert.deepEqual([before.hour, before.minute], [17, 26]);
  assert.deepEqual([after.hour, after.minute], [17, 28]);

  const early = chartOf(atWall(before));
  const late = chartOf(atWall(after));
  assert.equal(text(early.year), "癸卯");
  assert.equal(text(early.month), "乙丑");
  assert.equal(text(late.year), "甲辰");
  assert.equal(text(late.month), "丙寅");
  assert.equal(early.flags.dstAdjusted, false);
  assert.equal(late.flags.dstAdjusted, false);
});

test("2024년 경칩 1분 전후는 월주만 바뀐다", () => {
  // 패키지 베이징 2024-03-05 10:22:45 = UTC 02:22:45 = 서울 11:22:45 (+09:00)
  const term = beijingTerm(2024, "惊蛰");
  assert.deepEqual(term, {
    year: 2024,
    month: 3,
    day: 5,
    hour: 10,
    minute: 22,
    second: 45,
  });
  const { before, after } = around(term);
  assert.deepEqual([before.hour, before.minute], [11, 21]);
  assert.deepEqual([after.hour, after.minute], [11, 23]);
  const early = chartOf(atWall(before));
  const late = chartOf(atWall(after));
  assert.equal(text(early.year), "甲辰");
  assert.equal(text(late.year), "甲辰");
  assert.equal(text(early.month), "丙寅");
  assert.equal(text(late.month), "丁卯");
});

test("1905년 입춘은 지방평균시 벽시계에서 갈린다", () => {
  // 패키지 베이징 1905-02-04 19:15:49 = UTC 11:15:49
  // 서울 지방평균시 +08:27:52 → 19:43:41
  const term = beijingTerm(1905, "立春");
  assert.deepEqual(term, {
    year: 1905,
    month: 2,
    day: 4,
    hour: 19,
    minute: 15,
    second: 49,
  });
  const { before, after } = around(term);
  assert.equal(before.offset, "GMT+08:27:52");
  assert.deepEqual([before.hour, before.minute], [19, 42]);
  assert.deepEqual([after.hour, after.minute], [19, 44]);
  const early = chartOf(atWall(before));
  const late = chartOf(atWall(after));
  assert.equal(text(early.year), "甲辰");
  assert.equal(text(early.month), "丁丑");
  assert.equal(text(late.year), "乙巳");
  assert.equal(text(late.month), "戊寅");
  assert.equal(late.flags.dstAdjusted, false);
  assert.deepEqual(late.standardTime, {
    year: 1905,
    month: 2,
    day: 4,
    hour: 19,
    minute: 44,
  });
});

test("1958년 입춘은 +08:30 표준시 벽시계에서 갈린다", () => {
  // 패키지 베이징 1958-02-04 15:49:11 = UTC 07:49:11 = 서울 16:19:11 (+08:30)
  const term = beijingTerm(1958, "立春");
  assert.deepEqual(term, {
    year: 1958,
    month: 2,
    day: 4,
    hour: 15,
    minute: 49,
    second: 11,
  });
  const { before, after } = around(term);
  assert.equal(before.offset, "GMT+08:30");
  assert.deepEqual([before.hour, before.minute], [16, 18]);
  assert.deepEqual([after.hour, after.minute], [16, 20]);
  const early = chartOf(atWall(before));
  const late = chartOf(atWall(after));
  assert.equal(text(early.year), "丁酉");
  assert.equal(text(early.month), "癸丑");
  assert.equal(text(late.year), "戊戌");
  assert.equal(text(late.month), "甲寅");
  assert.equal(late.flags.dstAdjusted, false);
  assert.equal(late.standardTime.hour, 16);
});

test("1958년 망종은 서머타임 +09:30 벽시계에서 갈린다", () => {
  // 패키지 베이징 1958-06-06 13:12:11 = UTC 05:12:11 = 서울 14:42:11 (+09:30)
  const term = beijingTerm(1958, "芒种");
  assert.deepEqual(term, {
    year: 1958,
    month: 6,
    day: 6,
    hour: 13,
    minute: 12,
    second: 11,
  });
  const { before, after } = around(term);
  assert.equal(after.offset, "GMT+09:30");
  assert.deepEqual([before.hour, before.minute], [14, 41]);
  assert.deepEqual([after.hour, after.minute], [14, 43]);
  const early = chartOf(atWall(before));
  const late = chartOf(atWall(after));
  assert.equal(text(early.year), "戊戌");
  assert.equal(text(late.year), "戊戌");
  assert.equal(text(early.month), "丁巳");
  assert.equal(text(late.month), "戊午");
  assert.equal(late.flags.dstAdjusted, true);
  assert.equal(late.standardTime.hour, 13);
  assert.equal(late.standardTime.minute, 43);
});

test("1958년 겨울 표준시, 없는 시각, 두 번 있는 밤 11시", () => {
  const winter = chartOf(solarInput(1958, 1, 15, 10, 0));
  assert.equal(text(winter.year), "丁酉");
  assert.equal(text(winter.month), "癸丑");
  assert.equal(winter.flags.dstAdjusted, false);
  assert.deepEqual(winter.standardTime, {
    year: 1958,
    month: 1,
    day: 15,
    hour: 10,
    minute: 0,
  });

  assert.equal(errorOf(solarInput(1958, 5, 4, 0, 30)), "nonexistent_time");

  // 1958-09-20 23:30은 +09:30과 +08:30에 두 번 있다. 이른 +09:30을 쓴다.
  const folded = chartOf(solarInput(1958, 9, 20, 23, 30));
  assert.equal(folded.flags.dstAdjusted, true);
  assert.equal(folded.flags.lateNightNextDay, false);
  assert.deepEqual(folded.standardTime, {
    year: 1958,
    month: 9,
    day: 20,
    hour: 22,
    minute: 30,
  });
  assert.equal(folded.hour.branch, "亥");
});

test("1987년 서머타임은 표준시로 일주와 시주를 정한다", () => {
  const afternoon = chartOf(solarInput(1987, 7, 15, 16, 0));
  assert.equal(afternoon.flags.dstAdjusted, true);
  assert.deepEqual(afternoon.standardTime, {
    year: 1987,
    month: 7,
    day: 15,
    hour: 15,
    minute: 0,
  });
  assert.equal(text(afternoon.day), dayText(1987, 7, 15));
  assert.equal(afternoon.hour.branch, "申");

  // 벽시계 00:30(+10:00)의 표준시는 전날 23:30이라 일주는 당일이다.
  const midnight = chartOf(solarInput(1987, 7, 15, 0, 30));
  assert.equal(midnight.flags.dstAdjusted, true);
  assert.equal(midnight.flags.lateNightNextDay, true);
  assert.deepEqual(midnight.standardTime, {
    year: 1987,
    month: 7,
    day: 14,
    hour: 23,
    minute: 30,
  });
  assert.equal(text(midnight.day), dayText(1987, 7, 15));
  assert.equal(text(midnight.hour), RAT_HOUR[midnight.day.stem]);

  assert.equal(
    chartOf(solarInput(1987, 5, 10, 1, 59)).flags.dstAdjusted,
    false,
  );
  assert.equal(errorOf(solarInput(1987, 5, 10, 2, 0)), "nonexistent_time");
  assert.equal(errorOf(solarInput(1987, 5, 10, 2, 30)), "nonexistent_time");
  const sprung = chartOf(solarInput(1987, 5, 10, 3, 0));
  assert.equal(sprung.flags.dstAdjusted, true);
  assert.equal(sprung.standardTime.hour, 2);
  assert.equal(sprung.standardTime.minute, 0);

  // 1987-10-11 02:30은 두 번이다. 이른 +10:00의 표준시는 01:30이다.
  const folded = chartOf(solarInput(1987, 10, 11, 2, 30));
  assert.equal(folded.flags.dstAdjusted, true);
  assert.equal(folded.flags.lateNightNextDay, false);
  assert.deepEqual(folded.standardTime, {
    year: 1987,
    month: 10,
    day: 11,
    hour: 1,
    minute: 30,
  });
  assert.equal(folded.hour.branch, "丑");
});

test("표준시 22:59, 23:00, 00:59의 일주와 시주", () => {
  const today = dayText(2024, 6, 15);
  const tomorrow = dayText(2024, 6, 16);
  const at2259 = chartOf(solarInput(2024, 6, 15, 22, 59));
  const at2300 = chartOf(solarInput(2024, 6, 15, 23, 0));
  const at0059Same = chartOf(solarInput(2024, 6, 15, 0, 59));
  const at0059Next = chartOf(solarInput(2024, 6, 16, 0, 59));

  assert.equal(text(at2259.day), today);
  assert.equal(at2259.hour.branch, "亥");
  assert.equal(at2259.flags.lateNightNextDay, false);
  assert.equal(text(at2300.day), tomorrow);
  assert.equal(text(at2300.hour), RAT_HOUR[at2300.day.stem]);
  assert.equal(at2300.flags.lateNightNextDay, true);
  assert.deepEqual(at2300.standardTime, {
    year: 2024,
    month: 6,
    day: 15,
    hour: 23,
    minute: 0,
  });
  assert.equal(text(at0059Same.day), today);
  assert.equal(text(at0059Same.hour), RAT_HOUR[at0059Same.day.stem]);
  assert.equal(at0059Same.flags.lateNightNextDay, false);
  assert.equal(text(at0059Next.day), tomorrow);
  assert.equal(text(at0059Next.hour), RAT_HOUR[tomorrow[0]]);
  assert.equal(at0059Next.hour.branch, "子");
});

test("오서둔은 일주 천간의 자시를 글자 그대로 따른다", () => {
  const seen = new Set();
  for (let offset = 0; offset < 40 && seen.size < 10; offset += 1) {
    const date = new Date(Date.UTC(2024, 4, 1 + offset));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const stem = dayText(year, month, day)[0];
    if (seen.has(stem)) continue;
    seen.add(stem);
    const chart = chartOf(solarInput(year, month, day, 0, 30));
    assert.equal(chart.day.stem, stem);
    assert.equal(text(chart.hour), RAT_HOUR[stem]);
    assert.equal(chart.flags.lateNightNextDay, false);
  }
  assert.equal(seen.size, 10);
});

test("12월 31일 23시는 다음 해 1월 1일의 일주이고 연주는 입춘 전이다", () => {
  const night = chartOf(solarInput(2024, 12, 31, 23, 30));
  const morning = chartOf(solarInput(2025, 1, 1, 0, 30));
  assert.equal(text(night.year), "甲辰");
  assert.equal(text(night.month), "丙子");
  assert.equal(text(night.day), dayText(2025, 1, 1));
  assert.equal(night.flags.lateNightNextDay, true);
  assert.equal(text(morning.year), text(night.year));
  assert.equal(text(morning.month), text(night.month));
  assert.equal(text(morning.day), text(night.day));
  assert.equal(text(morning.hour), text(night.hour));
  assert.equal(morning.flags.lateNightNextDay, false);
});

test("시간을 모르면 시주가 없고 오행은 여섯 글자다", () => {
  const known = chartOf(solarInput(2024, 6, 15, 12, 0));
  const unknown = chartOf(solarInput(2024, 6, 15, null, null));
  assert.equal(text(known.year), "甲辰");
  assert.equal(text(known.month), "庚午");
  assert.equal(text(unknown.year), text(known.year));
  assert.equal(text(unknown.month), text(known.month));
  assert.equal(text(unknown.day), text(known.day));
  assert.equal(unknown.hour, null);
  assert.equal(unknown.elementTotal, 6);
  assert.equal(known.elementTotal, 8);
  assert.equal(unknown.flags.dstAdjusted, false);
  assert.equal(unknown.flags.lateNightNextDay, false);
  assert.deepEqual(unknown.standardTime, {
    year: 2024,
    month: 6,
    day: 15,
    hour: null,
    minute: null,
  });
  assert.deepEqual(
    unknown.elements,
    independentElements([unknown.year, unknown.month, unknown.day]),
  );
  assert.deepEqual(
    known.elements,
    independentElements([known.year, known.month, known.day, known.hour]),
  );
  const withoutHour = { ...known.elements };
  withoutHour[ELEMENT[known.hour.stem]] -= 1;
  withoutHour[ELEMENT[known.hour.branch]] -= 1;
  assert.deepEqual(unknown.elements, withoutHour);

  // 2024-02-04 입춘은 17:27이다. 시간을 모르면 12:00이라 아직 전년 축월이다.
  const lichunDay = chartOf(solarInput(2024, 2, 4, null, null));
  assert.equal(text(lichunDay.year), "癸卯");
  assert.equal(text(lichunDay.month), "乙丑");
  assert.equal(lichunDay.hour, null);
  const nextDay = chartOf(solarInput(2024, 2, 5, null, null));
  assert.equal(text(nextDay.year), "甲辰");
  assert.equal(text(nextDay.month), "丙寅");
});

test("시간을 모르는 절입일은 기둥을 그대로 두고 표시한다", () => {
  const lichun = chartOf(solarInput(2024, 2, 4, null, null));
  const lichunNoon = chartOf(solarInput(2024, 2, 4, 12, 0));
  assert.equal(lichun.flags.termDayUnknownTime, true);
  assert.equal(lichun.hour, null);
  assert.equal(lichun.version, "saju-calc-v1");
  assert.equal(text(lichun.year), text(lichunNoon.year));
  assert.equal(text(lichun.month), text(lichunNoon.month));
  assert.equal(text(lichun.day), text(lichunNoon.day));
  assert.equal(lichunNoon.flags.termDayUnknownTime, false);

  const awakening = chartOf(solarInput(2024, 3, 5, null, null));
  const awakeningNoon = chartOf(solarInput(2024, 3, 5, 12, 0));
  assert.equal(awakening.flags.termDayUnknownTime, true);
  assert.equal(text(awakening.year), text(awakeningNoon.year));
  assert.equal(text(awakening.month), text(awakeningNoon.month));
  assert.equal(text(awakening.day), text(awakeningNoon.day));

  assert.equal(
    chartOf(solarInput(2024, 2, 5, null, null)).flags.termDayUnknownTime,
    false,
  );
  // 2024-03-20은 춘분이다. 중기라 월주 경계가 아니다.
  assert.equal(
    chartOf(solarInput(2024, 3, 20, null, null)).flags.termDayUnknownTime,
    false,
  );
  assert.equal(
    chartOf(solarInput(2024, 2, 4, 16, 0)).flags.termDayUnknownTime,
    false,
  );
});

test("윤달 음력은 양력으로 바꾼 뒤 같은 명식이다", () => {
  const leap = chartOf({
    calendar: "lunar",
    year: 2020,
    month: 4,
    day: 1,
    isLeapMonth: true,
    hour: 9,
    minute: 30,
  });
  const solar = chartOf(solarInput(2020, 5, 23, 9, 30));
  assert.deepEqual(leap.solar, { year: 2020, month: 5, day: 23 });
  assert.deepEqual(leap, solar);

  const normal = chartOf({
    calendar: "lunar",
    year: 2020,
    month: 4,
    day: 1,
    isLeapMonth: false,
    hour: 9,
    minute: 30,
  });
  assert.deepEqual(normal.solar, { year: 2020, month: 4, day: 23 });
  assert.notEqual(text(normal.day), text(leap.day));
});

test("없는 날짜와 시간, 범위 밖, 윤달 오류", () => {
  assert.equal(errorOf(solarInput(2024, 2, 31, 12, 0)), "invalid_date");
  assert.equal(errorOf(solarInput(2024, 4, 31, 12, 0)), "invalid_date");
  assert.equal(errorOf(solarInput(1900, 2, 29, 12, 0)), "invalid_date");
  assert.equal(errorOf(solarInput(2023, 2, 29, 12, 0)), "invalid_date");
  assert.equal(chartOf(solarInput(2000, 2, 29, 12, 0)).solar.day, 29);
  assert.equal(errorOf(solarInput(2024, 2, 31, 24, 0)), "invalid_date");
  assert.equal(errorOf(solarInput(1899, 2, 31, 24, 0)), "out_of_range");
  assert.equal(errorOf(solarInput(1899, 6, 1, 12, 0)), "out_of_range");
  assert.equal(errorOf(solarInput(2100, 1, 1, 12, 0)), "out_of_range");
  assert.equal(
    errorOf(solarInput(2024, 2, 31, 12, 0, { isLeapMonth: true })),
    "invalid_leap_month",
  );
  assert.equal(
    errorOf(solarInput(2024, 6, 15, 12, 0, { isLeapMonth: true })),
    "invalid_leap_month",
  );
  assert.equal(errorOf(solarInput(2024, 6, 15, 24, 0)), "invalid_time");
  assert.equal(errorOf(solarInput(2024, 6, 15, 10, 60)), "invalid_time");
  assert.equal(errorOf(solarInput(2024, 6, 15, 10, null)), "invalid_time");
  assert.equal(errorOf(solarInput(2024, 6, 15, null, 30)), "invalid_time");
  assert.equal(errorOf(solarInput(2024, 6, 15, 12.5, 0)), "invalid_time");
  assert.equal(
    errorOf({
      calendar: "gregorian",
      year: 2024,
      month: 6,
      day: 15,
      hour: 12,
      minute: 0,
    }),
    "invalid_date",
  );
  assert.equal(
    errorOf({
      calendar: "lunar",
      year: 2020,
      month: 5,
      day: 1,
      isLeapMonth: true,
      hour: 9,
      minute: 30,
    }),
    "invalid_leap_month",
  );
  assert.equal(
    errorOf({
      calendar: "lunar",
      year: 2020,
      month: 4,
      day: 31,
      isLeapMonth: true,
      hour: 9,
      minute: 30,
    }),
    "invalid_date",
  );
  assert.equal(errorOf(solarInput(1800, 1, 1, 12, 0)), "out_of_range");
  assert.equal(chartOf(solarInput(1900, 1, 1, 12, 0)).version, "saju-calc-v1");
  assert.equal(
    chartOf(solarInput(2099, 12, 31, 12, 0)).version,
    "saju-calc-v1",
  );
  // 1961-08-10 00:00~00:29는 +08:30에서 +09:00으로 바뀌며 건너뛴 시각이다.
  assert.equal(errorOf(solarInput(1961, 8, 10, 0, 15)), "nonexistent_time");
  const afterShift = chartOf(solarInput(1961, 8, 10, 0, 30));
  assert.equal(afterShift.flags.dstAdjusted, false);
  assert.deepEqual(afterShift.standardTime, {
    year: 1961,
    month: 8,
    day: 10,
    hour: 0,
    minute: 30,
  });
});

test("만세력 대조 파일은 비어 있고 사례가 생기면 기둥을 맞춘다", () => {
  const cases = JSON.parse(
    readFileSync(
      new URL("./fixtures/saju-cases.json", import.meta.url),
      "utf8",
    ),
  );
  assert.ok(Array.isArray(cases));
  for (const item of cases) {
    const chart = chartOf(item.input);
    assert.equal(text(chart.year), item.expected.year);
    assert.equal(text(chart.month), item.expected.month);
    assert.equal(text(chart.day), item.expected.day);
    assert.equal(text(chart.hour), item.expected.hour);
  }
});

test("사주 계산 코드는 패키지 팔자 함수를 부르지 않는다", () => {
  const dir = fileURLToPath(new URL("../lib/saju/", import.meta.url));
  const source = readdirSync(dir)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n"))
    .join("\n");
  assert.equal(source.includes("EightChar"), false);
  assert.equal(source.includes("getEightChar"), false);
});
