import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229200000_points_charge_purge.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replaceAll("\r\n", "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_charge_purge_preflight.sql");
const rollbackCheck = read(sqlTests, "points_charge_purge_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  ?.split("-- END ROLLBACK SQL")[0]
  .replace(/^-- ?/gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;

test("충전 주문 정리 사전·롤백 검사에서 마이그레이션 원본을 참조한다", () => {
  assert.match(preflight, /POINT_CHARGE_PURGE_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
});

test(
  "충전 주문은 취소됐고 주문 시각부터 30일을 넘긴 경우에만 지운다",
  {
    skip: canRunPostgres
      ? false
      : "SAJU_TEST_POSTGRES_BIN과 SAJU_TEST_PG_MODULE이 필요합니다.",
  },
  async (t) => {
    const { db, connect } = await startIsolatedPostgres(t);
    await db.query(supabaseBootstrap);
    await db.query(`
      alter table auth.users add column email varchar(255),
        add column email_confirmed_at timestamptz,
        add column is_anonymous boolean not null default false;
      grant usage on schema auth to anon, authenticated, service_role;
    `);
    await assert.rejects(db.query(preflight), {
      message: "POINT_CHARGE_PURGE_PREREQUISITE_FAILED",
    });
    const prior = readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < filename)
      .sort();
    for (const name of prior) {
      await db.query(read(migrations, name));
    }
    t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);
    await db.query(`
      alter default privileges in schema public
        grant execute on functions to anon, authenticated, service_role;
    `);

    const expectPreflight = async () =>
      assert.deepEqual((await db.query(preflight)).at(-1).rows, [
        { result: "POINT_CHARGE_PURGE_PREFLIGHT_OK" },
      ]);
    await expectPreflight();
    const checks = await db.query(
      rollbackCheck.replace(include, () => migration),
    );
    assert.deepEqual(checks.at(-1).rows, [
      { result: "POINT_CHARGE_PURGE_ROLLBACK_OK" },
    ]);
    await db.query(migration);
    await assert.rejects(db.query(preflight), {
      message: "POINT_CHARGE_PURGE_OBJECT_ALREADY_EXISTS",
    });

    const now = "2026-03-20T12:00:00Z";
    await db.query(
      `
      insert into public.point_charge_orders (
        order_no, request_key, amount, bonus_percent, bonus_points, payment_status,
        depositor_name, created_at, updated_at, deposit_due_at,
        cancelled_at, paid_at, deposit_confirmed_by
      )
      select 'P-20260218-' || lpad(seed.no::text, 4, '0'), gen_random_uuid(),
        10000, 0, 0, seed.status, '격리 시험',
        $1::timestamptz - seed.age, $1, $1 - seed.age + interval '24 hours',
        case when seed.status = 'cancelled' then $1 end,
        case when seed.status = 'paid' then $1 - seed.age end,
        case when seed.status = 'paid' then gen_random_uuid() end
      from (values
        (1, 'cancelled', interval '720 hours 1 microsecond'),
        (2, 'cancelled', interval '720 hours'),
        (3, 'cancelled', interval '719:59:59.999999'),
        (4, 'pending', interval '31 days'),
        (5, 'paid', interval '31 days'),
        (6, 'cancelled', interval '31 days'),
        (7, 'cancelled', interval '29 days'),
        (8, 'pending', interval '5 days')
      ) as seed(no, status, age)
      `,
      [now],
    );
    const hasRefunds = prior.includes(
      "20261229190000_points_charge_refund.sql",
    );
    if (hasRefunds) {
      await db.query(`
        insert into public.point_charge_refunds (
          id, order_id, refund_amount, paid_points, bonus_deducted, bonus_revoked,
          reason, requested_by, created_at, updated_at
        )
        select gen_random_uuid(), id, amount, amount, 0, 0,
          '격리 시험', deposit_confirmed_by, paid_at, paid_at
        from public.point_charge_orders where order_no = 'P-20260218-0005'
      `);
    }

    const caller = await connect();
    await caller.query("set statement_timeout = '2s'");
    const run = async (value) => {
      const { rows } = await caller.query(
        "select public.purge_point_charge_orders($1) as count",
        [value],
      );
      return rows[0].count;
    };
    for (const role of ["anon", "authenticated"]) {
      await caller.query(`set role ${role}`);
      await assert.rejects(run(now), { code: "42501" });
    }
    await caller.query("set role service_role");
    // 30일을 지난 시점이 세션의 서머타임 전환에 따라 달라지지 않아야 한다.
    await caller.query("set timezone = 'America/New_York'");
    for (const invalid of [null, "infinity", "-infinity", "2999-01-01Z"]) {
      await assert.rejects(run(invalid), {
        message: "POINT_INVALID_INPUT",
      });
    }

    const remaining = async () => {
      const { rows } = await db.query(`
        select right(order_no, 1)::integer as no, payment_status as status
        from public.point_charge_orders order by order_no
      `);
      return rows;
    };
    const kept = [
      { no: 2, status: "cancelled" },
      { no: 3, status: "cancelled" },
      { no: 4, status: "pending" },
      { no: 5, status: "paid" },
      { no: 7, status: "cancelled" },
      { no: 8, status: "pending" },
    ];
    await db.query("begin");
    try {
      await db.query(`
        select 1 from public.point_charge_orders
        where order_no = 'P-20260218-0006' for no key update
      `);
      assert.equal(await run(now), 1);
      assert.deepEqual(await remaining(), [
        ...kept.slice(0, 4),
        { no: 6, status: "cancelled" },
        ...kept.slice(4),
      ]);
    } finally {
      await db.query("rollback");
    }
    assert.equal(await run(now), 1);
    assert.equal(await run(now), 0);
    assert.deepEqual(await remaining(), kept);

    const expired = await caller.query(
      "select public.expire_point_charge_orders($1) as count",
      [now],
    );
    assert.deepEqual(expired.rows, [{ count: 2 }]);
    const justCancelled = await db.query(
      `select right(order_no, 1)::integer as no from public.point_charge_orders
       where payment_status = 'cancelled' and cancelled_at = $1
         and right(order_no, 1) in ('4', '8') order by order_no`,
      [now],
    );
    assert.deepEqual(justCancelled.rows, [{ no: 4 }, { no: 8 }]);
    assert.equal(await run(now), 1);
    const afterExpiry = [
      ...kept.filter(({ no }) => no !== 4 && no !== 8),
      { no: 8, status: "cancelled" },
    ];
    assert.deepEqual(await remaining(), afterExpiry);

    await db.query(rollback);
    await expectPreflight();
    assert.deepEqual(await remaining(), afterExpiry);
    if (hasRefunds) {
      const { rows } = await db.query(`
        select o.order_no, r.status
        from public.point_charge_refunds r
        join public.point_charge_orders o on o.id = r.order_id
      `);
      assert.deepEqual(rows, [
        { order_no: "P-20260218-0005", status: "pending" },
      ]);
    }
  },
);
