import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const reactServer = require("../node_modules/react/cjs/react.react-server.development.js");
const internals =
  reactServer.__SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

const counselorId = "10000000-0000-4000-8000-0000000000aa";
const otherCounselorId = "10000000-0000-4000-8000-0000000000ab";
const productIds = [
  "20000000-0000-4000-8000-0000000000b1",
  "20000000-0000-4000-8000-0000000000b2",
  "20000000-0000-4000-8000-0000000000b3",
];
const otherProductId = "20000000-0000-4000-8000-0000000000b4";
const minutes = [30, 60, 90];
const nowMs = Date.parse("2026-11-27T03:00:00.000Z");

function loadTree(specifier, adapters = {}) {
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
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name === "react") return reactServer;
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

function withRequest(run) {
  const previous = internals.A;
  const caches = new Map();
  internals.A = {
    getCacheForType(create) {
      let stored = caches.get(create);
      if (!stored) {
        stored = create();
        caches.set(create, stored);
      }
      return stored;
    },
  };
  return Promise.resolve()
    .then(run)
    .finally(() => {
      internals.A = previous;
    });
}

function compare(left, right) {
  const a = Date.parse(left);
  const b = Date.parse(right);
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "eq") return value === filter.value;
    if (filter.op === "in") return filter.value.includes(value);
    const delta = compare(value, filter.value);
    if (filter.op === "lt") return delta < 0;
    if (filter.op === "gt") return delta > 0;
    if (filter.op === "gte") return delta >= 0;
    return false;
  });
}

