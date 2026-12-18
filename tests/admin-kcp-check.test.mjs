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
    closed: ["paid", "cancelled", "refunded"],
  },
  {
    table: "saju_chat_orders",
    kind: "pass",
    display: "id",
    number: "payment_id",
    amount: "amount",
    statusKey: "payment_status",
    status: "pending",
    closed: [
      "paid",
      "cancelled",
      "refunded",
      "refund_pending",
      "partially_refunded",
    ],
  },
  {
    table: "orders",
    kind: "shop",
    display: "order_no",
    number: "kcp_order_no",
    amount: "total",
    statusKey: "status",
    status: "pending_payment",
    closed: ["payment_confirmed", "shipping", "completed", "cancelled"],
  },
  {
    table: "reservations",
    kind: "booking",
    display: "reservation_no",
    number: "kcp_order_no",
    amount: "price",
    statusKey: "status",
    status: "pending_payment",
    closed: ["confirmed", "completed", "cancelled"],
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
    kcp_approval_started_at: start(10 + index),
    customer_name: "모형 이름",
    customer_phone: "010-0000-0000",
    customer_email: "buyer@example.invalid",
    birth_input: { year: 2000 },
  };
  if (spec.display !== "id") row[spec.display] = `number-${spec.kind}`;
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
  return [row, ...excluded];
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
        ]);
        assert.equal(params.get("kcp_approval_started_at"), `lte.${cutoff}`);
        const matches = data[table].filter((row) =>
          [...params].every(([column, filter]) => {
            if (["select", "order", "offset", "limit"].includes(column))
              return true;
            const [op, value] = [
              filter.slice(0, filter.indexOf(".")),
              filter.slice(filter.indexOf(".") + 1),
            ];
            if (op === "eq") return row[column] === value;
            if (op === "in")
              return value.slice(1, -1).split(",").includes(row[column]);
            if (op === "is" && value === "null") return row[column] === null;
            if (op === "lte")
              return (
                row[column] !== null &&
                Date.parse(row[column]) <= Date.parse(value)
              );
            assert.fail(`unexpected filter: ${column} ${filter}`);
          }),
        );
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
    .map((spec) => {
      const [row] = data[spec.table];
      return {
        kind: spec.kind,
        id: row.id,
        displayNo: row[spec.display],
        orderNo: row[spec.number],
        amount: row[spec.amount],
        paymentMethod: row.payment_method,
        approvalStartedAt: row.kcp_approval_started_at,
      };
    })
    .reverse();

  assert.deepEqual(await getKcpChecks(), expected);
  assert.deepEqual(
    requests.map(({ table }) => table).sort(),
    Object.keys(data).sort(),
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

test("대기 건이 없을 때만 빈 목록을 반환하고, 한 표라도 실패하면 오류를 돌려준다", async () => {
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
  const [row] = data.orders;
  const orders = Array.from({ length: 1001 }, (_, index) => ({
    ...row,
    id: String(index).padStart(4, "0"),
  })).reverse();
  const { db, requests } = fakeDb({ ...data, orders });
  const result = await load(
    async () => admin,
    () => db,
  )();

  assert.deepEqual(
    result.filter(({ kind }) => kind === "shop").map(({ id }) => id),
    orders.map(({ id }) => id).reverse(),
  );
  assert.deepEqual(
    requests
      .filter(({ table }) => table === "orders")
      .map(({ params }) => params.get("offset")),
    ["0", "1000"],
  );
});
