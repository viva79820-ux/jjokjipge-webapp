import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const { bookingConfig } = loadTree("../lib/booking-config.ts");
const bookingTime = loadTree("../lib/booking-time.ts");
const display = loadTree("../lib/reservations/lookup/display.ts");
const { addDays, calculateSlots, koreanDate, reservationTimeLabel, timeLabel } =
  bookingTime;

const date = "2026-12-01";
const now = new Date("2026-12-01T00:00:00.000Z");
const start2330 = "2026-12-01T14:30:00.000Z";
const start2300 = "2026-12-01T14:00:00.000Z";
const midnight = "2026-12-01T15:00:00.000Z";

function source(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

test("예약 마감은 24시이고 다른 예약 설정은 그대로다", () => {
  assert.equal(bookingConfig.openHour, 12);
  assert.equal(bookingConfig.closeHour, 24);
  assert.equal(bookingConfig.slotMinutes, 30);
  assert.equal(bookingConfig.maxDaysAhead, 14);
  assert.equal(bookingConfig.minLeadMinutes, 120);
  assert.equal(bookingConfig.depositHours, 24);
});

test("30분 상품의 마지막 칸은 23:30이고 60분 상품은 23:00까지다", () => {
  const slots30 = calculateSlots(date, 30, [], now);
  const slots60 = calculateSlots(date, 60, [], now);
  assert.equal(slots30[0].startsAt, "2026-12-01T03:00:00.000Z");
  assert.equal(timeLabel(slots30[0].startsAt), "12:00");
  assert.equal(slots60[0].startsAt, slots30[0].startsAt);
  assert.equal(slots30.at(-1).startsAt, start2330);
  assert.equal(timeLabel(slots30.at(-1).startsAt), "23:30");
  assert.equal(slots30.at(-1).available, true);
  assert.equal(slots60.at(-1).startsAt, start2300);
  assert.equal(timeLabel(slots60.at(-1).startsAt), "23:00");
  assert.equal(slots60.at(-1).available, true);
  assert.equal(
    slots60.some((slot) => slot.startsAt === start2330),
    false,
  );
  assert.ok(slots30.every((slot) => !slot.startsAt.includes("T24:")));
  assert.ok(slots60.every((slot) => !slot.startsAt.includes("T24:")));
});

test("23:30에 시작하는 30분 상담은 다음 날 00:00(서울)에 끝난다", () => {
  const end = new Date(Date.parse(start2330) + 30 * 60000).toISOString();
  assert.equal(end, midnight);
  assert.equal(koreanDate(new Date(end)), "2026-12-02");
  assert.equal(timeLabel(end), "00:00");
  assert.equal(
    new Date(Date.parse(start2300) + 60 * 60000).toISOString(),
    midnight,
  );
  assert.equal(reservationTimeLabel(start2330, end), "12. 1. (화) 23:30~자정");
  assert.equal(
    reservationTimeLabel(
      "2026-12-01T03:00:00.000Z",
      "2026-12-01T03:30:00.000Z",
    ),
    "12. 1. (화) 12:00~12:30",
  );
  assert.deepEqual(display.formatSchedule(start2330, end), {
    date: "2026년 12월 1일 화",
    startTime: "23:30",
    endTime: "자정",
  });
  const pastMidnight = display.formatSchedule(
    "2026-11-12T14:30:00.000Z",
    "2026-11-12T15:30:00.000Z",
  );
  assert.equal(pastMidnight.date, "2026년 11월 12일 목 ~ 2026년 11월 13일 금");
  assert.equal(pastMidnight.endTime, "00:30");
});

test("자정을 넘는 예약은 겹치고, 끝나는 시각이 같으면 다음 칸을 막지 않는다", () => {
  const crossing = [{ starts_at: start2330, ends_at: midnight }];
  const slots30 = calculateSlots(date, 30, crossing, now);
  assert.equal(
    slots30.find((slot) => slot.startsAt === start2330).available,
    false,
  );
  assert.equal(
    slots30.find((slot) => slot.startsAt === start2300).available,
    true,
  );
  const slots60 = calculateSlots(date, 60, crossing, now);
  assert.equal(
    slots60.find((slot) => slot.startsAt === start2300).available,
    false,
  );
  assert.equal(
    slots60.some((slot) => slot.startsAt === start2330),
    false,
  );
  const touching = [{ starts_at: start2300, ends_at: start2330 }];
  assert.equal(
    calculateSlots(date, 30, touching, now).find(
      (slot) => slot.startsAt === start2330,
    ).available,
    true,
  );
  const nextDay = calculateSlots("2026-12-02", 30, crossing, now);
  assert.equal(nextDay[0].startsAt, "2026-12-02T03:00:00.000Z");
  assert.equal(timeLabel(nextDay[0].startsAt), "12:00");
  assert.equal(nextDay[0].available, true);
});

test("예약 생성 재검사와 겹침 조회 창은 자정을 다음 날 00:00으로 둔다", () => {
  assert.equal(
    calculateSlots(date, 30, [], now).some(
      (slot) => slot.startsAt === start2330 && slot.available,
    ),
    true,
  );
  assert.equal(
    calculateSlots(date, 60, [], now).some(
      (slot) => slot.startsAt === start2330 && slot.available,
    ),
    false,
  );
  const actions = source("../lib/reservations/actions.ts");
  const availability = source("../lib/reservations/availability.ts");
  const booking = source("../lib/booking-time.ts");
  assert.equal(actions.includes("T24:"), false);
  assert.equal(availability.includes("T24:"), false);
  assert.equal(booking.includes("T24:"), false);
  assert.match(
    actions,
    /calculateSlots\(date, context\.product\.minutes, \[\]\)/,
  );
  assert.match(
    actions,
    /Date\.parse\(start\) \+ context\.product\.minutes \* 60000/,
  );
  assert.ok(availability.includes("`${addDays(last, 1)}T00:00:00+09:00`"));
  const windowEnd = `${addDays(date, 1)}T00:00:00+09:00`;
  assert.equal(windowEnd, "2026-12-02T00:00:00+09:00");
  assert.ok(Date.parse(start2330) < Date.parse(windowEnd));
  assert.ok(Date.parse(midnight) > Date.parse(`${date}T00:00:00+09:00`));
  assert.equal(Date.parse(midnight) > Date.parse(windowEnd), false);
});
