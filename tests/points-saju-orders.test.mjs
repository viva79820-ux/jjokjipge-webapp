import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229150000_points_saju_orders.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replace(/\r\n/g, "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_saju_orders_preflight.sql");
const rollbackCheck = read(sqlTests, "points_saju_orders_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  ?.split("-- END ROLLBACK SQL")[0]
  .replace(/^-- ?/gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;
const first = async (client, sql, args) =>
  (await client.query(sql, args)).rows[0];
const pointError = (promise, message) =>
  assert.rejects(promise, { code: "P0001", message });

test("결과지 포인트 사전·롤백 검사에서 마이그레이션 원본을 참조한다", () => {
  assert.match(preflight, /POINTS_SAJU_ORDERS_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(
    rollbackCheck,
    /rollback to savepoint before_points_saju_orders;/,
  );
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINTS_SAJU_ORDERS_ROLLBACK_HAS_HISTORY/);
});

test(
  "격리 PostgreSQL에서 결과지 주문·차감·복원과 기존 결제를 검증한다",
  {
    skip: canRunPostgres
      ? false
      : "SAJU_TEST_POSTGRES_BIN과 SAJU_TEST_PG_MODULE이 필요합니다.",
  },
  async (t) => {
    const { db, connect } = await startIsolatedPostgres(t);
    await db.query(supabaseBootstrap);
    await db.query("alter table auth.users add column email text");
    const preflightCode = async () => (await first(db, preflight)).result.code;
    assert.equal(
      await preflightCode(),
      "POINTS_SAJU_ORDERS_PREREQUISITE_FAILED",
    );
    const prior = readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < filename)
      .sort();
    for (const name of prior) {
      try {
        await db.query(read(migrations, name));
      } catch (cause) {
        throw new Error(`${name} 적용 실패`, { cause });
      }
    }
    t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);
    await db.query(`
      alter default privileges in schema public
        grant execute on functions to anon, authenticated, service_role;
    `);
    const orderSchema = async () =>
      (
        await db.query(`
          select conname, pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid = 'public.saju_orders'::regclass
          union all
          select polname, pg_get_expr(polwithcheck, polrelid) from pg_policy
          where polrelid = 'public.saju_orders'::regclass
          order by conname
        `)
      ).rows;
    const before = await orderSchema();
    assert.equal(await preflightCode(), "POINTS_SAJU_ORDERS_PREFLIGHT_OK");
    const rolledBack = await db.query(
      rollbackCheck.replace(include, () => migration),
    );
    assert.equal(
      rolledBack.at(-1).rows[0].result,
      "POINTS_SAJU_ORDERS_ROLLBACK_OK",
    );
    await db.query(migration);
    assert.equal(
      await preflightCode(),
      "POINTS_SAJU_ORDERS_OBJECT_ALREADY_EXISTS",
    );
    await db.query(rollback);
    assert.deepEqual(await orderSchema(), before);
    await db.query(migration);

    const writer = await connect();
    const waiter = await connect();
    const browser = await connect();
    for (const client of [writer, waiter, browser]) {
      await client.query("set statement_timeout = '12s'");
    }
    await writer.query("set role service_role");
    await waiter.query("set role service_role");
    const member = async () => {
      const id = randomUUID();
      await db.query("insert into auth.users(id,email) values ($1,$2)", [
        id,
        `${id}@example.invalid`,
      ]);
      return id;
    };
    const adminId = await member();
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      adminId,
    ]);
    const {
      id: product,
      price,
      name,
    } = await first(
      db,
      `update public.saju_products set is_visible = true
       where slug = 'love-marriage' returning id, price, name`,
    );
    const { id: otherProduct } = await first(
      db,
      `select id from public.saju_products where id <> $1 order by id limit 1`,
      [product],
    );
    const grant = (user, amount, kind = "free") =>
      first(
        writer,
        "select public.grant_points($1,$2,$3,now()+interval '10 days','검수',$4,$5,$6,$7)",
        [
          user,
          kind,
          amount,
          randomUUID(),
          adminId,
          kind === "paid" ? "point_charge" : null,
          kind === "paid" ? randomUUID() : null,
        ],
      );
    const fundedMember = async (amount = price) => {
      const user = await member();
      await grant(user, amount);
      return user;
    };
    const args = (user) => [
      randomUUID(),
      user,
      product,
      price,
      2028,
      "가상 주문자",
      "010-0000-0000",
      "female",
      { calendar: "solar" },
      { version: "qa" },
      "qa",
      "qa-consent",
    ];
    const buy = (params, client = writer) =>
      first(
        client,
        "select * from public.create_point_saju_order($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        params,
      );
    const refund = (id, admin = adminId, client = writer) =>
      first(client, "select * from public.refund_point_saju_order($1,$2)", [
        id,
        admin,
      ]);
    const byRequest = (key) =>
      first(db, "select * from public.saju_orders where request_key = $1", [
        key,
      ]);
    const balance = (user) =>
      first(
        writer,
        "select paid_balance, free_balance from public.get_point_summary($1)",
        [user],
      );
    const ledger = async (id) =>
      (
        await db.query(
          "select * from public.point_transactions where ref_type = 'saju_order' and ref_id = $1 order by type desc",
          [id],
        )
      ).rows;
    const race = async (start, retry, retryClient = waiter) => {
      await writer.query("begin");
      try {
        const winner = await start();
        const pending = retry().then(
          (value) => ({ value }),
          (error) => ({ error }),
        );
        const until = Date.now() + 5_000;
        do {
          const { waiting } = await first(
            db,
            "select $2::integer = any(pg_blocking_pids($1)) as waiting",
            [retryClient.processID, writer.processID],
          );
          if (waiting) {
            await writer.query("commit");
            return { winner, ...(await pending) };
          }
          await delay(20);
        } while (Date.now() < until);
        assert.fail("두 세션의 잠금 대기를 관측하지 못했습니다.");
      } finally {
        await writer.query("rollback");
      }
    };

    await t.test("서비스 역할만 결제·환불 RPC를 실행한다", async () => {
      for (const role of ["anon", "authenticated"]) {
        await browser.query(`set role ${role}`);
        await assert.rejects(buy(args(adminId), browser), { code: "42501" });
        await assert.rejects(refund(randomUUID(), adminId, browser), {
          code: "42501",
        });
      }
    });

    await t.test("전액 차감, 재요청, 환불과 원장 연결이 맞는다", async () => {
      const user = await fundedMember(price - 100);
      await grant(user, 200, "paid");
      const params = args(user);
      const result = await buy(params);
      const row = await byRequest(params[0]);
      assert.deepEqual(result, {
        order_id: row.id,
        order_no: row.order_no,
        paid_at: row.paid_at,
        expires_at: row.expires_at,
        replayed: false,
      });
      assert.match(row.order_no, /^A-\d{8}-\d{4,}$/);
      assert.equal(row.product_name, name);
      assert.equal(row.amount, price);
      assert.equal(row.target_year, 2028);
      assert.equal(row.payment_method, "points");
      assert.equal(row.payment_status, "paid");
      assert.equal(row.report_status, "none");
      assert.equal(row.payment_id, null);
      assert.equal(row.depositor_name, null);
      assert.deepEqual(
        await first(
          db,
          `select paid_at = consent_at as consent_matches,
             expires_at = ((paid_at at time zone 'Asia/Seoul') + interval '1 year')
               at time zone 'Asia/Seoul' as expiry_matches
           from public.saju_orders where id = $1`,
          [row.id],
        ),
        { consent_matches: true, expiry_matches: true },
      );
      const [spend] = await ledger(row.id);
      assert.equal(spend.request_key, `saju_order:${row.id}`);
      assert.equal(spend.free_amount, price - 100);
      assert.equal(spend.paid_amount, 100);
      assert.deepEqual(await balance(user), {
        paid_balance: 100,
        free_balance: 0,
      });

      await db.query(
        "update public.saju_products set is_visible = false where id = $1",
        [product],
      );
      assert.deepEqual(await buy(params), { ...result, replayed: true });
      await db.query(
        "update public.saju_products set is_visible = true where id = $1",
        [product],
      );
      const other = await fundedMember();
      await pointError(buy(params.with(1, other)), "POINT_REQUEST_CONFLICT");
      await pointError(
        buy(params.with(3, price + 1)),
        "POINT_REQUEST_CONFLICT",
      );
      await pointError(
        buy(params.with(2, otherProduct)),
        "POINT_REQUEST_CONFLICT",
      );
      assert.deepEqual(await buy(params.with(9, { version: "different" })), {
        ...result,
        replayed: true,
      });
      await assert.rejects(refund(row.id, user), {
        code: "42501",
        message: "POINT_ADMIN_REQUIRED",
      });
      await browser.query(
        "select set_config('request.jwt.claim.sub', $1, false)",
        [adminId],
      );
      await assert.rejects(
        browser.query(
          "update public.saju_orders set payment_status = 'refunded' where id = $1",
          [row.id],
        ),
        { code: "42501" },
      );
      assert.deepEqual(
        await first(
          browser,
          "update public.saju_orders set report_status = 'ready' where id = $1 returning report_status",
          [row.id],
        ),
        { report_status: "ready" },
      );
      await db.query(`
        create function private.test_reject_saju_refund() returns trigger language plpgsql as $$
        begin
          raise exception 'TEST_SAJU_REFUND_UPDATE_FAILED';
        end;
        $$;
        create trigger test_reject_saju_refund before update on public.saju_orders
         for each row when (new.payment_status = 'refunded')
         execute function private.test_reject_saju_refund();
      `);
      try {
        await pointError(refund(row.id), "TEST_SAJU_REFUND_UPDATE_FAILED");
        assert.equal((await byRequest(params[0])).payment_status, "paid");
        assert.equal((await ledger(row.id)).length, 1);
        assert.deepEqual(await balance(user), {
          paid_balance: 100,
          free_balance: 0,
        });
      } finally {
        await db.query(`
          drop trigger test_reject_saju_refund on public.saju_orders;
          drop function private.test_reject_saju_refund();
        `);
      }

      const { winner, value } = await race(
        () => refund(row.id),
        () => refund(row.id, adminId, waiter),
      );
      assert.deepEqual(winner, {
        order_id: row.id,
        restored_amount: price,
        replayed: false,
      });
      assert.deepEqual(value, { ...winner, replayed: true });
      assert.deepEqual(await refund(row.id), { ...winner, replayed: true });
      assert.deepEqual(await buy(params), { ...result, replayed: true });
      assert.deepEqual(
        await first(
          browser,
          "update public.saju_orders set report_status = 'failed' where id = $1 returning payment_status, report_status",
          [row.id],
        ),
        { payment_status: "refunded", report_status: "failed" },
      );
      const [foundSpend, restore] = await ledger(row.id);
      assert.equal(foundSpend.id, spend.id);
      assert.equal(restore.request_key, `saju_order_refund:${row.id}`);
      assert.equal(restore.reason, "AI 사주 결과지 환불");
      assert.equal(restore.source_transaction_id, spend.id);
      assert.equal(restore.created_by, adminId);
      assert.equal(restore.free_amount, price - 100);
      assert.equal(restore.paid_amount, 100);
      assert.equal((await ledger(row.id)).length, 2);
      assert.deepEqual(await balance(user), {
        paid_balance: 200,
        free_balance: price - 100,
      });
      await pointError(
        db.query(rollback),
        "POINTS_SAJU_ORDERS_ROLLBACK_HAS_HISTORY",
      );
      await db.query("rollback");
    });

    await t.test(
      "잔액·가격·상품·주문 저장 실패가 차감이나 주문을 남기지 않는다",
      async () => {
        const poor = args(await fundedMember(price - 1));
        const funded = args(await fundedMember());
        const noAccount = args(await member());
        await pointError(buy(poor), "POINT_BALANCE_INSUFFICIENT");
        await pointError(buy(noAccount), "POINT_BALANCE_INSUFFICIENT");
        await db.query(
          "update public.saju_products set price = $2 where id = $1",
          [product, price + 1],
        );
        await pointError(buy(funded), "POINT_PRICE_CHANGED");
        await db.query(
          "update public.saju_products set price = $2, is_visible = false where id = $1",
          [product, price],
        );
        await pointError(buy(funded), "POINT_PRODUCT_UNAVAILABLE");
        await db.query(
          "update public.saju_products set is_visible = true where id = $1",
          [product],
        );
        await pointError(
          buy(funded.with(2, randomUUID())),
          "POINT_PRODUCT_UNAVAILABLE",
        );
        await assert.rejects(buy(funded.with(6, "invalid")), {
          code: "23514",
          constraint: "saju_orders_customer_phone_check",
        });
        for (const [key] of [poor, funded, noAccount]) {
          assert.equal(await byRequest(key), undefined);
        }
        for (const params of [poor, funded, noAccount]) {
          assert.equal(
            await first(
              db,
              `select t.id from public.point_transactions t join public.point_accounts a on a.id = t.account_id
               where a.user_id = $1 and t.type = 'spend'`,
              [params[1]],
            ),
            undefined,
          );
        }
        assert.deepEqual(await balance(funded[1]), {
          paid_balance: 0,
          free_balance: price,
        });
      },
    );

    await t.test(
      "같은 요청이나 마지막 잔액을 동시에 써도 한 번만 차감한다",
      async () => {
        const params = args(await fundedMember());
        const same = await race(
          () => buy(params),
          () => buy(params, waiter),
        );
        assert.deepEqual(same.value, { ...same.winner, replayed: true });
        assert.equal((await ledger(same.winner.order_id)).length, 1);
        const other = args(await fundedMember());
        const next = args(other[1]);
        const conflict = await race(
          () => buy(other),
          () => buy(next, waiter),
        );
        assert.equal(conflict.error?.message, "POINT_BALANCE_INSUFFICIENT");
        assert.equal(await byRequest(next[0]), undefined);

        const owner = args(await fundedMember());
        const stranger = owner.with(1, await fundedMember());
        const sameKey = await race(
          () => buy(owner),
          () => buy(stranger, waiter),
        );
        assert.equal(sameKey.error?.message, "POINT_REQUEST_CONFLICT");
        assert.equal((await ledger(sameKey.winner.order_id)).length, 1);
        assert.deepEqual(await balance(stranger[1]), {
          paid_balance: 0,
          free_balance: price,
        });
      },
    );

    await t.test(
      "포인트 결제 CHECK가 대기, 결제 ID와 시각 누락을 거부한다",
      async () => {
        const params = args(await fundedMember());
        const { order_id: id } = await buy(params);
        for (const change of [
          "payment_status = 'pending'",
          "payment_id = 'card-id'",
          "payment_status = 'refunded', paid_at = null, expires_at = null",
          "expires_at = null",
        ]) {
          await assert.rejects(
            writer.query(
              `update public.saju_orders set ${change} where id = $1`,
              [id],
            ),
            { code: "23514", constraint: "saju_orders_points_check" },
          );
        }
      },
    );

    await t.test(
      "탈퇴와 개인정보 파기 중에도 환불하고 5년 삭제 뒤 원장을 보존한다",
      async () => {
        const params = args(await fundedMember());
        const { order_id: id } = await buy(params);
        const withdrawal = await race(
          async () => {
            await writer.query("set local role authenticated");
            await writer.query(
              "select set_config('request.jwt.claim.sub', $1, true)",
              [params[1]],
            );
            await writer.query("select public.delete_own_account()");
          },
          () => refund(id, adminId, waiter),
        );
        assert.deepEqual(withdrawal.value, {
          order_id: id,
          restored_amount: price,
          replayed: false,
        });
        assert.equal((await byRequest(params[0])).user_id, null);
        const [spend, restore] = await ledger(id);
        assert.deepEqual(restore.account_id, spend.account_id);

        const active = args(await fundedMember());
        const { order_id: expired } = await buy(active);
        const purge = await race(
          () =>
            writer.query(
              "select public.purge_saju_retention(now() + interval '2 years')",
            ),
          () => refund(expired, adminId, waiter),
        );
        assert.deepEqual(purge.value, {
          order_id: expired,
          restored_amount: price,
          replayed: false,
        });
        const purged = await byRequest(active[0]);
        assert.ok(purged.personal_purged_at);
        for (const column of [
          "gender",
          "birth_input",
          "chart",
          "chart_version",
        ]) {
          assert.equal(purged[column], null);
        }

        await writer.query(
          "select public.purge_saju_retention(now() + interval '6 years')",
        );
        assert.equal(await byRequest(params[0]), undefined);
        assert.equal(await byRequest(active[0]), undefined);
        assert.equal((await ledger(id)).length, 2);
        assert.equal((await ledger(expired)).length, 2);
        assert.deepEqual(await balance(active[1]), {
          paid_balance: 0,
          free_balance: price,
        });
      },
    );

    await t.test(
      "환불과 관리자·생성 작업의 결과지 상태 갱신이 교착하지 않는다",
      async () => {
        const adminOrder = await buy(args(await fundedMember()));
        const { value: updated } = await race(
          () => refund(adminOrder.order_id),
          () =>
            first(
              browser,
              "update public.saju_orders set report_status = 'failed' where id = $1 returning payment_status, report_status",
              [adminOrder.order_id],
            ),
          browser,
        );
        assert.deepEqual(updated, {
          payment_status: "refunded",
          report_status: "failed",
        });

        const reportOrder = await buy(args(await fundedMember()));
        const { value: refunded } = await race(
          () =>
            writer.query(
              `update public.saju_orders set report_status = 'generating'
             where id = $1 and report_status = 'none'`,
              [reportOrder.order_id],
            ),
          () => refund(reportOrder.order_id, adminId, waiter),
        );
        assert.equal(refunded?.restored_amount, price);
        assert.deepEqual(
          await first(
            db,
            "select payment_status, report_status from public.saju_orders where id = $1",
            [reportOrder.order_id],
          ),
          { payment_status: "refunded", report_status: "generating" },
        );
      },
    );

    await t.test(
      "기존 무통장·포트원·KCP 주문의 승인과 관리자 상태 변경을 유지한다",
      async () => {
        for (const method of [
          "bank_transfer",
          "portone_test",
          "portone_live",
          "kcp_test",
          "kcp_live",
        ]) {
          const user = await fundedMember();
          const params = args(user);
          const row = await first(
            writer,
            `insert into public.saju_orders (
             request_key, user_id, product_id, product_name, amount, target_year, customer_name, customer_phone,
             gender, birth_input, chart, chart_version, consent_version, consent_at,
             payment_method, payment_id, depositor_name, deposit_due_at
           ) values ($1,$2,$3,'검수 상품',$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),$13::text,
             case when $13::text <> 'bank_transfer' then $1::uuid::text end,
             case when $13::text = 'bank_transfer' then '입금자' end,
             case when $13::text = 'bank_transfer' then now() + interval '24 hours' end)
           returning id`,
            [...params, method],
          );
          await pointError(buy(params), "POINT_REQUEST_CONFLICT");
          if (method === "bank_transfer") {
            assert.equal(
              (
                await first(
                  writer,
                  "select * from public.confirm_saju_order_deposit($1,$2)",
                  [row.id, adminId],
                )
              ).newly_paid,
              true,
            );
          } else {
            if (method.startsWith("kcp_")) {
              await assert.rejects(
                writer.query(
                  "update public.saju_orders set payment_id = null where id = $1",
                  [row.id],
                ),
                {
                  code: "23514",
                  constraint: "saju_orders_payment_method_check",
                },
              );
              await assert.rejects(
                writer.query(
                  "update public.saju_orders set payment_status = 'paid', paid_at = now() where id = $1",
                  [row.id],
                ),
                { code: "23514", constraint: "saju_orders_kcp_tno_check" },
              );
            }
            await writer.query(
              `update public.saju_orders set payment_status = 'paid', paid_at = now(),
                 kcp_tno = case when payment_method in ('kcp_test', 'kcp_live') then id::text end
               where id = $1`,
              [row.id],
            );
          }
          await pointError(refund(row.id), "POINT_SAJU_ORDER_INVALID_STATE");
          assert.deepEqual(
            await first(
              browser,
              "update public.saju_orders set payment_status = 'refunded', report_status = 'failed' where id = $1 returning payment_status, report_status",
              [row.id],
            ),
            { payment_status: "refunded", report_status: "failed" },
          );
        }
      },
    );
  },
);
