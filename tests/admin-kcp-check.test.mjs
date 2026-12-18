import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

const source = readFileSync(
  new URL("../lib/admin/kcp-check.ts", import.meta.url),
  "utf8",
);
const output = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const now = Date.parse("2026-12-18T05:00:00.000Z");
const cutoff = "2026-12-18T04:50:00.000Z";
const cancelledSince = "2026-12-11T05:00:00.000Z";
const start = (minutes) => new Date(now - minutes * 60_000).toISOString();
const admin = { userId: "admin", email: "admin@example.invalid" };

function load(requireAdmin, createAdminClient) {
  const exports = {};
  const modules = {
    "server-only": {},
    "./auth": { requireAdmin },
    "@/lib/supabase/admin": { createAdminClient },
  };
  class FixedDate extends Date {
    static now() {
      return now;
    }
  }
  new Function("require", "exports", "Date", output)(
    (name) => {
      assert.ok(Object.hasOwn(modules, name), name);
      return modules[name];
    },
    exports,
    FixedDate,
  );
  return exports.getKcpChecks;
}

const sources = [
  {
    table: "saju_orders",
    kind: "report",
    display: "order_no",
    number: "payment_id",
    amount: "amount",
    statusKey: "payment_status",
    status: "pending",
    closed: ["paid", "refunded"],
  },
  {
    table: "saju_chat_orders",
    kind: "pass",
    display: "id",
    number: "payment_id",
    amount: "amount",
    statusKey: "payment_status",
    status: "pending",
    closed: ["paid", "refunded"],
  },
  {
    table: "orders",
    kind: "shop",
    display: "order_no",
    number: "kcp_order_no",
    amount: "total",
    statusKey: "status",
    status: "pending_payment",
    closed: ["payment_confirmed", "shipping", "completed"],
  },
  {
    table: "reservations",
    kind: "booking",
    display: "reservation_no",
    number: "kcp_order_no",
    amount: "price",
    statusKey: "status",
    status: "pending_payment",
    closed: ["confirmed", "completed"],
  },
];

function fixtures(spec, index) {
  const row = {
    id: `${spec.kind}-old`,
    [spec.number]: `merchant-${spec.kind}`,
    [spec.amount]: 1000 + index,
    [spec.statusKey]: spec.status,
    payment_method: index % 2 ? "kcp_test" : "kcp_live",
    kcp_tno: null,
    kcp_approval_started_at: start(index === 3 ? 8 * 24 * 60 : 10 + index),
    customer_name: "모형 이름",
    customer_phone: "010-0000-0000",
    customer_email: "buyer@example.invalid",
    birth_input: { year: 2000 },
  };
  if (spec.display !== "id") row[spec.display] = `number-${spec.kind}`;
  const cancelled = {
    ...row,
    id: `${spec.kind}-cancelled`,
    [spec.number]: `merchant-${spec.kind}-cancelled`,
    [spec.statusKey]: "cancelled",
    kcp_approval_started_at: index === 0 ? cancelledSince : start(2 + index),
  };
  if (spec.display !== "id") cancelled[spec.display] += "-cancelled";
  const excluded = [
    { kcp_approval_started_at: start(9) },
    { kcp_approval_started_at: "2026-12-18T04:50:00.001Z" },
    { kcp_approval_started_at: null },
    { kcp_tno: "12345678901234" },
    { payment_method: "bank_transfer" },
    { payment_method: "portone_test" },
    { payment_method: "card" },
    ...spec.closed.map((status) => ({ [spec.statusKey]: status })),
  ].map((patch, i) => ({ ...row, ...patch, id: `${spec.kind}-excluded-${i}` }));
  const excludedCancellations = [
    { kcp_approval_started_at: start(8 * 24 * 60) },
    { kcp_approval_started_at: "2026-12-11T04:59:59.999Z" },
    { kcp_approval_started_at: "2026-12-18T05:00:00.001Z" },
    { kcp_approval_started_at: null },
    { kcp_tno: "12345678901234" },
    { payment_method: "bank_transfer" },
    { payment_method: "portone_test" },
    { payment_method: "card" },
  ].map((patch, i) => ({
    ...cancelled,
    ...patch,
    id: `${spec.kind}-cancellation-excluded-${i}`,
  }));
  return [row, cancelled, ...excluded, ...excludedCancellations];
}

