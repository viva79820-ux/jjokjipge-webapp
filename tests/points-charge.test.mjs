import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229180000_points_charge.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replaceAll("\r\n", "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_charge_preflight.sql");
const rollbackCheck = read(sqlTests, "points_charge_rollback_check.sql");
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
const invalidState = "POINT_CHARGE_INVALID_STATE";

test("충전 사전·롤백 검사에서 마이그레이션 원본을 참조한다", () => {
  assert.match(preflight, /POINT_CHARGE_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINT_CHARGE_ROLLBACK_HAS_ORDERS/);
});

test(
  "격리 PostgreSQL에서 무통장 충전과 동시 처리를 검증한다",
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
    await pointError(db.query(preflight), "POINT_CHARGE_PREREQUISITE_FAILED");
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
      alter default privileges in schema public, private
        grant execute on functions to anon, authenticated, service_role;
      alter default privileges in schema public, private
        grant all on tables to anon, authenticated, service_role;
    `);

    await t.test("사전 검사와 빈 주문의 되돌리기를 검증한다", async () => {
      await db.query("begin");
      try {
        await db.query(
          "delete from public.point_settings where key = 'bonus_percent_10000'",
        );
        await pointError(db.query(preflight), "POINT_SETTINGS_MISSING_ROWS");
      } finally {
        await db.query("rollback");
      }
      const preflightResult = async () =>
        (await db.query(preflight)).at(-1).rows[0];
      assert.deepEqual(await preflightResult(), {
        result: "POINT_CHARGE_PREFLIGHT_OK",
      });
      const results = await db.query(
        rollbackCheck.replace(include, () => migration),
      );
      assert.deepEqual(results.at(-1).rows, [
        { result: "POINT_CHARGE_ROLLBACK_OK" },
      ]);
      await db.query(migration);
      await pointError(
        db.query(preflight),
        "POINT_CHARGE_OBJECT_ALREADY_EXISTS",
      );
      await db.query(rollback);
      assert.deepEqual(await preflightResult(), {
        result: "POINT_CHARGE_PREFLIGHT_OK",
      });
      await db.query(migration);
    });

    const writer = await connect();
    const waiter = await connect();
    const browser = await connect();
    for (const client of [writer, waiter, browser]) {
      await client.query("set statement_timeout = '12s'");
    }
    await writer.query("set role service_role");
    await waiter.query("set role service_role");

    const member = async (admin = false) => {
      const id = randomUUID();
      await db.query("insert into auth.users(id,email) values ($1,$2)", [
        id,
        `${id}@example.invalid`,
      ]);
      if (admin) {
        await db.query(
          "update public.profiles set role = 'admin' where id = $1",
          [id],
        );
      }
      return id;
    };
    const admin = await member(true);
    const otherAdmin = await member(true);
    const args = (user, amount = 30000, bonus = 900) => [
      randomUUID(),
      user,
      amount,
      bonus,
      "검수 입금자",
    ];
    const create = (params, client = writer) =>
      first(
        client,
        "select * from public.create_point_charge_order($1,$2,$3,$4,$5)",
        params,
      );
    const confirm = (id, actor = admin, client = writer) =>
      first(
        client,
        "select * from public.confirm_point_charge_deposit($1,$2)",
        [id, actor],
      );
    const cancel = (id, actor = admin, client = writer) =>
      first(client, "select * from public.cancel_point_charge_order($1,$2)", [
        id,
        actor,
      ]);
    const expire = (now, client = writer) =>
      first(client, "select public.expire_point_charge_orders($1) as count", [
        now,
      ]);
    const expireAtCutoff = (id, client = writer, offset = "0 seconds") =>
      first(
        client,
        `select public.expire_point_charge_orders(deposit_due_at + interval '72 hours' + $2::interval) as count
         from public.point_charge_orders where id = $1`,
        [id, offset],
      );
    const row = (id) =>
      first(db, "select * from public.point_charge_orders where id = $1", [id]);
    const ledger = async (id) =>
      (
        await db.query(
          `
        select t.ref_type, t.paid_amount, t.free_amount, t.created_by,
          l.kind, l.amount, l.remaining, tl.amount as linked_amount,
          l.expires_at = ((o.paid_at at time zone 'Asia/Seoul')
            + case l.kind when 'paid' then interval '5 years' else interval '1 year' end)
            at time zone 'Asia/Seoul' as expiry_matches
        from public.point_transactions t
        join public.point_transaction_lots tl on tl.transaction_id = t.id
        join public.point_lots l on l.id = tl.lot_id
        join public.point_charge_orders o on o.id = t.ref_id
        where t.ref_id = $1 and t.type = 'grant' order by l.kind desc
      `,
          [id],
        )
      ).rows;
    const age = (id, interval) =>
      db.query(
        `update public.point_charge_orders o
         set created_at = fixture.at, updated_at = fixture.at, deposit_due_at = fixture.at + interval '24 hours'
         from (select clock_timestamp() - $2::interval as at) fixture where o.id = $1`,
        [id, interval],
      );
    const signIn = (client, id, local = false) =>
      client.query("select set_config('request.jwt.claim.sub', $1, $2)", [
        id,
        local,
      ]);
    const withdraw = async (client, id, local = false) => {
      await client.query(
        local ? "set local role authenticated" : "set role authenticated",
      );
      await signIn(client, id, local);
      await client.query("select public.delete_own_account()");
    };

    async function race(start, retry, retryClient = waiter) {
      await writer.query("begin");
      let pending;
      try {
        const winner = await start();
        pending = retry().then(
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
          await delay(15);
        } while (Date.now() < until);
        assert.fail("두 세션의 잠금 대기를 관측하지 못했습니다.");
      } finally {
        await writer.query("rollback");
        await pending;
      }
    }

    await t.test(
      "네 금액과 보너스, 서울 주문번호, 24시간 기한을 저장한다",
      async () => {
        const user = await member();
        const amounts = [
          [10000, 0],
          [30000, 3],
          [50000, 5],
          [100000, 10],
        ];
        const dailyCounts = new Map();
        for (const [amount, percent] of amounts) {
          const bonus = (amount * percent) / 100;
          const params = args(user, amount, bonus);
          const order = await create(params);
          const saved = await row(order.order_id);
          assert.deepEqual(order, {
            order_id: saved.id,
            order_no: saved.order_no,
            amount,
            bonus_points: bonus,
            deposit_due_at: saved.deposit_due_at,
            replayed: false,
          });
          const { day, due_matches } = await first(
            db,
            `select to_char(created_at at time zone 'Asia/Seoul', 'YYYYMMDD') as day,
             deposit_due_at = created_at + interval '24 hours' as due_matches
           from public.point_charge_orders where id = $1`,
            [saved.id],
          );
          const serial = (dailyCounts.get(day) ?? 0) + 1;
          dailyCounts.set(day, serial);
          assert.equal(
            order.order_no,
            `P-${day}-${String(serial).padStart(4, "0")}`,
          );
          assert.equal(due_matches, true);
          assert.equal(saved.bonus_percent, percent);
          assert.equal(saved.payment_method, "bank_transfer");
          assert.equal(saved.payment_status, "pending");
          assert.deepEqual(await ledger(saved.id), []);

          if (amount === 10000) {
            await pointError(
              db.query(rollback),
              "POINT_CHARGE_ROLLBACK_HAS_ORDERS",
            );
            await db.query("rollback");
            assert.deepEqual(await row(saved.id), saved);
          }
          if (amount === 30000) {
            await writer.query(
              "select public.update_point_settings(0,0,0,7,5,10,$1)",
              [admin],
            );
            await pointError(create(args(user)), "POINT_CHARGE_BONUS_CHANGED");
            assert.deepEqual(await create(params), {
              ...order,
              replayed: true,
            });
            assert.deepEqual(await create(params.with(3, 2100)), {
              ...order,
              replayed: true,
            });
          }
          const result = await confirm(saved.id);
          assert.deepEqual(result, {
            order_id: saved.id,
            paid_points: amount,
            bonus_points: bonus,
            replayed: false,
          });
          assert.deepEqual(await confirm(saved.id, otherAdmin), {
            ...result,
            replayed: true,
          });
          assert.deepEqual(await create(params), { ...order, replayed: true });
          const paid = await row(saved.id);
          assert.equal(paid.payment_status, "paid");
          assert.equal(paid.deposit_confirmed_by, admin);
          assert.deepEqual(paid.updated_at, paid.paid_at);
          assert.deepEqual(await ledger(saved.id), [
            ...[["paid", amount], ...(bonus ? [["free", bonus]] : [])].map(
              ([kind, points]) => ({
                kind,
                ref_type: "point_charge",
                paid_amount: kind === "paid" ? points : 0,
                free_amount: kind === "free" ? points : 0,
                amount: points,
                remaining: points,
                linked_amount: points,
                created_by: admin,
                expiry_matches: true,
              }),
            ),
          ]);
          if (amount === 30000) {
            await writer.query(
              "select public.update_point_settings(0,0,0,3,5,10,$1)",
              [admin],
            );
          }
        }
      },
    );

    await t.test("입력 오류, 없는 회원 및 재요청 충돌을 거절한다", async () => {
      const user = await member();
      const other = await member();
      const params = args(user);
      for (const invalid of [
        ...params.map((_, index) => params.with(index, null)),
        params.with(2, 20000),
        params.with(3, -1),
        ...[
          "",
          " ",
          "앞 ",
          "\t뒤",
          "\u00a0앞",
          "뒤\u3000",
          "가\n나",
          "가\u2028나",
          "\u200b\u3164",
          "\u17b4\u{1bca0}",
          "가".repeat(21),
        ].map((name) => params.with(4, name)),
      ]) {
        await pointError(create(invalid), "POINT_INVALID_INPUT");
      }
      await pointError(
        create(params.with(1, randomUUID())),
        "POINT_MEMBER_NOT_FOUND",
      );
      await pointError(
        create(params.with(3, 901)),
        "POINT_CHARGE_BONUS_CHANGED",
      );
      const fresh = await create(params.with(4, "가".repeat(20)));
      const count = await first(
        db,
        "select count(*)::int as count from public.point_charge_orders where request_key = $1",
        [params[0]],
      );
      assert.equal(count.count, 1);
      assert.deepEqual(await create(params), { ...fresh, replayed: true });
      await pointError(create(params.with(1, other)), "POINT_REQUEST_CONFLICT");
      await pointError(create(params.with(2, 50000)), "POINT_REQUEST_CONFLICT");
      const same = args(user);
      const retried = await race(
        () => create(same),
        () => create(same, waiter),
      );
      assert.deepEqual(retried.value, { ...retried.winner, replayed: true });
      const collision = args(user);
      const rejected = await race(
        () => create(collision),
        () => create(collision.with(1, other).with(3, 999), waiter),
      );
      assert.equal(rejected.error?.message, "POINT_REQUEST_CONFLICT");
    });

    await t.test(
      "회원·관리자 읽기 범위와 민감 칸 및 직접 쓰기 차단",
      async () => {
        const user = await member();
        const other = await member();
        const { order_id: mine } = await create(args(user));
        const { order_id: theirs } = await create(args(other));
        const denied = { code: "42501" };
        await browser.query("set role anon");
        await assert.rejects(
          browser.query("select id from public.point_charge_orders"),
          denied,
        );
        for (const op of [
          () => create(args(user), browser),
          () => confirm(mine, admin, browser),
          () => cancel(mine, admin, browser),
          () => expire(new Date(), browser),
        ]) {
          await assert.rejects(op(), denied);
        }
        await browser.query("set role authenticated");
        for (const [id, expected] of [
          [user, 1],
          [admin, 2],
        ]) {
          await signIn(browser, id);
          const subset = await browser.query(
            "select id, order_no from public.point_charge_orders where id in ($1,$2)",
            [mine, theirs],
          );
          assert.equal(subset.rows.length, expected);
          assert.ok(subset.rows.some(({ id: found }) => found === mine));
          if (id === user) assert.equal(subset.rows[0].id, mine);
          for (const column of ["request_key", "deposit_confirmed_by", "*"]) {
            await assert.rejects(
              browser.query(`select ${column} from public.point_charge_orders`),
              denied,
            );
          }
          for (const op of [
            () => create(args(user), browser),
            () => confirm(mine, admin, browser),
            () => cancel(mine, admin, browser),
            () => expire(new Date(), browser),
          ]) {
            await assert.rejects(op(), denied);
          }
        }
        for (const [client, id] of [
          [browser, user],
          [browser, admin],
          [writer, null],
        ]) {
          if (id) await signIn(client, id);
          for (const sql of [
            "insert into public.point_charge_orders default values",
            "update public.point_charge_orders set payment_status = 'cancelled' where false",
            "delete from public.point_charge_orders where false",
            "truncate public.point_charge_orders",
          ]) {
            await assert.rejects(client.query(sql), denied);
          }
        }
        for (const actor of [null, user, randomUUID()]) {
          for (const op of [confirm, cancel]) {
            await assert.rejects(op(mine, actor), {
              ...denied,
              message: "POINT_ADMIN_REQUIRED",
            });
          }
        }
        for (const op of [confirm, cancel]) {
          await pointError(op(randomUUID()), invalidState);
        }
      },
    );

    await t.test("CHECK가 상태별 필수 칸 누락과 모순을 막는다", async () => {
      const { order_id: id } = await create(args(await member()));
      for (const change of [
        "payment_method = 'card'",
        "bonus_points = 0",
        "paid_at = now()",
        "payment_status = 'paid', deposit_confirmed_by = user_id",
        "payment_status = 'paid', paid_at = created_at",
        "payment_status = 'cancelled'",
        "payment_status = 'cancelled', cancelled_at = created_at, paid_at = created_at",
      ]) {
        await assert.rejects(
          db.query(
            `update public.point_charge_orders set ${change} where id = $1`,
            [id],
          ),
          { code: "23514" },
        );
      }
    });

    await t.test(
      "두 관리자가 동시에 확인해도 원장에는 한 쌍만 생긴다",
      async () => {
        const { order_id: id } = await create(args(await member()));
        const result = await race(
          () => confirm(id),
          () => confirm(id, otherAdmin, waiter),
        );
        assert.equal(result.winner.replayed, false);
        assert.deepEqual(result.value, { ...result.winner, replayed: true });
        assert.equal((await row(id)).deposit_confirmed_by, admin);
        assert.equal((await ledger(id)).length, 2);
      },
    );

    await t.test("수동 취소와 확인은 먼저 잠근 처리만 반영한다", async () => {
      let { order_id: id } = await create(args(await member()));
      const cancelled = await race(
        () => cancel(id),
        () => confirm(id, admin, waiter),
      );
      assert.deepEqual(cancelled.winner, { order_id: id, replayed: false });
      assert.equal(cancelled.error?.message, invalidState);
      assert.deepEqual(await cancel(id), { order_id: id, replayed: true });
      const saved = await row(id);
      assert.deepEqual(saved.cancelled_at, saved.updated_at);
      assert.equal(saved.payment_status, "cancelled");
      assert.deepEqual(await ledger(id), []);

      ({ order_id: id } = await create(args(await member())));
      const confirmed = await race(
        () => confirm(id),
        () => cancel(id, admin, waiter),
      );
      assert.equal(confirmed.winner.replayed, false);
      assert.equal(confirmed.error?.message, invalidState);
      assert.equal((await row(id)).payment_status, "paid");
      assert.equal((await ledger(id)).length, 2);
    });

    await t.test(
      "24시간과 72시간 경계 및 자동 취소와 확인의 경합",
      async () => {
        await pointError(expire(null), "POINT_INVALID_INPUT");
        await pointError(expire("infinity"), "POINT_INVALID_INPUT");
        const { order_id: late } = await create(args(await member()));
        await age(late, "95 hours");
        assert.deepEqual(await expireAtCutoff(late, writer, "-1 microsecond"), {
          count: 0,
        });
        await writer.query("begin");
        try {
          assert.equal((await confirm(late)).replayed, false);
          assert.deepEqual(await expireAtCutoff(late, waiter), { count: 0 });
          await writer.query("commit");
        } finally {
          await writer.query("rollback");
        }
        assert.deepEqual(await expireAtCutoff(late), { count: 0 });
        assert.equal((await row(late)).payment_status, "paid");
        assert.equal((await ledger(late)).length, 2);

        const { order_id: expired } = await create(args(await member()));
        await age(expired, "97 hours");
        await pointError(confirm(expired), invalidState);
        assert.equal((await row(expired)).payment_status, "pending");
        const expiredFirst = await race(
          () => expireAtCutoff(expired),
          () => confirm(expired, admin, waiter),
        );
        assert.deepEqual(expiredFirst.winner, { count: 1 });
        assert.equal(expiredFirst.error?.message, invalidState);
        assert.deepEqual(await expireAtCutoff(expired), { count: 0 });
        assert.deepEqual(await ledger(expired), []);
        assert.deepEqual(
          await first(
            db,
            `select payment_status, cancelled_at = deposit_due_at + interval '72 hours' as exact_cutoff
          from public.point_charge_orders where id = $1`,
            [expired],
          ),
          { payment_status: "cancelled", exact_cutoff: true },
        );

        const { order_id: retried } = await create(args(await member()));
        await age(retried, "95 hours");
        await writer.query("begin");
        try {
          await confirm(retried);
          assert.deepEqual(await expireAtCutoff(retried, waiter), { count: 0 });
        } finally {
          await writer.query("rollback");
        }
        assert.deepEqual(await expireAtCutoff(retried), { count: 1 });
        assert.equal((await row(retried)).payment_status, "cancelled");
        assert.deepEqual(await ledger(retried), []);
      },
    );

    await t.test(
      "탈퇴가 먼저면 지급하지 않고 확인이 먼저면 주문과 원장을 보존한다",
      async () => {
        const user = await member();
        const { order_id: id } = await create(args(user));
        const before = await row(id);
        const removed = await race(
          () => withdraw(writer, user, true),
          () => confirm(id, admin, waiter),
        );
        assert.equal(removed.error?.message, invalidState);
        assert.deepEqual(await row(id), { ...before, user_id: null });
        assert.deepEqual(await ledger(id), []);
        assert.deepEqual(await cancel(id), { order_id: id, replayed: false });

        const paidUser = await member();
        const { order_id: paidId } = await create(args(paidUser));
        const paidFirst = await race(
          () => confirm(paidId),
          () => withdraw(browser, paidUser),
          browser,
        );
        assert.equal(paidFirst.error, undefined);
        assert.equal(paidFirst.winner.replayed, false);
        const paid = await row(paidId);
        assert.equal(paid.payment_status, "paid");
        assert.equal(paid.user_id, null);
        assert.equal((await ledger(paidId)).length, 2);
        await pointError(confirm(paidId), invalidState);
      },
    );

    await t.test(
      "보너스 지급 실패 시 주문·충전 원장·계정이 함께 되돌아간다",
      async () => {
        const user = await member();
        const { order_id: id } = await create(args(user));
        const before = await row(id);
        await db.query(`
        create function private.test_reject_charge_bonus() returns trigger language plpgsql as $$
        begin
          if not exists (
            select 1 from public.point_transactions t
            join public.point_charge_orders o on o.id = t.ref_id
            where t.ref_id = new.ref_id and t.paid_amount > 0 and o.payment_status = 'paid'
          ) then
            raise exception 'TEST_CHARGE_PAID_NOT_STAGED';
          end if;
          raise exception 'TEST_CHARGE_BONUS_FAILED';
        end;
        $$;
        create trigger test_reject_charge_bonus before insert on public.point_transactions
        for each row when (new.ref_type = 'point_charge' and new.free_amount > 0)
        execute function private.test_reject_charge_bonus();
      `);
        try {
          await pointError(confirm(id), "TEST_CHARGE_BONUS_FAILED");
          assert.deepEqual(await row(id), before);
          assert.deepEqual(await ledger(id), []);
          assert.equal(
            await first(
              db,
              "select id from public.point_accounts where user_id = $1",
              [user],
            ),
            undefined,
          );
        } finally {
          await db.query(`
          drop trigger test_reject_charge_bonus on public.point_transactions;
          drop function private.test_reject_charge_bonus();
        `);
        }
        assert.equal((await confirm(id)).replayed, false);
        assert.equal((await ledger(id)).length, 2);
      },
    );
  },
);
