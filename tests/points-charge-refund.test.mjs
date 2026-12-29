import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229190000_points_charge_refund.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replaceAll("\r\n", "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_charge_refund_preflight.sql");
const rollbackCheck = read(sqlTests, "points_charge_refund_rollback_check.sql");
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
const invalidState = "POINT_CHARGE_REFUND_INVALID_STATE";
const changed = "POINT_CHARGE_REFUND_CHANGED";
const conflict = "POINT_REQUEST_CONFLICT";
const money = (refund_amount, paid_points, bonus_deducted, bonus_revoked) => ({
  refund_amount,
  paid_points,
  bonus_deducted,
  bonus_revoked,
});

test("환불 검사가 실제 마이그레이션과 기록 보호 되돌리기를 사용한다", () => {
  assert.match(preflight, /POINT_CHARGE_REFUND_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINT_CHARGE_REFUND_ROLLBACK_HAS_HISTORY/);
});

test(
  "격리 PostgreSQL에서 무통장 충전 환불과 장부를 검증한다",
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
    await pointError(
      db.query(preflight),
      "POINT_CHARGE_REFUND_PREREQUISITE_FAILED",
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
      alter default privileges in schema public, private
        grant execute on functions to anon, authenticated, service_role;
      alter default privileges in schema public, private
        grant all on tables to anon, authenticated, service_role;
    `);

    const writer = await connect();
    const contender = await connect();
    const browser = await connect();
    for (const client of [writer, contender, browser]) {
      await client.query("set statement_timeout = '12s'");
    }
    await writer.query("set role service_role");
    await contender.query("set role service_role");
    const member = async (isAdmin = false) => {
      const id = randomUUID();
      await db.query("insert into auth.users (id,email) values ($1,$2)", [
        id,
        `${id}@example.invalid`,
      ]);
      if (isAdmin) {
        await db.query(
          "update public.profiles set role = 'admin' where id = $1",
          [id],
        );
      }
      return id;
    };
    const admin = await member(true);
    const otherAdmin = await member(true);
    const reason = "검수 환불";
    const rpc = (client, name, args) =>
      first(
        client,
        `select * from public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")})`,
        args,
      );
    const create = (user, amount, bonus) =>
      rpc(writer, "create_point_charge_order", [
        randomUUID(),
        user,
        amount,
        bonus,
        "검수 입금자",
      ]);
    const charge = async (user, amount = 100000) => {
      const bonus = amount === 100000 ? 10000 : 0;
      const { order_id: order } = await create(user, amount, bonus);
      await rpc(writer, "confirm_point_charge_deposit", [order, admin]);
      return order;
    };
    const quote = (order, client = writer) =>
      rpc(client, "get_point_charge_refund_quote", [order]);
    const prepare = (
      order,
      amount,
      id = randomUUID(),
      client = writer,
      actor = admin,
      why = reason,
    ) =>
      rpc(client, "prepare_point_charge_refund", [
        id,
        order,
        actor,
        amount,
        why,
      ]);
    const complete = (id, amount, bank, client = writer, actor = admin) =>
      rpc(client, "complete_point_charge_refund", [id, actor, bank, amount]);
    const cancel = (id, client = writer, actor = admin) =>
      rpc(client, "cancel_point_charge_refund", [id, actor]);
    const spend = async (user, amount, client = writer) => {
      const tx = await rpc(client, "spend_points", [
        user,
        amount,
        "reservation",
        randomUUID(),
        randomUUID(),
      ]);
      return tx.spend_points;
    };
    const restore = (spendId, amount) =>
      rpc(writer, "restore_points", [
        spendId,
        amount,
        reason,
        randomUUID(),
        admin,
      ]);
    const balance = (user) =>
      first(
        writer,
        "select paid_balance, free_balance from public.get_point_summary($1)",
        [user],
      );
    const refund = (id) =>
      first(writer, "select * from public.point_charge_refunds where id = $1", [
        id,
      ]);
    const orderRow = (id) =>
      first(writer, "select * from public.point_charge_orders where id = $1", [
        id,
      ]);
    const age = (order, kind = null) =>
      db.query(
        `
        update public.point_lots l set expires_at = clock_timestamp() - interval '1 second'
        from public.point_transaction_lots tl join public.point_transactions t on t.id = tl.transaction_id
        where tl.lot_id = l.id and t.type = 'grant' and t.ref_type = 'point_charge' and t.ref_id = $1
          and ($2::text is null or l.kind = $2)
      `,
        [order, kind],
      );

    async function race(lead, follow, follower = contender) {
      await writer.query("begin");
      let pending;
      try {
        const winner = await lead();
        pending = follow().then(
          (value) => ({ value }),
          (error) => ({ error }),
        );
        const until = Date.now() + 5_000;
        do {
          const { waiting } = await first(
            db,
            "select $2::integer = any(pg_blocking_pids($1)) as waiting",
            [follower.processID, writer.processID],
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
      "사전 검사와 되돌리기는 선행 거래와 제약을 보존한다",
      async () => {
        const order = await charge(await member(), 10000);
        const constraints = async () =>
          (
            await db.query(`
        select conname, pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'public.point_transactions'::regclass order by conname
      `)
          ).rows;
        const legacy = (rows) =>
          rows.filter(
            ({ conname }) =>
              ![
                "point_transactions_type_check",
                "point_transactions_charge_refund_ref_check",
              ].includes(conname),
          );
        const original = await constraints();
        const assertPreflight = async () =>
          assert.deepEqual((await db.query(preflight)).at(-1).rows, [
            { result: "POINT_CHARGE_REFUND_PREFLIGHT_OK" },
          ]);
        await assertPreflight();
        assert.deepEqual(
          (await db.query(rollbackCheck.replace(include, () => migration))).at(
            -1,
          ).rows,
          [{ result: "POINT_CHARGE_REFUND_ROLLBACK_OK" }],
        );
        await db.query(migration);
        await pointError(
          db.query(preflight),
          "POINT_CHARGE_REFUND_OBJECT_ALREADY_EXISTS",
        );
        assert.deepEqual(legacy(await constraints()), legacy(original));

        for (const fixture of [
          `insert into public.point_charge_refunds (
          id, order_id, refund_amount, paid_points, bonus_deducted, bonus_revoked, reason, requested_by, created_at, updated_at
        ) values (gen_random_uuid(), $1, 10000, 10000, 0, 0, '검수', $2, now(), now())`,
          ...["refund", "refund_cancel"].map(
            (kind) =>
              `insert into public.point_transactions (
            account_id, type, paid_amount, free_amount, reason, ref_type, ref_id, request_key, created_by
          ) select account_id, '${kind}', 1, 0, '검수', 'point_charge', $1::uuid, gen_random_uuid()::text, $2
            from public.point_transactions where ref_id = $1::uuid and type = 'grant'`,
          ),
        ]) {
          await db.query("begin");
          try {
            await db.query(fixture, [order, admin]);
            await pointError(
              db.query(rollback),
              "POINT_CHARGE_REFUND_ROLLBACK_HAS_HISTORY",
            );
          } finally {
            await db.query("rollback");
          }
        }
        await db.query(rollback);
        assert.deepEqual(await constraints(), original);
        await assertPreflight();
        await db.query(migration);
        assert.deepEqual(await quote(order), money(10000, 10000, 0, 0));
      },
    );

    await t.test(
      "사용량과 무보너스에 따라 견적을 계산하고 0원 이하는 거절한다",
      async () => {
        for (const [spent, expected] of [
          [0, money(100000, 100000, 0, 10000)],
          [8000, money(92000, 100000, 8000, 2000)],
          [15000, money(85000, 95000, 10000, 0)],
          [100000, money(0, 10000, 10000, 0)],
          [110000, money(-10000, 0, 10000, 0)],
        ]) {
          const user = await member();
          const order = await charge(user);
          const before = await orderRow(order);
          if (spent) await spend(user, spent);
          await writer.query("begin read only");
          try {
            assert.deepEqual(await quote(order), expected);
          } finally {
            await writer.query("rollback");
          }
          const id = randomUUID();
          if (expected.refund_amount <= 0) {
            await pointError(
              prepare(order, expected.refund_amount, id),
              "POINT_CHARGE_REFUND_NOTHING",
            );
            assert.equal(await refund(id), undefined);
          } else {
            assert.deepEqual(await prepare(order, expected.refund_amount, id), {
              refund_id: id,
              ...expected,
              replayed: false,
            });
            assert.deepEqual(await balance(user), {
              paid_balance: 0,
              free_balance: 0,
            });
            assert.equal(
              (await complete(id, expected.refund_amount, randomUUID()))
                .replayed,
              false,
            );
          }
          assert.deepEqual(await orderRow(order), before);
        }
        const order = await charge(await member(), 10000);
        assert.deepEqual(await quote(order), money(10000, 10000, 0, 0));
      },
    );

    await t.test(
      "만료와 관리자 회수는 사용이 아니며 다른 주문의 포인트는 보존한다",
      async () => {
        for (const disposition of ["expire", "revoke"]) {
          const user = await member();
          const order = await charge(user);
          const other = await charge(user, 10000);
          await spend(user, 8000);
          if (disposition === "expire") {
            await age(order, "free");
            assert.deepEqual(await quote(order), money(92000, 100000, 8000, 0));
            assert.equal(
              (await rpc(writer, "expire_points", [100])).expire_points,
              1,
            );
          } else {
            await rpc(writer, "revoke_points", [
              user,
              2000,
              reason,
              randomUUID(),
              admin,
            ]);
          }
          const otherBefore = await quote(other);
          assert.deepEqual(await quote(order), money(92000, 100000, 8000, 0));
          await prepare(order, 92000);
          assert.deepEqual(await quote(other), otherBefore);
          assert.deepEqual(await balance(user), {
            paid_balance: 10000,
            free_balance: 0,
          });
        }
        const order = await charge(await member());
        await age(order, "free");
        assert.deepEqual(await quote(order), money(100000, 100000, 0, 0));
        await rpc(writer, "expire_points", [100]);
      },
    );

    await t.test(
      "되돌림은 일반 묶음과 여러 세대의 대체 묶음에 모두 반영된다",
      async () => {
        const user = await member();
        const order = await charge(user);
        await restore(await spend(user, 8000), 8000);
        assert.deepEqual(await quote(order), money(100000, 100000, 0, 10000));
        await restore(await spend(user, 8000), 3000);
        assert.deepEqual(await quote(order), money(95000, 100000, 5000, 5000));

        const debit = await spend(user, 25000);
        await age(order);
        await rpc(writer, "expire_points", [100]);
        await restore(debit, 25000);
        assert.deepEqual(await quote(order), money(15000, 20000, 5000, 5000));
        const next = await spend(user, 25000);
        await db.query(
          `
        update public.point_lots l set expires_at = clock_timestamp() - interval '1 second'
        from public.point_transaction_lots tl where tl.lot_id = l.id and tl.transaction_id = $1
      `,
          [next],
        );
        await restore(next, 25000);
        assert.deepEqual(await quote(order), money(15000, 20000, 5000, 5000));
        const { refund_id: id } = await prepare(order, 15000);
        assert.deepEqual(await balance(user), {
          paid_balance: 0,
          free_balance: 0,
        });
        assert.deepEqual(await cancel(id), {
          refund_id: id,
          restored_points: 25000,
          replayed: false,
        });
        assert.deepEqual(await quote(order), money(15000, 20000, 5000, 5000));
      },
    );

    await t.test(
      "예약 취소 뒤 같은 주문의 두 번째 환불에서 보너스를 중복 차감하지 않는다",
      async () => {
        const user = await member();
        const order = await charge(user);
        const counselor = randomUUID();
        const product = randomUUID();
        const [usesBonus, paidOnly] = [randomUUID(), randomUUID()];
        await db.query(
          `
        insert into public.counselors(id,slug,name,field,fields,is_active)
        values ($1,'refund-qa','검수 상담사','saju',array['saju'],true)
      `,
          [counselor],
        );
        await db.query(
          `
        insert into public.consult_products(id,counselor_id,name,minutes,price,is_active)
        values ($1,$2,'검수 상품',30,30000,true)
      `,
          [product, counselor],
        );
        for (const [index, reservation] of [usesBonus, paidOnly].entries()) {
          await rpc(writer, "create_point_reservation", [
            reservation,
            user,
            counselor,
            product,
            30000,
            new Date(Date.now() + 86_400_000 + index * 3_600_000),
            "검수",
            "010-0000-0000",
            "reservation@example.invalid",
          ]);
        }
        assert.deepEqual(await quote(order), money(40000, 50000, 10000, 0));
        const firstRefund = await prepare(order, 40000);
        await complete(firstRefund.refund_id, 40000, randomUUID());
        const cancelBooking = (reservation) =>
          rpc(writer, "cancel_point_reservation", [reservation, admin, reason]);
        assert.equal((await cancelBooking(paidOnly)).restored_amount, 30000);
        // 첫 예약에 쓴 보너스는 아직 돌아오지 않았으므로 완료분을 빼야 3만 원이다.
        assert.deepEqual(await quote(order), money(30000, 30000, 0, 0));
        const secondRefund = await prepare(order, 30000);
        await complete(secondRefund.refund_id, 30000, randomUUID());
        assert.deepEqual(await quote(order), money(0, 0, 0, 0));
        assert.equal((await cancelBooking(usesBonus)).restored_amount, 30000);
        assert.deepEqual(await quote(order), money(20000, 20000, 0, 10000));
        assert.equal((await orderRow(order)).payment_status, "paid");
      },
    );

    await t.test(
      "취소는 기존 묶음을 복원하고 만료분만 30일 대체 묶음에 넣는다",
      async () => {
        const user = await member();
        const order = await charge(user);
        await spend(user, 8000);
        const { refund_id: id } = await prepare(order, 92000);
        await age(order, "free");
        assert.deepEqual(await cancel(id), {
          refund_id: id,
          restored_points: 102000,
          replayed: false,
        });
        assert.deepEqual(await cancel(id), {
          refund_id: id,
          restored_points: 102000,
          replayed: true,
        });
        const moves = (
          await db.query(
            `
        select l.kind, l.remaining, tl.source_lot_id is not null as replacement,
          l.expires_at = t.created_at + interval '30 days' as renewed
        from public.point_transactions t
        join public.point_transaction_lots tl on tl.transaction_id = t.id
        join public.point_lots l on l.id = tl.lot_id
        where t.type = 'refund_cancel' and t.ref_id = $1 order by l.kind
      `,
            [order],
          )
        ).rows;
        assert.deepEqual(moves, [
          { kind: "free", remaining: 2000, replacement: true, renewed: true },
          {
            kind: "paid",
            remaining: 100000,
            replacement: false,
            renewed: false,
          },
        ]);
        assert.deepEqual(await quote(order), money(92000, 100000, 8000, 2000));
        const retry = await prepare(order, 92000);
        assert.deepEqual(retry, {
          refund_id: retry.refund_id,
          ...money(92000, 100000, 8000, 2000),
          replayed: false,
        });
      },
    );

    await t.test(
      "견적 변경과 사용·준비 경합은 둘 중 먼저 끝난 변경을 따른다",
      async () => {
        const user = await member();
        const order = await charge(user);
        const { refund_amount: old } = await quote(order);
        const spentFirst = await race(
          () => spend(user, 8000),
          () => prepare(order, old, randomUUID(), contender),
        );
        assert.equal(spentFirst.error?.message, changed);
        await pointError(prepare(order, old), changed);
        const preparedFirst = await race(
          () => prepare(order, 92000),
          () => spend(user, 1000, contender),
        );
        assert.equal(preparedFirst.winner.refund_amount, 92000);
        assert.equal(
          preparedFirst.error?.message,
          "POINT_BALANCE_INSUFFICIENT",
        );
        await pointError(prepare(order, 92000), invalidState);
      },
    );

    await t.test(
      "재시도와 완료·취소 경합에서 상태와 송금 증빙을 한 번만 기록한다",
      async () => {
        const order = await charge(await member(), 10000);
        const id = randomUUID();
        const same = await race(
          () => prepare(order, 10000, id),
          () => prepare(order, 10000, id, contender),
        );
        assert.deepEqual(same.value, { ...same.winner, replayed: true });
        await pointError(
          prepare(order, 10000, id, writer, otherAdmin),
          conflict,
        );
        await pointError(
          prepare(order, 10000, id, writer, admin, "다른 사유"),
          conflict,
        );
        await pointError(prepare(order, 1, id), conflict);
        await pointError(complete(id, 9999, "송금증빙"), changed);
        assert.equal((await refund(id)).status, "pending");
        const bank = "가".repeat(120);
        const completedFirst = await race(
          () => complete(id, 10000, bank),
          () => cancel(id, contender),
        );
        assert.equal(completedFirst.error?.message, invalidState);
        assert.deepEqual(await complete(id, 10000, bank), {
          ...completedFirst.winner,
          replayed: true,
        });
        await pointError(complete(id, 10000, "다른 증빙"), conflict);
        assert.equal((await refund(id)).completed_by, admin);
        assert.equal((await refund(id)).bank_reference, bank);

        const other = await charge(await member(), 10000);
        await pointError(prepare(other, 10000, id), conflict);
        const { refund_id: otherId } = await prepare(other, 10000);
        await pointError(complete(otherId, 10000, bank), conflict);
        const cancelledFirst = await race(
          () => cancel(otherId),
          () => complete(otherId, 10000, "다른 증빙", contender),
        );
        assert.equal(cancelledFirst.winner.restored_points, 10000);
        assert.equal(cancelledFirst.error?.message, invalidState);
        assert.equal((await refund(otherId)).bank_reference, null);
        assert.deepEqual(await prepare(other, 10000, otherId), {
          refund_id: otherId,
          ...money(10000, 10000, 0, 0),
          replayed: true,
        });

        const a = await charge(await member(), 10000);
        const b = await charge(await member(), 10000);
        const sharedId = randomUUID();
        const competing = await race(
          () => prepare(a, 10000, sharedId),
          () => prepare(b, 10000, sharedId, contender),
        );
        assert.equal(competing.error?.message, conflict);
        assert.deepEqual(await quote(b), money(10000, 10000, 0, 0));
        const { refund_id: secondId } = await prepare(b, 10000);
        const duplicate = await race(
          () => complete(sharedId, 10000, "증빙-공유"),
          () => complete(secondId, 10000, " 증빙-공유 ", contender),
        );
        assert.equal(duplicate.error?.message, conflict);
        assert.equal((await refund(secondId)).status, "pending");
      },
    );

    await t.test(
      "탈퇴가 먼저 끝나거나 준비가 먼저 끝나도 장부를 찾는다",
      async () => {
        await browser.query("set role authenticated");
        const signIn = (client, id, local) =>
          client.query("select set_config('request.jwt.claim.sub', $1, $2)", [
            id,
            local,
          ]);
        for (const withdrawFirst of [true, false]) {
          const user = await member();
          const order = await charge(user, 10000);
          const id = randomUUID();
          const result = withdrawFirst
            ? await race(
                async () => {
                  await writer.query("set local role authenticated");
                  await signIn(writer, user, true);
                  await rpc(writer, "delete_own_account", []);
                },
                () => prepare(order, 10000, id, contender),
              )
            : await race(
                () => prepare(order, 10000, id),
                async () => {
                  await signIn(browser, user, false);
                  await rpc(browser, "delete_own_account", []);
                },
                browser,
              );
          assert.equal(result.error, undefined);
          assert.equal((await orderRow(order)).user_id, null);
          assert.deepEqual(await quote(order), money(0, 0, 0, 0));
          if (withdrawFirst) {
            assert.equal(
              (await complete(id, 10000, randomUUID())).replayed,
              false,
            );
          } else {
            assert.equal((await cancel(id)).restored_points, 10000);
            assert.deepEqual(await quote(order), money(10000, 10000, 0, 0));
            assert.equal((await prepare(order, 10000)).replayed, false);
          }
        }
      },
    );

    await t.test(
      "권한, 입력과 CHECK가 잘못된 상태 및 송금 증빙을 막는다",
      async () => {
        const user = await member();
        const pending = await create(user, 10000, 0);
        const order = await charge(user, 10000);
        const id = randomUUID();
        await pointError(quote(null), "POINT_INVALID_INPUT");
        await pointError(quote(pending.order_id), invalidState);
        await pointError(quote(randomUUID()), invalidState);
        await pointError(prepare(pending.order_id, 10000), invalidState);
        for (const actor of [null, user, randomUUID()]) {
          for (const op of [
            () => prepare(order, 10000, id, writer, actor),
            () => complete(id, 10000, "증빙", writer, actor),
            () => cancel(id, writer, actor),
          ]) {
            await assert.rejects(op(), {
              code: "42501",
              message: "POINT_ADMIN_REQUIRED",
            });
          }
        }
        await pointError(prepare(order, null), "POINT_INVALID_INPUT");
        await pointError(
          prepare(order, 10000, id, writer, admin, " \t "),
          "POINT_INVALID_INPUT",
        );
        await pointError(cancel(null), "POINT_INVALID_INPUT");
        await pointError(cancel(id), invalidState);
        await pointError(complete(id, 10000, "증빙"), invalidState);
        await prepare(order, 10000, id);
        for (const bank of [
          null,
          "",
          "  ",
          "\u3000",
          "가\n나",
          "가\r나",
          "가\u0085나",
          "가\u2028나",
          "가".repeat(121),
        ]) {
          await pointError(complete(id, 10000, bank), "POINT_INVALID_INPUT");
        }
        for (const update of [
          "status = 'completed', completed_by = requested_by, completed_at = updated_at",
          "status = 'completed', bank_reference = '증빙', completed_at = updated_at",
          "status = 'completed', bank_reference = '증빙', completed_by = requested_by",
          "status = 'cancelled'",
          "bank_reference = '증빙'",
        ]) {
          await assert.rejects(
            db.query(
              `update public.point_charge_refunds set ${update} where id = $1`,
              [id],
            ),
            { code: "23514" },
          );
        }
        for (const [refType, refId] of [
          [null, null],
          ["signup", null],
          ["reservation", order],
          ["point_charge", null],
        ]) {
          for (const type of ["refund", "refund_cancel"]) {
            await assert.rejects(
              db.query(
                `
            insert into public.point_transactions(account_id,type,paid_amount,free_amount,reason,ref_type,ref_id,request_key)
            select account_id,$2,1,0,'검수',$3,$4,gen_random_uuid()::text
            from public.point_transactions where ref_id = $1 and type = 'grant'
          `,
                [order, type, refType, refId],
              ),
              { code: "23514" },
            );
          }
        }
        for (const role of ["anon", "authenticated", "service_role"]) {
          await browser.query(`set role ${role}`);
          if (role !== "service_role") {
            for (const op of [
              () => quote(order, browser),
              () => prepare(order, 10000, id, browser),
              () => complete(id, 10000, "증빙", browser),
              () => cancel(id, browser),
              () => browser.query("select * from public.point_charge_refunds"),
            ]) {
              await assert.rejects(op(), { code: "42501" });
            }
          }
          for (const sql of [
            "insert into public.point_charge_refunds default values",
            "update public.point_charge_refunds set status = 'cancelled' where false",
            "delete from public.point_charge_refunds where false",
            "truncate public.point_charge_refunds",
          ]) {
            await assert.rejects(browser.query(sql), { code: "42501" });
          }
        }
        assert.equal((await refund(id)).status, "pending");
        assert.equal((await complete(id, 10000, "증")).replayed, false);
      },
    );

    await t.test(
      "기존 장부와 환불의 거래별·묶음별 증감이 모두 일치한다",
      async () => {
        const gaps = await db.query(`
        with moves as (
          select tl.lot_id, t.id as transaction_id, t.account_id, l.kind, tl.amount,
            case when t.type in ('grant','restore','refund_cancel') then tl.amount else -tl.amount end as delta
          from public.point_transaction_lots tl
          join public.point_transactions t on t.id = tl.transaction_id
          join public.point_lots l on l.id = tl.lot_id
        )
        select l.id from public.point_lots l left join moves m on m.lot_id = l.id
        group by l.id having l.remaining <> coalesce(sum(m.delta), 0)
          or bool_or(l.account_id <> m.account_id)
        union all
        select t.id from public.point_transactions t left join moves m on m.transaction_id = t.id
        group by t.id
        having t.paid_amount <> coalesce(sum(m.amount) filter (where m.kind = 'paid'), 0)
          or t.free_amount <> coalesce(sum(m.amount) filter (where m.kind = 'free'), 0)
      `);
        assert.deepEqual(gaps.rows, []);
        assert.deepEqual(
          (
            await db.query(`
        select r.id from public.point_charge_refunds r
        left join public.point_transactions d on d.request_key = 'point_charge_refund:' || r.id
        left join public.point_transactions c on c.request_key = 'point_charge_refund_cancel:' || r.id
        where d.id is null or d.type <> 'refund' or d.ref_type <> 'point_charge' or d.ref_id <> r.order_id
          or d.paid_amount <> r.paid_points or d.free_amount <> r.bonus_revoked
          or (r.status = 'cancelled') <> (c.id is not null)
          or (c.id is not null and (c.type <> 'refund_cancel' or c.ref_type <> 'point_charge' or c.ref_id <> r.order_id
            or c.paid_amount <> d.paid_amount or c.free_amount <> d.free_amount))
      `)
          ).rows,
          [],
        );
        await pointError(
          db.query(rollback),
          "POINT_CHARGE_REFUND_ROLLBACK_HAS_HISTORY",
        );
        await db.query("rollback");
      },
    );
  },
);