function fakeDb(data, failedTable) {
  const requests = [];
  const db = createClient("http://mock.invalid", "fixture-key", {
    auth: { persistSession: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        const table = url.pathname.split("/").at(-1);
        const params = url.searchParams;
        const spec = sources.find((source) => source.table === table);
        assert.ok(spec, table);
        assert.equal(init.method, "GET");
        requests.push({ table, params });
        if (table === failedTable) {
          return Response.json({ message: "mock DB failure" }, { status: 500 });
        }

        const selection = params
          .get("select")
          .split(",")
          .map((field) => {
            const [alias, column = alias] = field.split(":");
            return [alias, column];
          });
        assert.deepEqual(selection, [
          ["id", "id"],
          ["displayNo", spec.display],
          ["orderNo", spec.number],
          ["amount", spec.amount],
          ["paymentMethod", "payment_method"],
          ["approvalStartedAt", "kcp_approval_started_at"],
          ["status", spec.statusKey],
        ]);
        assert.equal(params.get("payment_method"), "in.(kcp_test,kcp_live)");
        assert.equal(params.get("kcp_tno"), "is.null");
        assert.equal(
          params.get("or"),
          `(and(${spec.statusKey}.eq.${spec.status},kcp_approval_started_at.lte.${cutoff}),and(${spec.statusKey}.eq.cancelled,kcp_approval_started_at.gte.${cancelledSince},kcp_approval_started_at.lte.2026-12-18T05:00:00.000Z))`,
        );
        const matches = data[table].filter((row) => {
          if (
            !["kcp_test", "kcp_live"].includes(row.payment_method) ||
            row.kcp_tno !== null ||
            row.kcp_approval_started_at === null
          ) {
            return false;
          }
          const startedAt = Date.parse(row.kcp_approval_started_at);
          const status = row[spec.statusKey];
          return (
            (status === spec.status && startedAt <= Date.parse(cutoff)) ||
            (status === "cancelled" &&
              startedAt >= Date.parse(cancelledSince) &&
              startedAt <= now)
          );
        });
        assert.equal(params.get("order"), "kcp_approval_started_at.asc,id.asc");
        matches.sort(
          (a, b) =>
            Date.parse(a.kcp_approval_started_at) -
              Date.parse(b.kcp_approval_started_at) || a.id.localeCompare(b.id),
        );
        const offset = Number(params.get("offset") ?? 0);
        const limit = Number(params.get("limit") ?? 1000);
        return Response.json(
          matches
            .slice(offset, offset + limit)
            .map((row) =>
              Object.fromEntries(
                selection.map(([alias, column]) => [alias, row[column]]),
              ),
            ),
        );
      },
    },
  });
  return { db, requests };
}

const data = Object.fromEntries(
  sources.map((spec, index) => [spec.table, fixtures(spec, index)]),
);

function expectedRow(spec, row, group) {
  return {
    kind: spec.kind,
    group,
    id: row.id,
    displayNo: row[spec.display],
    orderNo: row[spec.number],
    amount: row[spec.amount],
    paymentMethod: row.payment_method,
    approvalStartedAt: row.kcp_approval_started_at,
    status: row[spec.statusKey],
  };
}

test("관리자 확인 뒤 네 표에서 10분 이상 지난 미저장 KCP 대기 건만 개인정보 없이 읽는다", async () => {
  const { db, requests } = fakeDb(data);
  let authorized = false;
  const getKcpChecks = load(
    async () => {
      authorized = true;
      return admin;
    },
    () => {
      assert.equal(authorized, true);
      return db;
    },
  );
  const expected = sources
    .map((spec) => expectedRow(spec, data[spec.table][0], "pending"))
    .reverse();

  const result = await getKcpChecks();
  assert.deepEqual(
    result.filter(({ group }) => group === "pending"),
    expected,
  );
  assert.deepEqual(
    requests.map(({ table }) => table).sort(),
    Object.keys(data).sort(),
  );
});

test("네 표의 취소 건은 최근 7일 안에 승인 시작 기록이 있고 거래번호가 없을 때만 분리한다", async () => {
  const result = await load(
    async () => admin,
    () => fakeDb(data).db,
  )();
  const [report, pass, shop, booking] = sources;
  assert.deepEqual(
    result.filter(({ group }) => group !== "pending"),
    [report, booking, shop, pass].map((spec) =>
      expectedRow(spec, data[spec.table][1], "cancelled"),
    ),
  );
});

test("관리자 권한 확인이 실패하면 서비스 역할 클라이언트를 만들지 않는다", async () => {
  const createAdminClient = () => assert.fail("관리자 권한 없이 DB 접근");
  assert.equal(await load(async () => null, createAdminClient)(), null);
  const redirect = new Error("admin login redirect");
  const getKcpChecks = load(async () => {
    throw redirect;
  }, createAdminClient);
  await assert.rejects(getKcpChecks(), (error) => error === redirect);
});

test("두 묶음이 모두 비었을 때 빈 목록을 반환하고, 한 표라도 실패하면 오류를 돌려준다", async () => {
  const empty = Object.fromEntries(sources.map(({ table }) => [table, []]));
  assert.deepEqual(
    await load(
      async () => admin,
      () => fakeDb(empty).db,
    )(),
    [],
  );
  await assert.rejects(
    load(
      async () => admin,
      () => fakeDb(data, "orders").db,
    )(),
    { message: "카드 결제 확인 목록을 불러오지 못했습니다." },
  );
});

test("한 표의 결과가 PostgREST 기본 한도를 넘어도 전부 오래된 순으로 반환한다", async () => {
  const [row, cancelled] = data.orders;
  const orders = Array.from({ length: 1001 }, (_, index) => ({
    ...row,
    id: String(index).padStart(4, "0"),
  })).reverse();
  const { db, requests } = fakeDb({ ...data, orders: [cancelled, ...orders] });
  const result = await load(
    async () => admin,
    () => db,
  )();

  assert.deepEqual(
    result.filter(({ kind }) => kind === "shop").map(({ id }) => id),
    [...orders.map(({ id }) => id).reverse(), cancelled.id],
  );
  assert.deepEqual(
    requests
      .filter(({ table }) => table === "orders")
      .map(({ params }) => params.get("offset")),
    ["0", "1000"],
  );
});