function createWorld() {
  const products = [
    ...minutes.map((length, index) => ({
      id: productIds[index],
      counselor_id: counselorId,
      name: `테스트 상담 ${length}분`,
      minutes: length,
      price: 30000 + index * 10000,
    })),
    {
      id: otherProductId,
      counselor_id: otherCounselorId,
      name: "다른 상담사 30분",
      minutes: 30,
      price: 30000,
    },
  ];
  const counselors = {
    "counselor-a": { id: counselorId, name: "상담사 A" },
    "counselor-b": { id: otherCounselorId, name: "상담사 B" },
  };
  const expiry = loadTree("../lib/reservations/deposit-expiry.ts");
  const cutoff = expiry.pendingWindowStart(nowMs);
  const rows = [
    {
      counselor_id: counselorId,
      status: "confirmed",
      payment_method: "bank_transfer",
      created_at: new Date(Date.parse(cutoff) - 1).toISOString(),
      starts_at: "2026-11-27T06:00:00.000Z",
      ends_at: "2026-11-27T06:30:00.000Z",
    },
    {
      counselor_id: counselorId,
      status: "pending_payment",
      payment_method: "bank_transfer",
      created_at: new Date(Date.parse(cutoff) - 1).toISOString(),
      starts_at: "2026-11-27T07:00:00.000Z",
      ends_at: "2026-11-27T07:30:00.000Z",
    },
    {
      counselor_id: counselorId,
      status: "pending_payment",
      payment_method: "bank_transfer",
      created_at: cutoff,
      starts_at: "2026-11-27T08:00:00.000Z",
      ends_at: "2026-11-27T08:30:00.000Z",
    },
    {
      counselor_id: counselorId,
      status: "cancelled",
      created_at: cutoff,
      starts_at: "2026-11-27T09:00:00.000Z",
      ends_at: "2026-11-27T09:30:00.000Z",
    },
    {
      counselor_id: counselorId,
      status: "confirmed",
      created_at: cutoff,
      starts_at: "2020-01-01T06:00:00.000Z",
      ends_at: "2020-01-01T06:30:00.000Z",
    },
  ];
  const calls = [];
  const client = {
    from(table) {
      const query = { table, filters: [] };
      const api = {
        select() {
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        in(column, value) {
          query.filters.push({ op: "in", column, value });
          return api;
        },
        lt(column, value) {
          query.filters.push({ op: "lt", column, value });
          return api;
        },
        gt(column, value) {
          query.filters.push({ op: "gt", column, value });
          return api;
        },
        maybeSingle() {
          calls.push(query);
          return Promise.resolve(read(query));
        },
        then(resolve, reject) {
          calls.push(query);
          return Promise.resolve(read(query)).then(resolve, reject);
        },
      };
      return api;
    },
  };
  function read(query) {
    if (query.table === "counselors") {
      const slug = query.filters.find((filter) => filter.column === "slug");
      return { data: counselors[slug?.value] ?? null, error: null };
    }
    if (query.table === "consult_products") {
      const id = query.filters.find((filter) => filter.column === "id");
      const owner = query.filters.find(
        (filter) => filter.column === "counselor_id",
      );
      const product = products.find(
        (item) => item.id === id?.value && item.counselor_id === owner?.value,
      );
      return { data: product ?? null, error: null };
    }
    return {
      data: rows.filter((row) => matches(row, query.filters)),
      error: null,
    };
  }
  const { bookingDates, calculateSlots, addDays } = loadTree(
    "../lib/booking-time.ts",
  );
  const { getAvailabilityCalendar } = loadTree(
    "../lib/reservations/availability.ts",
    { "@/lib/supabase/admin": { createAdminClient: () => client } },
  );
  function busyQueries() {
    return calls.filter((query) => query.table === "reservations");
  }
  function expected(length, at, counselor = counselorId) {
    const now = new Date(at);
    const dates = bookingDates(now);
    const rangeStart = `${dates[0]}T00:00:00+09:00`;
    const rangeEnd = `${addDays(dates[dates.length - 1], 1)}T00:00:00+09:00`;
    const pendingFrom = expiry.pendingWindowStart(at);
    const overlaps = (row) =>
      row.counselor_id === counselor &&
      Date.parse(row.starts_at) < Date.parse(rangeEnd) &&
      Date.parse(row.ends_at) > Date.parse(rangeStart);
    const pending = rows.filter(
      (row) =>
        overlaps(row) &&
        row.status === "pending_payment" &&
        Date.parse(row.created_at) >= Date.parse(pendingFrom),
    );
    const confirmed = rows.filter(
      (row) => overlaps(row) && row.status === "confirmed",
    );
    const busy = [...pending, ...confirmed].map((row) => ({
      starts_at: row.starts_at,
      ends_at: row.ends_at,
    }));
    return dates.map((date) => ({
      date,
      slots: calculateSlots(date, length, busy, now),
    }));
  }
  return {
    calls,
    getAvailabilityCalendar,
    busyQueries,
    expected,
    bookingDates,
    addDays,
  };
}

test("상품 3개의 달력은 같은 기준 시각의 대기·확정 점유를 한 번만 읽는다", async () => {
  const world = createWorld();
  await withRequest(async () => {
    const calendars = await Promise.all(
      productIds.map((productId) =>
        world.getAvailabilityCalendar("counselor-a", productId, nowMs),
      ),
    );
    const busy = world.busyQueries();
    assert.equal(busy.length, 1);
    const { filters } = busy[0];
    assert.deepEqual(filters.find((filter) => filter.column === "status"), {
      op: "in",
      column: "status",
      value: ["pending_payment", "confirmed"],
    });
    const dates = world.bookingDates(new Date(nowMs));
    assert.equal(
      filters.find((filter) => filter.column === "starts_at").value,
      `${world.addDays(dates[dates.length - 1], 1)}T00:00:00+09:00`,
    );
    assert.equal(
      filters.find((filter) => filter.column === "ends_at").value,
      `${dates[0]}T00:00:00+09:00`,
    );
    assert.equal(
      filters.find((filter) => filter.column === "counselor_id").value,
      counselorId,
    );
    minutes.forEach((length, index) => {
      assert.deepEqual(calendars[index], world.expected(length, nowMs));
    });
    assert.notDeepEqual(calendars[0], calendars[2]);
    const day = calendars[0].find((item) => item.date === "2026-11-27");
    const at = (iso) => day.slots.find((slot) => slot.startsAt === iso);
    assert.equal(at("2026-11-27T06:00:00.000Z").available, false);
    assert.equal(at("2026-11-27T07:00:00.000Z").available, true);
    assert.equal(at("2026-11-27T08:00:00.000Z").available, false);

    const later = await world.getAvailabilityCalendar(
      "counselor-a",
      productIds[0],
      nowMs + 1,
    );
    assert.equal(world.busyQueries().length, 2);
    assert.deepEqual(later, world.expected(30, nowMs + 1));
    const laterDay = later.find((item) => item.date === "2026-11-27");
    assert.equal(
      laterDay.slots.find(
        (slot) => slot.startsAt === "2026-11-27T08:00:00.000Z",
      ).available,
      true,
    );

    await world.getAvailabilityCalendar("counselor-b", otherProductId, nowMs);
    assert.equal(world.busyQueries().length, 3);
    assert.equal(
      world
        .busyQueries()[2]
        .filters.find((filter) => filter.column === "counselor_id").value,
      otherCounselorId,
    );
  });
});

test("기준 시각을 넘기지 않아도 한 요청의 상품 달력은 겹침을 한 번만 읽는다", async (t) => {
  const world = createWorld();
  const clock = t.mock.method(Date, "now", () => nowMs);
  await withRequest(async () => {
    const calendars = await Promise.all(
      productIds.map((productId) =>
        world.getAvailabilityCalendar("counselor-a", productId),
      ),
    );
    assert.equal(clock.mock.callCount(), 1);
    assert.equal(world.busyQueries().length, 1);
    minutes.forEach((length, index) => {
      assert.deepEqual(calendars[index], world.expected(length, nowMs));
    });
  });
});

test("요청이 바뀌면 같은 상담사와 기준 시각도 겹침을 다시 읽는다", async () => {
  const world = createWorld();
  const loadThree = () =>
    Promise.all(
      productIds.map((productId) =>
        world.getAvailabilityCalendar("counselor-a", productId, nowMs),
      ),
    );
  await withRequest(loadThree);
  await withRequest(loadThree);
  assert.equal(world.busyQueries().length, 2);
});
