import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import * as orderRules from "../lib/admin/order-rules.ts";
import * as reservationRules from "../lib/admin/reservation-rules.ts";

const ts = createRequire(import.meta.url)("typescript");
const id = "11111111-1111-4111-8111-111111111111";

function loadModule(file, adapters) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (!(name in adapters)) throw new Error(`Unexpected dependency: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

function harness(responses) {
  const calls = [];
  const db = {
    from(table) {
      const index = calls.length;
      const steps = [["from", table]];
      calls.push(steps);
      const query = {};
      for (const method of [
        "select",
        "eq",
        "neq",
        "gte",
        "lt",
        "order",
        "range",
        "returns",
      ])
        query[method] = (...args) => {
          steps.push([method, ...args]);
          return query;
        };
      query.then = (resolve) => Promise.resolve(responses[index]).then(resolve);
      return query;
    },
  };
  const adapters = {
    "server-only": {},
    "./auth": { requireAdmin: async () => ({}) },
    "@/lib/supabase/server": { createClient: async () => db },
    "./reservation-rules": reservationRules,
    "./order-rules": orderRules,
  };
  return {
    calls,
    reservations: loadModule("../lib/admin/reservations.ts", adapters),
    orders: loadModule("../lib/admin/orders.ts", adapters),
  };
}

function pageCount(count, size) {
  return Math.max(1, Math.ceil(count / size));
}

function searchOf(url) {
  return Object.fromEntries(new URL(url, "https://test.invalid").searchParams);
}

test("예약 전체 목록은 취소 건을 기본으로 숨기고 페이지 수에서 뺀다", async () => {
  const filters = reservationRules.parseFilters({
    from: "2026-11-04",
    to: "2026-11-04",
    counselor: id,
    page: "2",
  });
  assert.equal(reservationRules.hidesCancelled(filters), true);
  assert.equal(filters.includeCancelled, false);
  assert.equal(filters.excludeCancelled, false);
  assert.equal(
    reservationRules.listUrl(filters),
    `/admin/reservations?from=2026-11-04&to=2026-11-04&counselor=${id}&page=2`,
  );
  const h = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 21, error: null },
    { count: 20, error: null },
  ]);
  const result = await h.reservations.getReservationList(filters);
  assert.equal(result.count, 21);
  assert.equal(result.hiddenCancelled, 20);
  assert.equal(pageCount(result.count, reservationRules.PAGE_SIZE), 2);
  assert.equal(
    pageCount(
      result.count + result.hiddenCancelled,
      reservationRules.PAGE_SIZE,
    ),
    3,
  );
  assert.equal(
    filters.page > pageCount(result.count, reservationRules.PAGE_SIZE),
    false,
  );
  assert.equal(3 > pageCount(result.count, reservationRules.PAGE_SIZE), true);
  const list = h.calls[1];
  assert.ok(
    list.some(
      (step) =>
        step[0] === "neq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    list.some((step) => step[0] === "eq" && step[1] === "status"),
    false,
  );
  assert.ok(
    list.some(
      (step) => step[0] === "range" && step[1] === 20 && step[2] === 39,
    ),
  );
  assert.ok(
    list.some(
      (step) => step[0] === "gte" && step[2] === "2026-11-03T15:00:00.000Z",
    ),
  );
  assert.ok(
    list.some(
      (step) => step[0] === "lt" && step[2] === "2026-11-04T15:00:00.000Z",
    ),
  );
  assert.ok(
    list.some(
      (step) =>
        step[0] === "eq" && step[1] === "counselor_id" && step[2] === id,
    ),
  );
  const hidden = h.calls[2];
  assert.deepEqual(hidden[0], ["from", "reservations"]);
  assert.ok(
    hidden.some(
      (step) =>
        step[0] === "select" &&
        step[2]?.head === true &&
        step[2]?.count === "exact",
    ),
  );
  assert.ok(
    hidden.some(
      (step) =>
        step[0] === "eq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    hidden.some((step) => step[0] === "range"),
    false,
  );
  assert.ok(
    hidden.some(
      (step) => step[0] === "gte" && step[2] === "2026-11-03T15:00:00.000Z",
    ),
  );
  assert.ok(
    hidden.some(
      (step) => step[0] === "lt" && step[2] === "2026-11-04T15:00:00.000Z",
    ),
  );
  assert.ok(
    hidden.some(
      (step) =>
        step[0] === "eq" && step[1] === "counselor_id" && step[2] === id,
    ),
  );
  assert.equal(h.calls.length, 3);
});

test("include_cancelled=1은 예약 취소 건을 목록과 페이지 수에 포함한다", async () => {
  const filters = reservationRules.parseFilters({
    include_cancelled: "1",
    page: "2",
  });
  assert.equal(reservationRules.hidesCancelled(filters), false);
  assert.equal(
    reservationRules.listUrl(filters),
    "/admin/reservations?page=2&include_cancelled=1",
  );
  assert.equal(
    reservationRules.safeReturn(reservationRules.listUrl(filters)),
    reservationRules.listUrl(filters),
  );
  const shown = reservationRules.listUrl(
    { ...filters, includeCancelled: false, excludeCancelled: false },
    1,
  );
  assert.equal(shown, "/admin/reservations");
  const h = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 41, error: null },
  ]);
  const result = await h.reservations.getReservationList(filters);
  assert.equal(result.count, 41);
  assert.equal(result.hiddenCancelled, 0);
  assert.equal(pageCount(result.count, reservationRules.PAGE_SIZE), 3);
  assert.equal(h.calls.length, 2);
  assert.equal(
    h.calls[1].some((step) => step[0] === "neq"),
    false,
  );
  assert.ok(
    h.calls[1].some(
      (step) => step[0] === "range" && step[1] === 20 && step[2] === 39,
    ),
  );
});

test("예약 상태를 취소로 고르면 취소 건만 조회한다", async () => {
  const filters = reservationRules.parseFilters({ status: "cancelled" });
  assert.equal(reservationRules.hidesCancelled(filters), false);
  assert.equal(
    reservationRules.listUrl(filters),
    "/admin/reservations?status=cancelled",
  );
  const h = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 4, error: null },
  ]);
  const result = await h.reservations.getReservationList(filters);
  assert.equal(result.count, 4);
  assert.equal(result.hiddenCancelled, 0);
  assert.equal(pageCount(result.count, reservationRules.PAGE_SIZE), 1);
  assert.equal(h.calls.length, 2);
  assert.ok(
    h.calls[1].some(
      (step) =>
        step[0] === "eq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    h.calls[1].some((step) => step[0] === "neq"),
    false,
  );
});

test("예전 exclude_cancelled=1은 예약 기본 숨김과 같고 주소는 유지한다", async () => {
  const filters = reservationRules.parseFilters({
    exclude_cancelled: "1",
    from: "2026-11-04",
    to: "2026-11-04",
    page: "2",
  });
  assert.equal(reservationRules.hidesCancelled(filters), true);
  assert.equal(filters.excludeCancelled, true);
  const next = reservationRules.listUrl(filters, 3);
  assert.equal(
    next,
    "/admin/reservations?from=2026-11-04&to=2026-11-04&page=3&exclude_cancelled=1",
  );
  const parsed = reservationRules.parseFilters(searchOf(next));
  assert.equal(parsed.excludeCancelled, true);
  assert.equal(parsed.includeCancelled, false);
  assert.equal(parsed.page, 3);
  assert.equal(reservationRules.hidesCancelled(parsed), true);
  assert.equal(reservationRules.safeReturn(next), next);
  const show = reservationRules.listUrl(
    { ...filters, includeCancelled: true, excludeCancelled: false },
    1,
  );
  assert.equal(
    show,
    "/admin/reservations?from=2026-11-04&to=2026-11-04&include_cancelled=1",
  );
  const h = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 21, error: null },
    { count: 6, error: null },
  ]);
  const result = await h.reservations.getReservationList(filters);
  assert.equal(result.hiddenCancelled, 6);
  assert.equal(pageCount(result.count, reservationRules.PAGE_SIZE), 2);
  assert.ok(
    h.calls[1].some((step) => step[0] === "neq" && step[2] === "cancelled"),
  );
  const explicit = reservationRules.parseFilters({
    status: "cancelled",
    exclude_cancelled: "1",
  });
  assert.equal(reservationRules.hidesCancelled(explicit), false);
  const onlyCancelled = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 2, error: null },
  ]);
  await onlyCancelled.reservations.getReservationList(explicit);
  assert.ok(
    onlyCancelled.calls[1].some(
      (step) =>
        step[0] === "eq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    onlyCancelled.calls[1].some((step) => step[0] === "neq"),
    false,
  );
});

test("예약 취소 필터의 잘못된 값은 거부한다", () => {
  for (const search of [
    { include_cancelled: "true" },
    { include_cancelled: "0" },
    { include_cancelled: "2" },
    { include_cancelled: ["1"] },
    { include_cancelled: "1", exclude_cancelled: "1" },
    { exclude_cancelled: "true" },
    { exclude_cancelled: ["1"] },
  ])
    assert.equal(reservationRules.parseFilters(search), null);
  assert.equal(
    reservationRules.safeReturn(
      "/admin/reservations?include_cancelled=1&exclude_cancelled=1",
    ),
    "/admin/reservations",
  );
  assert.equal(
    reservationRules.safeReturn("/admin/reservations?include_cancelled=yes"),
    "/admin/reservations",
  );
});

test("숨긴 예약 수를 불러오지 못하면 목록 오류로 알리고 원문은 감춘다", async () => {
  const h = harness([
    { data: [{ id, name: "상담사" }], error: null },
    { data: [], count: 1, error: null },
    { count: null, error: { message: "secret customer data" } },
  ]);
  await assert.rejects(
    () => h.reservations.getReservationList(reservationRules.parseFilters({})),
    (error) => {
      assert.match(error.message, /예약 목록/);
      assert.equal(error.message.includes("secret"), false);
      return true;
    },
  );
});

test("주문 전체 목록은 취소 건을 기본으로 숨기고 페이지 수에서 뺀다", async () => {
  const filters = orderRules.parseOrderFilters({ page: "2" });
  assert.equal(orderRules.hidesCancelled(filters), true);
  assert.equal(filters.includeCancelled, false);
  assert.equal(orderRules.orderListUrl(filters), "/admin/orders?page=2");
  const h = harness([
    { data: [], count: 21, error: null },
    { count: 20, error: null },
  ]);
  const result = await h.orders.getOrderList(filters);
  assert.equal(result.count, 21);
  assert.equal(result.hiddenCancelled, 20);
  assert.equal(pageCount(result.count, orderRules.ORDER_PAGE_SIZE), 2);
  assert.equal(
    pageCount(
      result.count + result.hiddenCancelled,
      orderRules.ORDER_PAGE_SIZE,
    ),
    3,
  );
  assert.equal(3 > pageCount(result.count, orderRules.ORDER_PAGE_SIZE), true);
  assert.ok(
    h.calls[0].some(
      (step) =>
        step[0] === "neq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.ok(
    h.calls[0].some(
      (step) => step[0] === "range" && step[1] === 20 && step[2] === 39,
    ),
  );
  assert.ok(
    h.calls[1].some(
      (step) =>
        step[0] === "eq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    h.calls[1].some((step) => step[0] === "range"),
    false,
  );
  assert.equal(h.calls.length, 2);
});

test("include_cancelled=1은 주문 취소 건을 목록과 페이지 수에 포함한다", async () => {
  const filters = orderRules.parseOrderFilters({
    include_cancelled: "1",
    page: "2",
  });
  assert.equal(orderRules.hidesCancelled(filters), false);
  assert.equal(
    orderRules.orderListUrl(filters),
    "/admin/orders?page=2&include_cancelled=1",
  );
  assert.equal(
    orderRules.safeOrderReturn(orderRules.orderListUrl(filters)),
    orderRules.orderListUrl(filters),
  );
  assert.equal(
    orderRules.orderListUrl({ ...filters, includeCancelled: false }, 1),
    "/admin/orders",
  );
  const h = harness([{ data: [], count: 41, error: null }]);
  const result = await h.orders.getOrderList(filters);
  assert.equal(result.count, 41);
  assert.equal(result.hiddenCancelled, 0);
  assert.equal(pageCount(result.count, orderRules.ORDER_PAGE_SIZE), 3);
  assert.equal(h.calls.length, 1);
  assert.equal(
    h.calls[0].some((step) => step[0] === "neq"),
    false,
  );
});

test("주문 상태를 취소로 고르면 취소 건만 조회한다", async () => {
  const filters = orderRules.parseOrderFilters({ status: "cancelled" });
  assert.equal(orderRules.hidesCancelled(filters), false);
  assert.equal(
    orderRules.orderListUrl(filters),
    "/admin/orders?status=cancelled",
  );
  const h = harness([{ data: [], count: 4, error: null }]);
  const result = await h.orders.getOrderList(filters);
  assert.equal(result.count, 4);
  assert.equal(result.hiddenCancelled, 0);
  assert.equal(pageCount(result.count, orderRules.ORDER_PAGE_SIZE), 1);
  assert.ok(
    h.calls[0].some(
      (step) =>
        step[0] === "eq" && step[1] === "status" && step[2] === "cancelled",
    ),
  );
  assert.equal(
    h.calls[0].some((step) => step[0] === "neq"),
    false,
  );
});

test("주문 취소 필터의 잘못된 값은 거부한다", () => {
  for (const search of [
    { include_cancelled: "true" },
    { include_cancelled: "0" },
    { include_cancelled: ["1"] },
    { exclude_cancelled: "1" },
    { status: "cancelled", extra: "1" },
    { page: "0" },
  ])
    assert.equal(orderRules.parseOrderFilters(search), null);
  assert.equal(
    orderRules.safeOrderReturn("/admin/orders?include_cancelled=yes"),
    "/admin/orders",
  );
  assert.equal(
    orderRules.safeOrderReturn("/admin/orders?include_cancelled=1&page=2"),
    "/admin/orders?page=2&include_cancelled=1",
  );
});

test("숨긴 주문 수를 불러오지 못하면 목록 오류로 알리고 원문은 감춘다", async () => {
  const h = harness([
    { data: [], count: 1, error: null },
    { count: null, error: { message: "secret customer data" } },
  ]);
  await assert.rejects(
    () => h.orders.getOrderList(orderRules.parseOrderFilters({})),
    (error) => {
      assert.match(error.message, /주문 목록/);
      assert.equal(error.message.includes("secret"), false);
      return true;
    },
  );
});

test("목록 화면은 숨김 링크를 보여주고 보이는 건수로 페이지를 센다", () => {
  const reservations = readFileSync(
    new URL("../app/admin/(panel)/reservations/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const orders = readFileSync(
    new URL("../app/admin/(panel)/orders/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  for (const source of [reservations, orders]) {
    assert.match(source, /취소 \{result\.hiddenCancelled\}건 숨김 · 보기/);
    assert.match(source, /취소 건을 함께 보는 중 · 숨기기/);
    assert.equal(source.includes('"use cache"'), false);
    assert.equal(source.includes("'use cache'"), false);
    const guard = source.indexOf("gateAdminPage");
    const query = source.search(/get(?:Reservation|Order)List\s*\(/);
    assert.ok(guard >= 0 && query > guard);
  }
  assert.match(reservations, /Math\.ceil\(result\.count \/ PAGE_SIZE\)/);
  assert.match(orders, /Math\.ceil\(result\.count \/ ORDER_PAGE_SIZE\)/);
  assert.equal(reservations.includes("취소 예약 제외"), false);
  assert.equal(reservations.includes('"use cache"'), false);
  assert.equal(
    readFileSync(
      new URL("../lib/admin/reservations.ts", import.meta.url),
      "utf8",
    ).replace(/\r\n/g, "\n").includes("use cache"),
    false,
  );
  assert.equal(
    readFileSync(
      new URL("../lib/admin/orders.ts", import.meta.url),
      "utf8",
    ).replace(/\r\n/g, "\n").includes("use cache"),
    false,
  );
});
