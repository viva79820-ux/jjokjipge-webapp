// SAJU_TEST_POSTGRES_BIN, SAJU_TEST_PG_MODULE 지정 후 node --test로 실행한다.
// 1700 파일이 아직 없으면 SAJU_TEST_CHAT_BANK_TRANSFER_REF에 해당 Git ref를 지정한다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const filename = "20261209180000_saju_orders_bank_transfer.sql";
const livePaymentMigration =
  "20261209160000_saju_orders_live_payment_method.sql";
const chatMigration = "20261209170000_saju_chat_bank_transfer.sql";
const kcpMigration = "20261218120000_kcp_payment_method.sql";
const adminId = "00000000-0000-4000-8000-000000000001";
const secondAdminId = "00000000-0000-4000-8000-000000000002";
const memberId = "00000000-0000-4000-8000-000000000003";
const depositCreatedAt = "2027-02-03T00:00:00Z";
const depositDueAt = "2027-02-04T00:00:00Z";
const retentionAt = "2027-02-20T00:00:00Z";
const emptyPurgeCounts = {
  lookup_attempts_deleted: 0,
  unpaid_orders_deleted: 0,
  personal_purged: 0,
  old_orders_deleted: 0,
};

function readMigration(name) {
  return readFileSync(new URL(name, migrationDir), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

async function firstRow(db, sql, params) {
  const { rows } = await db.query(sql, params);
  return rows[0];
}

async function insertOrder(db, fields = {}) {
  const entries = Object.entries({
    payment_method: "portone_test",
    created_at: depositCreatedAt,
    ...fields,
  });
  return firstRow(
    db,
    `insert into public.saju_orders (
      request_key, product_id, product_name, amount, customer_name, customer_phone,
      gender, birth_input, chart, chart_version, consent_at, consent_version,
      ${entries.map(([column]) => column).join(", ")}
    ) values (
      gen_random_uuid(), (select id from public.saju_products where slug = 'newyear'),
      '테스트 상품', 39800, '테스트 주문자', '010-0000-0000',
      'female', '{}', '{}', 'test', now(), 'test',
      ${entries.map((_, index) => `$${index + 1}`).join(", ")}
    ) returning *`,
    entries.map(([, value]) => value),
  );
}

function insertBankOrder(db, fields = {}) {
  return insertOrder(db, {
    payment_method: "bank_transfer",
    depositor_name: "테스트 입금자",
    deposit_due_at: depositDueAt,
    ...fields,
  });
}

function readOrder(db, orderId) {
  return firstRow(db, "select * from public.saju_orders where id = $1", [
    orderId,
  ]);
}

function confirmDeposit(db, orderId, admin = adminId) {
  return firstRow(
    db,
    "select * from public.confirm_saju_order_deposit($1, $2)",
    [orderId, admin],
  );
}

async function expireDeposits(db, now) {
  const row = await firstRow(
    db,
    "select public.expire_saju_order_deposits($1) as count",
    [now],
  );
  return row.count;
}

async function purgeRetention(db, now) {
  const row = await firstRow(
    db,
    "select public.purge_saju_retention($1) as counts",
    [now],
  );
  return row.counts;
}

test("결과지 무통장입금 마이그레이션을 격리 PostgreSQL에서 검증한다", async (t) => {
  const { db, connect } = await startIsolatedPostgres(t);
  await db.query(supabaseBootstrap);

  const prior = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql") && name < filename)
    .sort();
  assert.ok(prior.includes(livePaymentMigration));
  const extraChatRef = process.env.SAJU_TEST_CHAT_BANK_TRANSFER_REF;
  for (const name of prior) {
    try {
      await db.query(readMigration(name));
    } catch (cause) {
      throw new Error(`${name} 적용 실패`, { cause });
    }
  }
  if (extraChatRef && !prior.includes(chatMigration)) {
    const chatSql = execFileSync(
      "git",
      ["show", `${extraChatRef}:supabase/migrations/${chatMigration}`],
      { cwd: new URL("../", import.meta.url), encoding: "utf8" },
    );
    await db.query(chatSql);
    prior.push(chatMigration);
  }
  t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);

  const writer = await connect();
  await writer.query("set role service_role");
  await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [
    adminId,
    secondAdminId,
    memberId,
  ]);
  await db.query(
    "update public.profiles set role = 'admin' where id in ($1, $2)",
    [adminId, secondAdminId],
  );

  const portoneOrders = [];
  const statuses = [
    "pending",
    "paid",
    "cancelled",
    "refunded",
    "paid",
    "pending",
    "paid",
    "cancelled",
    "paid",
  ];
  for (const [index, status] of statuses.entries()) {
    const settled = status === "paid" || status === "refunded";
    portoneOrders.push(
      await insertOrder(writer, {
        created_at: "2027-01-30T00:00:00Z",
        payment_status: status,
        payment_id: `portone-test-${index}`,
        paid_at: settled ? "2027-02-01T00:00:00Z" : null,
        expires_at: settled ? "2028-02-01T00:00:00Z" : null,
      }),
    );
  }
  const legacyPending = await insertOrder(writer, {
    payment_method: "bank_transfer",
    created_at: "2027-01-30T00:00:00Z",
  });
  const legacyPaid = await insertOrder(writer, {
    payment_method: "bank_transfer",
    created_at: "2026-02-19T00:00:00Z",
    payment_status: "paid",
    paid_at: "2026-02-20T00:00:00Z",
    expires_at: retentionAt,
  });
  const purgeDefinition = () =>
    firstRow(
      db,
      `
    select replace(pg_get_functiondef(oid), chr(13), '') as definition, proacl::text as acl
    from pg_proc where oid = 'public.purge_saju_retention(timestamptz)'::regprocedure
  `,
    );
  const oldPurge = await purgeDefinition();

  // Supabase의 역할별 기본 함수 권한이 있어도 새 함수는 비공개여야 한다.
  await db.query(
    "alter default privileges grant execute on functions to anon, authenticated, service_role",
  );
  const migration = readMigration(filename);
  await db.query(migration);

  await t.test(
    "기존 포트원 테스트 주문 9건의 값과 포트원 실결제 수단을 유지한다",
    async () => {
      for (const order of portoneOrders) {
        assert.deepEqual(await readOrder(db, order.id), {
          ...order,
          depositor_name: null,
          deposit_due_at: null,
          deposit_confirmed_by: null,
        });
      }
      assert.equal(
        (await insertOrder(writer, { payment_method: "portone_live" }))
          .payment_method,
        "portone_live",
      );
    },
  );

  await t.test(
    "무통장 주문을 저장하고 잘못된 기한·이름·결제 조합을 거절한다",
    async () => {
      const order = await insertBankOrder(writer);
      assert.equal(order.payment_status, "pending");
      assert.equal(
        order.deposit_due_at.toISOString(),
        new Date(depositDueAt).toISOString(),
      );
      await insertBankOrder(writer, { deposit_due_at: "2027-02-03T12:00:00Z" });

      const dueCheck = {
        code: "23514",
        constraint: "saju_orders_deposit_due_at_check",
      };
      for (const deadline of [
        null,
        depositCreatedAt,
        "2027-02-04T00:00:00.001Z",
        "infinity",
      ]) {
        await assert.rejects(
          insertBankOrder(writer, { deposit_due_at: deadline }),
          dueCheck,
        );
      }
      await assert.rejects(
        writer.query(
          "update public.saju_orders set deposit_due_at = null where id = $1",
          [order.id],
        ),
        dueCheck,
      );
      await assert.rejects(
        writer.query(
          "update public.saju_orders set payment_method = 'bank_transfer' where id = $1",
          [portoneOrders[0].id],
        ),
        dueCheck,
      );

      const nameCheck = {
        code: "23514",
        constraint: "saju_orders_depositor_name_check",
      };
      for (const name of [null, "", " \t"]) {
        await assert.rejects(
          insertBankOrder(writer, { depositor_name: name }),
          nameCheck,
        );
      }
      const paymentCheck = {
        code: "23514",
        constraint: "saju_orders_deposit_payment_check",
      };
      await assert.rejects(
        insertOrder(writer, { depositor_name: "테스트 입금자" }),
        paymentCheck,
      );
      await assert.rejects(
        insertBankOrder(writer, { payment_id: "portone-test-invalid" }),
        paymentCheck,
      );
      await assert.rejects(
        insertBankOrder(writer, { deposit_confirmed_by: adminId }),
        paymentCheck,
      );
      await assert.rejects(
        insertBankOrder(writer, { paid_at: depositCreatedAt }),
        paymentCheck,
      );
      await assert.rejects(
        insertBankOrder(writer, {
          payment_status: "paid",
          paid_at: depositCreatedAt,
          deposit_confirmed_by: adminId,
        }),
        paymentCheck,
      );
      await assert.rejects(
        insertBankOrder(writer, {
          payment_status: "paid",
          paid_at: depositCreatedAt,
        }),
        paymentCheck,
      );
    },
  );

  await t.test("새 함수 실행은 service_role에만 허용된다", async () => {
    const { rows } = await db.query(`
      select name, proconfig, has_function_privilege('anon', oid, 'execute') as anon,
        has_function_privilege('authenticated', oid, 'execute') as authenticated,
        has_function_privilege('service_role', oid, 'execute') as service,
        exists (select 1 from aclexplode(proacl) where grantee = 0) as public
      from (values
        ('private.require_saju_order_deposit_due_at()'),
        ('public.confirm_saju_order_deposit(uuid,uuid)'),
        ('public.expire_saju_order_deposits(timestamptz)')
      ) as procedures(name)
      join pg_proc on oid = name::regprocedure
    `);
    assert.equal(rows.length, 3);
    for (const { name, ...permissions } of rows) {
      assert.deepEqual(
        permissions,
        {
          proconfig: ['search_path=""'],
          anon: false,
          authenticated: false,
          service: true,
          public: false,
        },
        name,
      );
    }
  });

  await t.test(
    "열람 만료에 입금자명도 파기하고 기존 24시간·30일·5년 규칙과 반환값을 유지한다",
    async () => {
      assert.deepEqual(await purgeDefinition(), {
        ...oldPurge,
        definition: oldPurge.definition.replace(
          "    personal_purged_at = p_now",
          "    depositor_name = null,\n    personal_purged_at = p_now",
        ),
      });
      const expired = await insertBankOrder(writer, {
        created_at: "2026-02-19T00:00:00Z",
        deposit_due_at: "2026-02-20T00:00:00Z",
        payment_status: "paid",
        paid_at: "2026-02-20T00:00:00Z",
        expires_at: retentionAt,
        deposit_confirmed_by: adminId,
        report_status: "ready",
      });
      const tooOld = await insertOrder(writer, {
        payment_status: "refunded",
        created_at: "2022-02-18T00:00:00Z",
        paid_at: "2022-02-19T00:00:00Z",
        expires_at: "2023-02-19T00:00:00Z",
        personal_purged_at: "2023-02-19T00:00:00Z",
      });
      const cancelled = await insertBankOrder(writer, {
        payment_status: "cancelled",
        created_at: "2027-01-20T00:00:00Z",
        deposit_due_at: "2027-01-21T00:00:00Z",
      });
      const onUnpaidBoundary = await insertOrder(writer, {
        created_at: "2027-01-21T00:00:00Z",
      });
      const unpaid = await insertOrder(writer, {
        created_at: "2027-01-20T00:00:00Z",
      });
      await writer.query(
        `insert into public.saju_reports
      (order_id, content, provider, model, input_tokens, output_tokens, prompt_version)
      values ($1, '{}', 'mock', 'test', 0, 0, 'test')`,
        [expired.id],
      );
      await writer.query(`insert into public.saju_lookup_attempts (client_key_hash, created_at)
      values (repeat('a', 64), '2027-02-18'), (repeat('b', 64), '2027-02-19')`);

      assert.deepEqual(
        await purgeRetention(writer, "2027-02-19T23:59:59.999Z"),
        {
          ...emptyPurgeCounts,
          lookup_attempts_deleted: 1,
          unpaid_orders_deleted: 2,
          old_orders_deleted: 1,
        },
      );
      assert.equal(
        (await readOrder(db, expired.id)).depositor_name,
        expired.depositor_name,
      );
      assert.deepEqual(await purgeRetention(writer, retentionAt), {
        ...emptyPurgeCounts,
        personal_purged: 2,
      });
      assert.deepEqual(await readOrder(db, expired.id), {
        ...expired,
        gender: null,
        birth_input: null,
        chart: null,
        chart_version: null,
        depositor_name: null,
        personal_purged_at: new Date(retentionAt),
        updated_at: (await readOrder(db, expired.id)).updated_at,
      });
      assert.equal(
        (await readOrder(db, legacyPaid.id)).personal_purged_at.toISOString(),
        new Date(retentionAt).toISOString(),
      );
      for (const order of [tooOld, cancelled, unpaid])
        assert.equal(await readOrder(db, order.id), undefined);
      assert.equal(
        (await readOrder(db, onUnpaidBoundary.id)).payment_status,
        "pending",
      );
      assert.equal(
        await firstRow(
          db,
          "select 1 from public.saju_reports where order_id = $1",
          [expired.id],
        ),
        undefined,
      );
      assert.deepEqual(
        await purgeRetention(writer, retentionAt),
        emptyPurgeCounts,
      );
    },
  );

  await t.test(
    "기한이 지난 주문도 입금 확인하며 재호출은 결제 날짜와 관리자 기록을 유지한다",
    async () => {
      const order = await insertBankOrder(writer, {
        created_at: "2025-01-01T00:00:00Z",
        deposit_due_at: "2025-01-02T00:00:00Z",
      });
      const first = {
        order_id: order.id,
        payment_status: "paid",
        newly_paid: true,
      };
      const notAdmin = { code: "42501", message: "SAJU_ORDER_INVALID_ADMIN" };
      await assert.rejects(
        confirmDeposit(writer, order.id, memberId),
        notAdmin,
      );
      await assert.rejects(confirmDeposit(writer, order.id, null), notAdmin);
      for (const method of ["portone_test", "portone_live"]) {
        const portone = await insertOrder(writer, { payment_method: method });
        await assert.rejects(confirmDeposit(writer, portone.id), {
          message: "SAJU_ORDER_INVALID_PAYMENT",
        });
      }
      const cancelled = await insertBankOrder(writer, {
        payment_status: "cancelled",
      });
      await assert.rejects(confirmDeposit(writer, cancelled.id), {
        message: "SAJU_ORDER_NOT_PENDING",
      });
      assert.deepEqual(await confirmDeposit(writer, order.id), first);
      const paid = await readOrder(db, order.id);
      assert.equal(paid.deposit_confirmed_by, adminId);
      const timing = await firstRow(
        db,
        `select
      paid_at > deposit_due_at and paid_at <= clock_timestamp() as confirmed_late,
      expires_at = ((paid_at at time zone 'Asia/Seoul') + interval '1 year') at time zone 'Asia/Seoul' as one_year
      from public.saju_orders where id = $1`,
        [order.id],
      );
      assert.deepEqual(timing, { confirmed_late: true, one_year: true });
      assert.deepEqual(await confirmDeposit(writer, order.id, secondAdminId), {
        ...first,
        newly_paid: false,
      });
      assert.deepEqual(await readOrder(db, order.id), paid);
      await writer.query(
        "update public.saju_orders set payment_status = 'refunded' where id = $1",
        [order.id],
      );
      await assert.rejects(confirmDeposit(writer, order.id), {
        message: "SAJU_ORDER_NOT_PENDING",
      });
    },
  );

  await t.test(
    "두 세션이 같은 주문을 확인할 때 한 세션만 newly_paid를 받는다",
    async () => {
      const order = await insertBankOrder(writer);
      const second = await connect();
      await second.query("set role service_role; set statement_timeout = '8s'");
      const { pid } = await firstRow(second, "select pg_backend_pid() as pid");
      await writer.query("begin");
      try {
        const first = await confirmDeposit(writer, order.id);
        const waiting = confirmDeposit(second, order.id, secondAdminId).then(
          (result) => ({ result }),
          (error) => ({ error }),
        );
        let blocking = false;
        for (let tries = 0; tries < 80 && !blocking; tries++) {
          ({ blocking } = await firstRow(
            db,
            "select cardinality(pg_blocking_pids($1)) = 1 as blocking",
            [pid],
          ));
          if (!blocking) await setTimeout(25);
        }
        assert.ok(
          blocking,
          "두 번째 세션이 첫 번째 세션의 주문 잠금을 기다려야 합니다.",
        );
        await writer.query("commit");
        const { result, error } = await waiting;
        assert.ifError(error);
        assert.deepEqual([first.newly_paid, result.newly_paid], [true, false]);
        assert.equal(
          (await readOrder(db, order.id)).deposit_confirmed_by,
          adminId,
        );
      } finally {
        await writer.query("rollback");
      }
    },
  );

  await t.test(
    "기한에서 72시간이 지난 무통장 대기 주문만 취소한다",
    async () => {
      const expiryFields = {
        created_at: "2027-01-31T00:00:00Z",
        deposit_due_at: "2027-02-01T00:00:00Z",
      };
      const eligible = await insertBankOrder(writer, expiryFields);
      const newer = await insertBankOrder(writer, {
        ...expiryFields,
        deposit_due_at: "2027-02-01T00:00:00.001Z",
        created_at: "2027-01-31T00:00:00.001Z",
      });
      const paid = await insertBankOrder(writer, expiryFields);
      await confirmDeposit(writer, paid.id);
      assert.equal(await expireDeposits(writer, "2027-02-03T23:59:59.999Z"), 0);
      assert.equal(await expireDeposits(writer, "2027-02-04T00:00:00Z"), 1);
      assert.equal(await expireDeposits(writer, "2027-02-04T00:00:00Z"), 0);
      assert.equal(
        (await readOrder(db, eligible.id)).payment_status,
        "cancelled",
      );
      assert.equal((await readOrder(db, newer.id)).payment_status, "pending");
      assert.equal((await readOrder(db, paid.id)).payment_status, "paid");
      for (const order of [legacyPending, portoneOrders[0]]) {
        const current = await readOrder(db, order.id);
        assert.equal(current.payment_status, "pending");
        assert.equal(current.deposit_due_at, null);
      }
    },
  );

  await t.test(
    "되돌리기 SQL이 기존 파기 함수와 주문 구조를 복원한다",
    async () => {
      const rollback = migration.match(
        /^-- begin rollback sql\n([\s\S]+?)^-- end rollback sql$/m,
      );
      assert.ok(rollback);
      await db.query(rollback[1].replace(/^-- ?/gm, ""));
      assert.deepEqual(await purgeDefinition(), oldPurge);
      const objects = await firstRow(
        db,
        `select
      to_regprocedure('public.confirm_saju_order_deposit(uuid,uuid)') as confirm,
      to_regprocedure('public.expire_saju_order_deposits(timestamptz)') as expire,
      to_regprocedure('private.require_saju_order_deposit_due_at()') as guard,
      to_regclass('public.saju_orders_pending_deposit_due_at_idx') as index`,
      );
      assert.deepEqual(objects, {
        confirm: null,
        expire: null,
        guard: null,
        index: null,
      });
      assert.deepEqual(
        await readOrder(db, portoneOrders[0].id),
        portoneOrders[0],
      );
      assert.equal(
        (await insertOrder(writer, { payment_method: "bank_transfer" }))
          .payment_method,
        "bank_transfer",
      );
      assert.deepEqual(
        await purgeRetention(writer, retentionAt),
        emptyPurgeCounts,
      );
    },
  );

  await t.test(
    "KCP 적용 뒤에도 무통장 입금 확인과 카드 주문은 분리된다",
    async () => {
      await db.query(migration);
      await db.query(readMigration(kcpMigration));
      const bank = await insertBankOrder(writer);
      assert.equal(bank.kcp_tno, null);
      assert.equal((await confirmDeposit(writer, bank.id)).newly_paid, true);
      await assert.rejects(insertBankOrder(writer, { kcp_tno: "invalid" }), {
        code: "23514",
        constraint: "saju_orders_kcp_tno_check",
      });

      for (const paymentMethod of ["kcp_test", "kcp_live"]) {
        const id = randomUUID();
        const kcp = await insertOrder(writer, {
          id,
          payment_method: paymentMethod,
          payment_id: `r${id.replaceAll("-", "")}`,
        });
        assert.equal(kcp.payment_id.length, 33);
        assert.equal(kcp.kcp_tno, null);
        assert.equal(kcp.kcp_approval_started_at, null);
        await assert.rejects(confirmDeposit(writer, kcp.id), {
          message: "SAJU_ORDER_INVALID_PAYMENT",
        });
        await assert.rejects(
          writer.query(
            "update public.saju_orders set depositor_name = '검수' where id = $1",
            [id],
          ),
          { code: "23514", constraint: "saju_orders_deposit_payment_check" },
        );
      }
    },
  );
});
