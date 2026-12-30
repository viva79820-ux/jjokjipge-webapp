import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229160000_points_saju_chat.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, filename) =>
  readFileSync(new URL(filename, dir), "utf8").replace(/\r\n/g, "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_saju_chat_preflight.sql");
const rollbackCheck = read(sqlTests, "points_saju_chat_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  ?.split("-- END ROLLBACK SQL")[0]
  .replace(/^-- ?/gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;

const row = async (client, sql, args) =>
  (await client.query(sql, args)).rows[0];
const buySql = "select * from public.create_point_saju_chat_pass($1,$2)";
const refundSql = "select * from public.apply_saju_chat_point_refund($1,$2)";
const beginUseSql = "select * from public.begin_saju_chat_pass_use($1,$2,$3)";

test("포인트 상담권의 사전 검사와 롤백 검사가 같은 마이그레이션을 참조한다", () => {
  assert.match(preflight, /POINTS_SAJU_CHAT_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollbackCheck, /rollback to savepoint before_points_saju_chat;/);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINTS_SAJU_CHAT_ROLLBACK_HAS_ORDERS/);
});

test(
  "격리 PostgreSQL에서 포인트 상담권의 결제와 환불을 검증한다",
  {
    skip: canRunPostgres
      ? false
      : "SAJU_TEST_POSTGRES_BIN과 SAJU_TEST_PG_MODULE이 필요합니다.",
  },
  async (t) => {
    const { db, connect } = await startIsolatedPostgres(t);
    await db.query(supabaseBootstrap);
    await db.query("alter table auth.users add column email text");
    const predecessors = readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < filename)
      .sort();
    for (const name of predecessors) {
      try {
        await db.query(read(migrations, name));
      } catch (cause) {
        throw new Error(`${name} 적용 실패: ${cause.message}`, { cause });
      }
    }
    t.diagnostic(`선행 마이그레이션 ${predecessors.length}개 적용`);

    await db.query(`
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    `);
    const oldFunctions = () =>
      db
        .query(
          `
        select oid::regprocedure::text as signature, pg_get_functiondef(oid) as body,
          proacl::text, prosecdef, proconfig
        from pg_proc
        where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
          and proname like '%saju_chat%' and proname not in (
            'create_point_saju_chat_pass', 'apply_saju_chat_point_refund'
          )
        order by signature
      `,
        )
        .then(({ rows }) => rows);
    const constraints = () =>
      db
        .query(
          `
        select conname, pg_get_constraintdef(oid) as definition
        from pg_constraint where conrelid in (
          'public.saju_chat_orders'::regclass, 'public.saju_chat_partial_refunds'::regclass
        )
        order by conname
      `,
        )
        .then(({ rows }) => rows);
    const trigger = () =>
      row(
        db,
        `select pg_get_triggerdef(oid) as definition from pg_trigger
        where tgrelid = 'public.saju_chat_partial_refunds'::regclass
          and tgname = 'saju_chat_refund_payment_method_check'`,
      );
    const baseline = await oldFunctions();
    const originalSchema = [await constraints(), await trigger()];
    const preflightCode = async () => (await row(db, preflight)).result.code;

    await t.test(
      "사전 검사와 트랜잭션·명시적 롤백은 기존 함수·권한·제약을 보존한다",
      async () => {
        assert.equal(await preflightCode(), "POINTS_SAJU_CHAT_PREFLIGHT_OK");
        const smoke = await db.query(
          rollbackCheck.replace(include, () => migration),
        );
        assert.equal(
          smoke.at(-1).rows[0].result,
          "POINTS_SAJU_CHAT_ROLLBACK_OK",
        );
        assert.equal(await preflightCode(), "POINTS_SAJU_CHAT_PREFLIGHT_OK");
        await db.query(migration);
        assert.equal(
          await preflightCode(),
          "POINTS_SAJU_CHAT_OBJECT_ALREADY_EXISTS",
        );
        const permissions = (functions) =>
          functions.map(({ body, ...metadata }) => metadata);
        assert.deepEqual(
          permissions(await oldFunctions()),
          permissions(baseline),
        );
        await db.query(rollback);
        assert.equal(await preflightCode(), "POINTS_SAJU_CHAT_PREFLIGHT_OK");
        assert.deepEqual(await oldFunctions(), baseline);
        assert.deepEqual(
          [await constraints(), await trigger()],
          originalSchema,
        );
      },
    );
    await db.query(migration);

    const server = await connect();
    const rival = await connect();
    const locker = await connect();
    for (const client of [db, server, rival, locker]) {
      await client.query("set statement_timeout = '10s'");
    }
    await server.query("set role service_role");
    await rival.query("set role service_role");
    const pid = async (client) =>
      (await row(client, "select pg_backend_pid() as pid")).pid;
    const serverPid = await pid(server);
    const rivalPid = await pid(rival);
    const lockerPid = await pid(locker);
    async function waitForLock(blocker, waiter) {
      for (let attempt = 0; attempt < 150; attempt++) {
        const { blocked } = await row(
          db,
          "select $1::integer = any(pg_blocking_pids($2::integer)) as blocked",
          [blocker, waiter],
        );
        if (blocked) return;
        await delay(20);
      }
      assert.fail("두 번째 세션이 지정된 잠금에서 대기하지 않음");
    }

    async function member() {
      const id = randomUUID();
      await db.query(
        "insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,'{}')",
        [id, `${id}@example.invalid`],
      );
      return id;
    }
    const admin = await member();
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      admin,
    ]);
    async function grant(user, amount, kind = "free") {
      await server.query(
        `select public.grant_points($1,$2,$3,now() + interval '1 day','검수',$4,$5,$6,$7)`,
        [
          user,
          kind,
          amount,
          randomUUID(),
          admin,
          kind === "paid" ? "point_charge" : null,
          kind === "paid" ? randomUUID() : null,
        ],
      );
    }
    async function funded(amount = 9900) {
      const user = await member();
      await grant(user, amount);
      return user;
    }
    const buy = (user, key = randomUUID(), client = server) =>
      row(client, buySql, [key, user]);
    const apply = (id, actor = admin, client = server) =>
      row(client, refundSql, [id, actor]);
    const prepare = (order, kind, id = randomUUID()) =>
      row(
        server,
        `select * from public.prepare_saju_chat_${kind}_refund($1,$2,$3,now(),'검수')`,
        [order, id, admin],
      );
    async function balance(user) {
      const { paid_balance, free_balance } = await row(
        server,
        "select * from public.get_point_summary($1)",
        [user],
      );
      return [paid_balance, free_balance];
    }
    async function counts(user) {
      return row(
        db,
        `
        select (select count(*)::int from public.saju_chat_orders where user_id = $1) as orders,
          (select count(*)::int from public.saju_chat_passes where user_id = $1) as passes,
          (select count(*)::int from public.point_transactions p
            join public.point_accounts a on a.id = p.account_id
            where a.user_id = $1 and p.type = 'spend') as spends
      `,
        [user],
      );
    }
    const noPurchase = { orders: 0, passes: 0, spends: 0 };
    const onePurchase = { orders: 1, passes: 1, spends: 1 };
    const transactions = (order) =>
      server
        .query(
          `
      select id, type, account_id, paid_amount, free_amount, request_key, source_transaction_id, created_by, reason
      from public.point_transactions where ref_type = 'saju_chat_order' and ref_id = $1
      order by type desc
    `,
          [order],
        )
        .then(({ rows }) => rows);
    const status = (order) =>
      row(
        server,
        `
      select o.payment_status as order_status, p.payment_status as pass_status, p.questions_used
      from public.saju_chat_orders o join public.saju_chat_passes p on p.order_id = o.id
      where o.id = $1
    `,
        [order],
      );
    const thread = (user) =>
      row(
        db,
        `
      insert into public.saju_chat_threads (user_id, character_key, gender, birth_input, chart, chart_version)
      values ($1,'mago','male','{}','{}','test') returning id
    `,
        [user],
      ).then(({ id }) => id);
    const startUse = (user, room, id = randomUUID(), client = server) =>
      row(client, beginUseSql, [id, user, room]);
    const saveAnswer = (id, room) =>
      server.query(
        "select public.save_saju_chat_pass_answer($1,$2,'검수 질문','{}','test')",
        [id, room],
      );
    async function withdrawInLock(user) {
      await locker.query("select set_config('request.jwt.claim.sub',$1,true)", [
        user,
      ]);
      await locker.query("set local role authenticated");
      await locker.query("select public.delete_own_account()");
    }

    await t.test("두 RPC는 브라우저 역할에서 호출할 수 없다", async () => {
      const browser = await connect();
      for (const role of ["anon", "authenticated"]) {
        await browser.query(`set role ${role}`);
        for (const sql of [buySql, refundSql]) {
          await assert.rejects(browser.query(sql, [randomUUID(), admin]), {
            code: "42501",
          });
        }
      }
    });

    await t.test(
      "9,900포인트 결제, 10문·14일 발급, 재요청과 키 충돌",
      async () => {
        const user = await funded();
        const key = randomUUID();
        const purchased = await buy(user, key);
        assert.equal(purchased.replayed, false);
        assert.deepEqual(await buy(user, key), {
          ...purchased,
          replayed: true,
        });
        assert.deepEqual(await balance(user), [0, 0]);
        assert.deepEqual(await counts(user), onePurchase);
        const saved = await row(
          server,
          `
        select o.payment_method, o.payment_status, o.amount, o.currency,
          o.payment_id, o.depositor_name, o.deposit_due_at, o.deposit_confirmed_by,
          p.questions_total, p.expires_at = o.paid_at + interval '14 days' as valid_expiry, p.expires_at
        from public.saju_chat_orders o join public.saju_chat_passes p on p.order_id = o.id
        where o.id = $1 and p.id = $2
      `,
          [purchased.order_id, purchased.pass_id],
        );
        assert.deepEqual(saved, {
          payment_method: "points",
          payment_status: "paid",
          amount: 9900,
          currency: "KRW",
          payment_id: null,
          depositor_name: null,
          deposit_due_at: null,
          deposit_confirmed_by: null,
          questions_total: 10,
          valid_expiry: true,
          expires_at: purchased.expires_at,
        });
        const [spend] = await transactions(purchased.order_id);
        assert.equal(
          spend.request_key,
          `saju_chat_order:${purchased.order_id}`,
        );
        assert.equal(spend.free_amount, 9900);
        const other = await funded();
        await assert.rejects(buy(other, key), {
          message: "POINT_REQUEST_CONFLICT",
        });
        const legacyKey = randomUUID();
        await server.query(
          `
        insert into public.saju_chat_orders (user_id,request_key,payment_id,amount,currency)
        values ($1,$2,$3,9900,'KRW')
      `,
          [other, legacyKey, randomUUID()],
        );
        await assert.rejects(buy(other, legacyKey), {
          message: "POINT_REQUEST_CONFLICT",
        });
        assert.deepEqual(await balance(other), [0, 9900]);
      },
    );

    await t.test(
      "계정 없음·잔액 부족·발급 실패는 주문과 차감을 남기지 않는다",
      async () => {
        const empty = await member();
        const low = await funded(9899);
        for (const user of [empty, low]) {
          await assert.rejects(buy(user), {
            message: "POINT_BALANCE_INSUFFICIENT",
          });
          assert.deepEqual(await counts(user), noPurchase);
        }
        assert.deepEqual(await balance(low), [0, 9899]);

        const user = await funded();
        const key = randomUUID();
        await db.query(
          `alter table public.saju_chat_passes add constraint fail_test_issuance check (user_id <> '${user}'::uuid)`,
        );
        try {
          await assert.rejects(buy(user, key), {
            constraint: "fail_test_issuance",
          });
          assert.deepEqual(await counts(user), noPurchase);
          assert.deepEqual(await balance(user), [0, 9900]);
        } finally {
          await db.query(
            "alter table public.saju_chat_passes drop constraint fail_test_issuance",
          );
        }
        assert.equal((await buy(user, key)).replayed, false);
      },
    );

    await t.test(
      "동시 결제: 같은 키는 한 번만 차감되고 다른 키도 잔액을 초과할 수 없다",
      async () => {
        for (const sameKey of [true, false]) {
          const user = await funded();
          const key = randomUUID();
          await server.query("begin");
          let first;
          let second;
          try {
            first = await buy(user, key);
            second = buy(user, sameKey ? key : randomUUID(), rival);
            void second.catch(() => {});
            await waitForLock(serverPid, rivalPid);
          } finally {
            await server.query("commit");
          }
          if (sameKey)
            assert.deepEqual(await second, { ...first, replayed: true });
          else
            await assert.rejects(second, {
              message: "POINT_BALANCE_INSUFFICIENT",
            });
          assert.deepEqual(await counts(user), onePurchase);
          assert.deepEqual(await balance(user), [0, 0]);
        }

        const user = await funded();
        const other = await funded();
        const key = randomUUID();
        await server.query("begin");
        let collision;
        try {
          await buy(user, key);
          collision = buy(other, key, rival);
          void collision.catch(() => {});
          await waitForLock(serverPid, rivalPid);
        } finally {
          await server.query("commit");
        }
        await assert.rejects(collision, { message: "POINT_REQUEST_CONFLICT" });
        assert.deepEqual(await counts(other), noPurchase);
        assert.deepEqual(await balance(other), [0, 9900]);
      },
    );

    await t.test(
      "전액 환불: 관리자만 적용하며 중간 실패와 중복 적용은 장부를 건드리지 않는다",
      async () => {
        const user = await funded();
        const key = randomUUID();
        const purchased = await buy(user, key);
        const { order_id: order } = purchased;
        const refund = await prepare(order, "full");
        assert.equal(refund.expected_amount, 9900);
        assert.equal(refund.questions_to_revoke, 10);
        for (const actor of [null, user, randomUUID()]) {
          await assert.rejects(apply(refund.id, actor), {
            message: "POINT_REFUND_INVALID_ADMIN",
          });
        }
        assert.deepEqual(await balance(user), [0, 0]);
        await db.query(`alter table public.saju_chat_orders add constraint fail_test_refund
        check (id <> '${order}'::uuid or payment_status <> 'refunded')`);
        try {
          await assert.rejects(apply(refund.id), {
            constraint: "fail_test_refund",
          });
          assert.deepEqual(await balance(user), [0, 0]);
          assert.equal((await transactions(order)).length, 1);
          assert.equal((await status(order)).pass_status, "refund_pending");
          assert.equal(
            (await prepare(order, "full", refund.id)).point_restore_id,
            null,
          );
        } finally {
          await db.query(
            "alter table public.saju_chat_orders drop constraint fail_test_refund",
          );
        }

        const applied = await apply(refund.id);
        const [spend, restore] = await transactions(order);
        assert.equal(applied.point_restore_id, restore.id);
        assert.equal(restore.source_transaction_id, spend.id);
        assert.equal(restore.request_key, `saju_chat_refund:${refund.id}`);
        assert.equal(restore.reason, "AI 대화 상담권 환불");
        assert.equal(restore.created_by, admin);
        assert.ok(applied.applied_at);
        assert.deepEqual(await balance(user), [0, 9900]);
        assert.deepEqual(await status(order), {
          order_status: "refunded",
          pass_status: "refunded",
          questions_used: 0,
        });
        assert.deepEqual(await apply(refund.id), applied);
        assert.deepEqual(await buy(user, key), {
          ...purchased,
          replayed: true,
        });
        await assert.rejects(prepare(order, "full"), {
          message: "PARTIAL_REFUND_INVALID_STATE",
        });
        assert.equal((await transactions(order)).length, 2);
      },
    );

    await t.test(
      "세 번째 답변을 기다린 후 6,930포인트를 종류별로 한 번만 돌려준다",
      async () => {
        const user = await member();
        await grant(user, 4000);
        await grant(user, 5900, "paid");
        const { order_id: order, pass_id: pass } = await buy(user);
        assert.equal(
          await row(server, "select * from public.consume_saju_chat_pass($1)", [
            user,
          ]),
          undefined,
        );
        const room = await thread(user);
        let id;
        for (let question = 1; question <= 3; question++) {
          id = randomUUID();
          assert.deepEqual(await startUse(user, room, id), {
            pass_id: pass,
            remaining: 10 - question,
            use_state: "started",
          });
          if (question < 3) await saveAnswer(id, room);
        }
        const pending = await prepare(order, "partial");
        assert.equal(pending.expected_amount, null);
        assert.equal((await status(order)).pass_status, "refund_pending");
        await assert.rejects(apply(pending.id), {
          message: "POINT_REFUND_INVALID_STATE",
        });
        assert.equal(await startUse(user, room), undefined);
        assert.equal(
          (
            await row(
              server,
              "select public.release_saju_chat_pass($1) as remaining",
              [pass],
            )
          ).remaining,
          null,
        );
        await saveAnswer(id, room);
        const ready = await prepare(order, "partial", pending.id);
        assert.equal(ready.expected_amount, 6930);
        assert.equal(ready.questions_to_revoke, 7);
        await assert.rejects(
          server.query(
            `update public.saju_chat_partial_refunds
          set applied_at = now(), point_restore_id = $2 where id = $1`,
            [ready.id, randomUUID()],
          ),
          { constraint: "saju_chat_partial_refunds_payment_evidence_check" },
        );
        await assert.rejects(
          server.query(
            `update public.saju_chat_partial_refunds
          set applied_at = now(), point_restore_id = $2, applied_by = $3 where id = $1`,
            [ready.id, randomUUID(), admin],
          ),
          { constraint: "saju_chat_partial_refunds_point_restore_id_fkey" },
        );
        await assert.rejects(
          server.query(
            `
        update public.saju_chat_partial_refunds
        set applied_at = now(), bank_refund_reference = 'fixture', applied_by = $2 where id = $1
      `,
            [ready.id, admin],
          ),
          { constraint: "saju_chat_refund_payment_method_check" },
        );

        await server.query("begin");
        let first;
        let second;
        try {
          first = await apply(ready.id);
          second = apply(ready.id, admin, rival);
          void second.catch(() => {});
          await waitForLock(serverPid, rivalPid);
        } finally {
          await server.query("commit");
        }
        assert.deepEqual(await second, first);
        assert.equal(first.applied_by, admin);
        const [spend, restore] = await transactions(order);
        assert.deepEqual([spend.paid_amount, spend.free_amount], [5900, 4000]);
        assert.deepEqual(
          [restore.paid_amount, restore.free_amount],
          [5900, 1030],
        );
        assert.equal(first.point_restore_id, restore.id);
        assert.equal(restore.source_transaction_id, spend.id);
        assert.deepEqual(await balance(user), [5900, 1030]);
        assert.deepEqual(await status(order), {
          order_status: "paid",
          pass_status: "partially_refunded",
          questions_used: 3,
        });
        await assert.rejects(prepare(order, "full"), {
          message: "PARTIAL_REFUND_INVALID_STATE",
        });
      },
    );

    await t.test(
      "탈퇴가 먼저 회원을 잠가도 질문 차감과 환불이 교착하지 않는다",
      async () => {
        const user = await funded();
        const room = await thread(user);
        const { order_id: order } = await buy(user);
        await locker.query("begin");
        let use;
        try {
          await locker.query(
            "select 1 from auth.users where id = $1 for update",
            [user],
          );
          use = startUse(user, room, randomUUID(), server);
          void use.catch(() => {});
          await waitForLock(lockerPid, serverPid);
          await withdrawInLock(user);
          await locker.query("commit");
        } finally {
          await locker.query("rollback");
        }
        assert.equal(await use, undefined);
        assert.equal((await status(order)).questions_used, 0);
        assert.equal(
          (await apply((await prepare(order, "full")).id)).expected_amount,
          9900,
        );

        const other = await funded();
        const { order_id: otherOrder } = await buy(other);
        const refund = await prepare(otherOrder, "full");
        await locker.query("begin");
        let applying;
        try {
          await locker.query(
            "select 1 from auth.users where id = $1 for update",
            [other],
          );
          applying = apply(refund.id);
          void applying.catch(() => {});
          await waitForLock(lockerPid, serverPid);
          await withdrawInLock(other);
          await locker.query("commit");
        } finally {
          await locker.query("rollback");
        }
        const applied = await applying;
        assert.ok(applied.point_restore_id);
        assert.deepEqual(
          await row(
            db,
            `
        select o.user_id as order_user, a.user_id as account_user, l.remaining
        from public.point_transactions p join public.point_accounts a on a.id = p.account_id
          join public.point_lots l on l.account_id = a.id
          join public.saju_chat_orders o on o.id = p.ref_id
        where p.id = $1
      `,
            [applied.point_restore_id],
          ),
          { order_user: null, account_user: null, remaining: 9900 },
        );
      },
    );

    await t.test(
      "기간 파기 잠금은 재시도 가능하고 5년 지난 주문·환불만 지워진다",
      async () => {
        const user = await funded();
        const { order_id: order, pass_id: pass } = await buy(user);
        const refund = await prepare(order, "full");
        await locker.query("begin");
        try {
          await locker.query(
            "select 1 from public.saju_chat_passes where id = $1 for update",
            [pass],
          );
          await assert.rejects(apply(refund.id), { code: "55P03" });
        } finally {
          await locker.query("rollback");
        }
        await apply(refund.id);
        const ledgerBefore = await transactions(order);
        assert.equal(ledgerBefore.length, 2);
        await db.query(
          "update public.saju_chat_orders set paid_at = now() - interval '5 years 1 day' where id = $1",
          [order],
        );
        await db.query(
          "update public.saju_chat_passes set paid_at = now() - interval '5 years 1 day' where id = $1",
          [pass],
        );
        await server.query("select public.purge_saju_chat_retention()");
        assert.equal(await status(order), undefined);
        assert.equal(
          await row(
            server,
            "select id from public.saju_chat_orders where id = $1",
            [order],
          ),
          undefined,
        );
        assert.equal(
          await row(
            server,
            "select id from public.saju_chat_passes where id = $1",
            [pass],
          ),
          undefined,
        );
        assert.equal(
          await row(
            server,
            "select id from public.saju_chat_partial_refunds where id = $1",
            [refund.id],
          ),
          undefined,
        );
        assert.deepEqual(await transactions(order), ledgerBefore);
      },
    );

    await t.test(
      "환불이 포인트 계정을 기다려도 결제 재요청은 기존 주문을 잠그지 않는다",
      async () => {
        const user = await funded();
        const key = randomUUID();
        const paid = await buy(user, key);
        const refund = await prepare(paid.order_id, "full");
        await locker.query("begin");
        let applying;
        try {
          await locker.query(
            "select id from public.point_accounts where user_id = $1 for update",
            [user],
          );
          applying = apply(refund.id);
          void applying.catch(() => {});
          await waitForLock(lockerPid, serverPid);
          await locker.query("set local role service_role");
          assert.deepEqual(await buy(user, key, locker), {
            ...paid,
            replayed: true,
          });
        } finally {
          await locker.query("rollback");
        }
        assert.ok((await applying).point_restore_id);
        assert.deepEqual(await balance(user), [0, 9900]);
      },
    );

    await t.test(
      "포인트 주문은 대기 상태와 외부 결제 정보를 허용하지 않는다",
      async () => {
        const user = await member();
        const columns = [
          ["pending", null, null, null, null, null],
          ["cancelled", null, null, null, null, null],
          ["paid", new Date(), "fixture-payment", null, null, null],
          ["paid", new Date(), null, "검수", null, null],
          ["paid", new Date(), null, null, new Date(), null],
          ["paid", new Date(), null, null, null, admin],
        ];
        for (const values of columns) {
          await assert.rejects(
            server.query(
              `insert into public.saju_chat_orders (
              user_id, request_key, amount, currency, payment_method, payment_status,
              paid_at, payment_id, depositor_name, deposit_due_at, deposit_confirmed_by
            ) values ($1,$2,9900,'KRW','points',$3,$4,$5,$6,$7,$8)`,
              [user, randomUUID(), ...values],
            ),
            { constraint: "saju_chat_orders_payment_method_check" },
          );
        }
        assert.deepEqual(await counts(user), noPurchase);
      },
    );

    await t.test(
      "확장한 스키마에서 무통장·KCP 테스트·KCP 운영 수단의 발급과 전액·부분 환불이 유지된다",
      async () => {
        for (const method of ["bank_transfer", "kcp_test", "kcp_live"]) {
          for (const kind of ["full", "partial"]) {
            const user = await member();
            const bank = method === "bank_transfer";
            const payment = bank ? null : randomUUID();
            const tno = bank ? null : randomUUID();
            const { id: order } = await row(
              server,
              `insert into public.saju_chat_orders (
              user_id, request_key, amount, currency, payment_method, payment_id,
              depositor_name, deposit_due_at, character_key
            ) values ($1,$2,9900,'KRW',$3,$4,$5,$6,'mago') returning id`,
              [
                user,
                randomUUID(),
                method,
                payment,
                bank ? "검수" : null,
                bank ? new Date(Date.now() + 60_000) : null,
              ],
            );
            let issued;
            if (bank) {
              issued = await row(
                server,
                "select * from public.confirm_saju_chat_order_deposit($1,$2)",
                [order, admin],
              );
            } else {
              await server.query(
                "update public.saju_chat_orders set payment_status = 'paid', paid_at = now(), kcp_tno = $2 where id = $1",
                [order, tno],
              );
              issued = await row(
                server,
                "select * from public.issue_saju_chat_pass($1)",
                [order],
              );
            }
            assert.equal(issued.questions_total, 10);
            assert.equal(issued.payment_id, payment);
            if (kind === "partial") {
              const room = await thread(user);
              const request = randomUUID();
              await startUse(user, room, request);
              await saveAnswer(request, room);
            }

            if (!bank && kind === "full") {
              await assert.rejects(prepare(order, kind), {
                message: "PARTIAL_REFUND_INVALID_STATE",
              });
              await server.query(
                "select public.apply_saju_chat_full_refund($1,$2,9900)",
                [order, payment],
              );
            } else {
              const quote = await prepare(order, kind);
              const amount = kind === "full" ? 9900 : 8910;
              assert.equal(quote.expected_amount, amount);
              await assert.rejects(apply(quote.id), {
                message: "POINT_REFUND_INVALID_STATE",
              });
              const proof = randomUUID();
              if (bank) {
                const saved = await row(
                  server,
                  `select * from public.apply_saju_chat_bank_${kind}_refund($1,$2,$3,$4)`,
                  [quote.id, proof, amount, admin],
                );
                assert.equal(saved.bank_refund_reference, proof);
                assert.equal(saved.applied_by, admin);
                assert.equal(saved.point_restore_id, null);
              } else {
                const saved = await row(
                  server,
                  "select * from public.apply_saju_chat_partial_refund($1,$2,$3,$4,$4)",
                  [quote.id, payment, proof, amount],
                );
                assert.equal(saved.portone_cancellation_id, proof);
                assert.equal(saved.point_restore_id, null);
                await assert.rejects(
                  server.query(
                    "update public.saju_chat_partial_refunds set point_restore_id = $2 where id = $1",
                    [quote.id, randomUUID()],
                  ),
                  { constraint: "saju_chat_refund_payment_method_check" },
                );
              }
            }
            assert.deepEqual(await status(order), {
              order_status: kind === "full" ? "refunded" : "paid",
              pass_status: kind === "full" ? "refunded" : "partially_refunded",
              questions_used: kind === "full" ? 0 : 1,
            });
            assert.deepEqual(await transactions(order), []);
          }
        }
      },
    );

    await t.test(
      "포인트 주문이 남은 상태에서는 명시적 롤백이 중단된다",
      async () => {
        try {
          await assert.rejects(db.query(rollback), {
            message: "POINTS_SAJU_CHAT_ROLLBACK_HAS_ORDERS",
          });
        } finally {
          await db.query("rollback");
        }
        assert.equal(
          await preflightCode(),
          "POINTS_SAJU_CHAT_OBJECT_ALREADY_EXISTS",
        );
      },
    );
  },
);
