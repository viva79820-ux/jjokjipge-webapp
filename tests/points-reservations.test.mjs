import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229140000_points_reservations.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replace(/\r\n/g, "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_reservations_preflight.sql");
const rollbackCheck = read(sqlTests, "points_reservations_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  ?.split("-- END ROLLBACK SQL")[0]
  .replace(/^-- ?/gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;
const createSql =
  "select * from public.create_point_reservation($1,$2,$3,$4,$5,$6,$7,$8,$9)";
const cancelSql = "select * from public.cancel_point_reservation($1,$2,$3)";
const first = async (client, sql, args) =>
  (await client.query(sql, args)).rows[0];
const pointError = (promise, message) =>
  assert.rejects(promise, { code: "P0001", message });

test("포인트 예약 사전 검사와 롤백 검사 파일이 마이그레이션과 연결된다", () => {
  assert.match(preflight, /POINTS_RESERVATIONS_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(
    rollbackCheck,
    /rollback to savepoint before_points_reservations;/,
  );
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINT_RESERVATIONS_ROLLBACK_HAS_HISTORY/);
});

test(
  "격리 PostgreSQL에서 예약·포인트 원자성과 기존 결제를 검증한다",
  {
    skip: canRunPostgres
      ? false
      : "SAJU_TEST_POSTGRES_BIN과 SAJU_TEST_PG_MODULE이 필요합니다.",
  },
  async (t) => {
    const { db, connect } = await startIsolatedPostgres(t);
    await db.query(supabaseBootstrap);
    await db.query("alter table auth.users add column email text");
    const prior = readdirSync(migrations)
      .filter((name) => name.endsWith(".sql") && name < filename)
      .sort();
    const preflightCode = async () => (await first(db, preflight)).result.code;
    assert.equal(
      await preflightCode(),
      "POINTS_RESERVATIONS_PREREQUISITE_FAILED",
    );
    for (const name of prior) {
      try {
        await db.query(read(migrations, name));
      } catch (cause) {
        throw new Error(`${name} 적용 실패`, { cause });
      }
    }
    t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);

    await db.query(`
      grant select, update on public.reservations to authenticated;
      alter default privileges in schema public, private grant execute on functions to anon, authenticated, service_role;
    `);
    const constraints = async () =>
      (
        await db.query(`
        select conname, pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'public.reservations'::regclass order by conname
      `)
      ).rows;
    const policy = () =>
      first(
        db,
        `
      select pg_get_expr(polqual, polrelid) as using, pg_get_expr(polwithcheck, polrelid) as with_check
      from pg_policy where polrelid = 'public.reservations'::regclass and polname = 'reservations_update_admin'
    `,
      );
    const withdrawalFunction = () =>
      first(
        db,
        "select pg_get_functiondef('private.delete_own_account()'::regprocedure) as def",
      );
    const before = await constraints();
    const beforePolicy = await policy();
    const beforeWithdrawal = await withdrawalFunction();
    assert.equal(await preflightCode(), "POINTS_RESERVATIONS_PREFLIGHT_OK");
    const smoke = await db.query(
      rollbackCheck.replace(include, () => migration),
    );
    assert.equal(
      smoke.at(-1).rows[0].result,
      "POINTS_RESERVATIONS_ROLLBACK_OK",
    );
    await db.query(migration);
    assert.equal(
      await preflightCode(),
      "POINTS_RESERVATIONS_OBJECT_ALREADY_EXISTS",
    );
    const unchangedConstraints = (rows) =>
      rows.filter(
        ({ conname }) =>
          ![
            "reservations_payment_method_check",
            "reservations_points_check",
          ].includes(conname),
      );
    assert.deepEqual(
      unchangedConstraints(await constraints()),
      unchangedConstraints(before),
    );
    assert.equal((await policy()).using, beforePolicy.using);
    await db.query(rollback);
    assert.equal(await preflightCode(), "POINTS_RESERVATIONS_PREFLIGHT_OK");
    assert.deepEqual(await constraints(), before);
    assert.deepEqual(await policy(), beforePolicy);
    assert.deepEqual(await withdrawalFunction(), beforeWithdrawal);
    await db.query(migration);

    const writer = await connect();
    const contender = await connect();
    const browser = await connect();
    const withdrawal = await connect();
    for (const client of [writer, contender, browser, withdrawal]) {
      await client.query("set statement_timeout = '12s'");
    }
    await writer.query("set role service_role");
    await contender.query("set role service_role");
    await withdrawal.query("set role authenticated");
    const member = async () => {
      const id = randomUUID();
      await db.query("insert into auth.users (id, email) values ($1,$2)", [
        id,
        `${id}@example.invalid`,
      ]);
      return id;
    };
    const adminId = await member();
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      adminId,
    ]);
    const counselorId = randomUUID();
    const otherCounselorId = randomUUID();
    const productId = randomUUID();
    const price = 100;
    const minutes = 30;
    await db.query(
      `
      insert into public.counselors (id,slug,name,field,fields,is_active) values
        ($1,'points-qa','검수 상담사','saju',array['saju'],true),
        ($2,'points-other','다른 상담사','saju',array['saju'],true)
    `,
      [counselorId, otherCounselorId],
    );
    await db.query(
      `
      insert into public.consult_products (id,counselor_id,name,minutes,price,is_active)
      values ($1,$2,'검수 상품',$3,$4,true)
    `,
      [productId, counselorId, minutes, price],
    );
    const grant = (id, kind, amount) =>
      first(
        writer,
        "select public.grant_points($1,$2,$3,now()+interval '10 days','검수',$4,$5,$6,$7)",
        [
          id,
          kind,
          amount,
          randomUUID(),
          adminId,
          kind === "paid" ? "point_charge" : null,
          kind === "paid" ? randomUUID() : null,
        ],
      );
    const fundedMember = async (free = price) => {
      const id = await member();
      await grant(id, "free", free);
      return id;
    };
    let slot = 0;
    const booking = (id) => [
      randomUUID(),
      id,
      counselorId,
      productId,
      price,
      new Date(Date.now() + 86_400_000 + ++slot * 3_600_000),
      "검수 예약자",
      "010-0000-0000",
      "reservation@example.invalid",
    ];
    const cancel = (id, client = writer) =>
      first(client, cancelSql, [id, adminId, "일정 변경"]);
    const create = (args, client = writer) => first(client, createSql, args);
    const balance = (id) =>
      first(
        writer,
        "select paid_balance, free_balance from public.get_point_summary($1)",
        [id],
      );
    const reservation = (id) =>
      first(db, "select * from public.reservations where id = $1", [id]);
    const ledger = async (id) =>
      (
        await db.query(
          `
        select id, type, paid_amount, free_amount, reason, request_key, source_transaction_id, created_by
        from public.point_transactions where ref_type = 'reservation' and ref_id = $1
        order by type desc
      `,
          [id],
        )
      ).rows;
    const adminBrowser = async (id = adminId) => {
      await browser.query("set role authenticated");
      await browser.query(
        "select set_config('request.jwt.claim.sub', $1, false)",
        [id],
      );
    };
    const runWithdrawal = (id) => async () => {
      await withdrawal.query(
        "select set_config('request.jwt.claim.sub', $1, false)",
        [id],
      );
      return withdrawal.query("select public.delete_own_account()");
    };
    async function assertBlocked(waiter, holder) {
      const deadline = Date.now() + 5_000;
      do {
        const row = await first(
          db,
          "select $2::integer = any(pg_blocking_pids($1)) as waiting",
          [waiter.processID, holder.processID],
        );
        if (row.waiting) return;
        await delay(20);
      } while (Date.now() < deadline);
      assert.fail("두 PostgreSQL 세션 사이의 잠금 대기를 관측하지 못했습니다.");
    }
    async function race(holder, waiter, start, wait) {
      await holder.query("begin");
      try {
        const winner = await start();
        const pending = wait().then(
          (value) => ({ value }),
          (error) => ({ error }),
        );
        await assertBlocked(waiter, holder);
        await holder.query("commit");
        return { winner, ...(await pending) };
      } finally {
        // 실패해도 열린 트랜잭션을 다음 검수에 남기지 않는다.
        await holder.query("rollback");
      }
    }

    await t.test("브라우저 역할은 두 RPC를 실행할 수 없다", async () => {
      for (const role of ["anon", "authenticated"]) {
        await browser.query(`set role ${role}`);
        await assert.rejects(create(booking(adminId), browser), {
          code: "42501",
        });
        await assert.rejects(cancel(randomUUID(), browser), { code: "42501" });
      }
    });

    await t.test(
      "결제·재요청·전액 취소가 각각 한 번만 기록되고 시간을 다시 쓸 수 있다",
      async () => {
        const id = await fundedMember(70);
        await grant(id, "paid", 150);
        const args = booking(id);
        const [key, , , , , startsAt] = args;
        const created = await create(args);
        assert.equal(created.reservation_id, key);
        assert.match(created.reservation_no, /^R-\d{8}-\d{4,}$/);
        assert.equal(created.replayed, false);
        const row = await reservation(key);
        assert.equal(row.status, "confirmed");
        assert.equal(row.product_name, "검수 상품");
        assert.equal(row.minutes, minutes);
        assert.equal(row.price, price);
        assert.equal(row.payment_method, "points");
        assert.equal(row.depositor_name, null);
        assert.deepEqual(row.confirmed_at, created.confirmed_at);
        assert.equal(row.ends_at - startsAt, minutes * 60_000);
        assert.equal(row.kcp_refunded_amount, 0);
        for (const field of [
          "kcp_order_no",
          "kcp_tno",
          "kcp_approval_started_at",
          "kcp_hold_until",
          "kcp_cancel_receipt",
        ]) {
          assert.equal(row[field], null);
        }
        assert.deepEqual(await balance(id), {
          paid_balance: 120,
          free_balance: 0,
        });
        const [spend] = await ledger(key);
        assert.equal(spend.request_key, `reservation:${key}`);
        assert.equal(spend.type, "spend");
        assert.equal(spend.free_amount, 70);
        assert.equal(spend.paid_amount, 30);

        await db.query(
          "update public.consult_products set is_active = false where id = $1",
          [productId],
        );
        assert.deepEqual(await create(args), { ...created, replayed: true });
        await db.query(
          "update public.consult_products set is_active = true where id = $1",
          [productId],
        );
        const other = await fundedMember();
        for (const [index, value] of [
          [1, other],
          [2, otherCounselorId],
          [3, randomUUID()],
          [4, price + 1],
          [5, new Date(+startsAt + 1_000)],
          [6, "다른 이름"],
          [7, "010-0000-0001"],
          [8, null],
        ]) {
          const changed = args.with(index, value);
          await pointError(create(changed), "POINT_REQUEST_CONFLICT");
        }
        const overlap = args.with(0, randomUUID());
        await assert.rejects(create(overlap), { code: "23P01" });
        assert.equal(await reservation(overlap[0]), undefined);
        assert.deepEqual(await ledger(overlap[0]), []);
        assert.deepEqual(await balance(id), {
          paid_balance: 120,
          free_balance: 0,
        });

        const refunded = await cancel(key);
        assert.deepEqual(refunded, {
          reservation_id: key,
          restored_amount: price,
          replayed: false,
        });
        assert.deepEqual(await cancel(key), { ...refunded, replayed: true });
        assert.deepEqual(await create(args), { ...created, replayed: true });
        const cancelled = await reservation(key);
        assert.equal(cancelled.status, "cancelled");
        assert.equal(cancelled.cancel_reason, "일정 변경");
        assert.ok(cancelled.cancelled_at);
        assert.deepEqual(cancelled.confirmed_at, created.confirmed_at);
        assert.deepEqual(await balance(id), {
          paid_balance: 150,
          free_balance: 70,
        });
        const [, restore] = await ledger(key);
        assert.equal(restore.type, "restore");
        assert.equal(restore.request_key, `reservation_refund:${key}`);
        assert.equal(restore.source_transaction_id, spend.id);
        assert.equal(restore.created_by, adminId);
        assert.equal(restore.reason, "전화상담 예약 취소");
        assert.equal(restore.paid_amount, 30);
        assert.equal(restore.free_amount, 70);
        assert.equal((await ledger(key)).length, 2);

        // 운영용 주석 SQL도 취소 이력이 있으면 되돌리지 않는다.
        await pointError(
          db.query(rollback),
          "POINT_RESERVATIONS_ROLLBACK_HAS_HISTORY",
        );
        await db.query("rollback");
        assert.equal(
          await preflightCode(),
          "POINTS_RESERVATIONS_OBJECT_ALREADY_EXISTS",
        );
        assert.equal((await reservation(key)).status, "cancelled");
        assert.equal((await create(overlap)).replayed, false);
      },
    );

    await t.test(
      "잔액 부족과 잘못된 상품·가격·시각은 예약과 차감을 남기지 않는다",
      async () => {
        const noAccount = booking(await member());
        const low = booking(await fundedMember(price - 1));
        const args = booking(await fundedMember());
        await pointError(create(noAccount), "POINT_BALANCE_INSUFFICIENT");
        await pointError(create(low), "POINT_BALANCE_INSUFFICIENT");
        await pointError(
          create(args.with(4, price + 1)),
          "POINT_PRICE_CHANGED",
        );
        for (const invalid of [
          null,
          new Date(Date.now() - 3_600_000),
          "infinity",
        ]) {
          await pointError(
            create(args.with(5, invalid)),
            "POINT_INVALID_INPUT",
          );
        }
        await pointError(
          create(args.with(2, otherCounselorId)),
          "POINT_PRODUCT_UNAVAILABLE",
        );
        await pointError(
          create(args.with(3, randomUUID())),
          "POINT_PRODUCT_UNAVAILABLE",
        );
        for (const [turnOff, restore] of [
          [
            "update public.consult_products set is_active = false where id = $1",
            "update public.consult_products set is_active = true where id = $1",
          ],
          [
            "update public.counselors set is_active = false where id = $1",
            "update public.counselors set is_active = true where id = $1",
          ],
          [
            "update public.counselors set approval_status = 'pending' where id = $1",
            "update public.counselors set approval_status = 'approved' where id = $1",
          ],
        ]) {
          const fixture = turnOff.includes("consult_products")
            ? productId
            : counselorId;
          await db.query(turnOff, [fixture]);
          await pointError(create(args), "POINT_PRODUCT_UNAVAILABLE");
          await db.query(restore, [fixture]);
        }
        for (const [key] of [noAccount, low, args]) {
          assert.equal(await reservation(key), undefined);
          assert.deepEqual(await ledger(key), []);
        }
        assert.equal((await balance(low[1])).free_balance, price - 1);
        assert.equal((await balance(args[1])).free_balance, price);
      },
    );

    await t.test(
      "동시 결제는 한 번만 차감하고, 두 회원이 같은 시간을 확보하지 못한다",
      async () => {
        const id = await fundedMember(price * 2);
        const args = booking(id);
        const retry = await race(
          writer,
          contender,
          () => create(args),
          () => create(args, contender),
        );
        assert.equal(retry.winner.replayed, false);
        assert.deepEqual(retry.value, { ...retry.winner, replayed: true });
        const last = booking(id);
        const tooMuch = booking(id);
        const simultaneous = await race(
          writer,
          contender,
          () => create(last),
          () => create(tooMuch, contender),
        );
        assert.equal(simultaneous.error?.message, "POINT_BALANCE_INSUFFICIENT");
        assert.equal(await reservation(tooMuch[0]), undefined);
        assert.equal((await balance(id)).free_balance, 0);
        assert.equal((await ledger(args[0])).length, 1);

        const firstMember = booking(await fundedMember());
        const secondMember = booking(await fundedMember()).with(
          5,
          firstMember[5],
        );
        const sameTime = await race(
          writer,
          contender,
          () => create(firstMember),
          () => create(secondMember, contender),
        );
        assert.equal(sameTime.error?.code, "23P01");
        assert.equal(await reservation(secondMember[0]), undefined);
        assert.deepEqual(await ledger(secondMember[0]), []);
        assert.equal((await balance(secondMember[1])).free_balance, price);

        const keyOwner = booking(await fundedMember());
        const sameKey = booking(await fundedMember())
          .with(0, keyOwner[0])
          .with(5, keyOwner[5]);
        const sameId = await race(
          writer,
          contender,
          () => create(keyOwner),
          () => create(sameKey, contender),
        );
        assert.equal(sameId.error?.message, "POINT_REQUEST_CONFLICT");
        assert.equal((await reservation(keyOwner[0])).user_id, keyOwner[1]);
        assert.equal((await balance(sameKey[1])).free_balance, price);
      },
    );

    await t.test(
      "동시 취소·취소 오류·관리자 완료를 직렬 처리한다",
      async () => {
        const args = booking(await fundedMember());
        await create(args);
        const id = args[0];
        await assert.rejects(first(writer, cancelSql, [id, args[1], "사유"]), {
          code: "42501",
          message: "POINT_ADMIN_REQUIRED",
        });
        for (const reason of [null, " \t\n", "가".repeat(501)]) {
          await pointError(
            first(writer, cancelSql, [id, adminId, reason]),
            "POINT_INVALID_INPUT",
          );
        }

        // 복원이 끝난 뒤 예약 저장이 실패해도 복원 내역과 잔액이 남지 않는다.
        await db.query(`
        create function private.test_reject_point_cancel() returns trigger language plpgsql as $$
        begin
          raise exception 'TEST_CANCEL_UPDATE_FAILED';
        end;
        $$;
        create trigger test_reject_point_cancel before update on public.reservations
          for each row when (new.status = 'cancelled')
          execute function private.test_reject_point_cancel();
      `);
        try {
          await pointError(cancel(id), "TEST_CANCEL_UPDATE_FAILED");
          assert.equal((await reservation(id)).status, "confirmed");
          assert.equal((await ledger(id)).length, 1);
          assert.equal((await balance(args[1])).free_balance, 0);
        } finally {
          await db.query(`
          drop trigger test_reject_point_cancel on public.reservations;
          drop function private.test_reject_point_cancel();
        `);
        }
        const longestReason = "가".repeat(500);
        const refund = await race(
          writer,
          contender,
          () => first(writer, cancelSql, [id, adminId, longestReason]),
          () => cancel(id, contender),
        );
        assert.deepEqual(refund.winner, {
          reservation_id: id,
          restored_amount: price,
          replayed: false,
        });
        assert.deepEqual(refund.value, { ...refund.winner, replayed: true });
        assert.equal((await reservation(id)).cancel_reason, longestReason);
        assert.equal((await ledger(id)).length, 2);
        assert.equal((await balance(args[1])).free_balance, price);

        const { reservation_id: completed } = await create(
          booking(await fundedMember()),
        );
        await adminBrowser();
        await assert.rejects(
          browser.query(
            "update public.reservations set status = 'cancelled' where id = $1",
            [completed],
          ),
          {
            code: "42501",
            message: /row-level security/,
          },
        );
        await assert.rejects(
          browser.query(
            `
        update public.reservations set payment_method = 'bank_transfer', status = 'cancelled' where id = $1
      `,
            [completed],
          ),
          { code: "42501" },
        );
        await assert.rejects(
          browser.query(
            "update public.reservations set status = 'confirmed' where id = $1",
            [id],
          ),
          { code: "42501" },
        );
        const completion = await race(
          browser,
          contender,
          () =>
            browser.query(
              "update public.reservations set status = 'completed', completed_at = now() where id = $1",
              [completed],
            ),
          () => cancel(completed, contender),
        );
        assert.equal(completion.winner.rowCount, 1);
        assert.equal(
          completion.error?.message,
          "POINT_RESERVATION_INVALID_STATE",
        );
        assert.equal((await reservation(completed)).status, "completed");
        await pointError(cancel(completed), "POINT_RESERVATION_INVALID_STATE");
        assert.equal((await ledger(completed)).length, 1);
      },
    );

    await t.test(
      "결제·탈퇴·취소가 회원을 먼저 잠그고, 탈퇴 뒤에도 원장을 복구한다",
      async () => {
        const args = booking(await fundedMember());
        const [id, user] = args;
        await create(args);
        const deleted = await race(
          withdrawal,
          contender,
          runWithdrawal(user),
          () => cancel(id, contender),
        );
        assert.deepEqual(deleted.value, {
          reservation_id: id,
          restored_amount: price,
          replayed: false,
        });
        assert.equal((await reservation(id)).user_id, null);
        const detached = await first(
          db,
          `
        select a.user_id, l.remaining from public.point_transactions t
        join public.point_accounts a on a.id = t.account_id
        join public.point_transaction_lots tl on tl.transaction_id = t.id
        join public.point_lots l on l.id = tl.lot_id
        where t.ref_id = $1 and t.type = 'restore'
      `,
          [id],
        );
        assert.deepEqual(detached, { user_id: null, remaining: price });

        const newBooking = booking(await fundedMember());
        const createdDuringWithdrawal = await race(
          writer,
          withdrawal,
          () => create(newBooking),
          runWithdrawal(newBooking[1]),
        );
        assert.ifError(createdDuringWithdrawal.error);
        assert.equal(createdDuringWithdrawal.winner.replayed, false);
        assert.equal((await reservation(newBooking[0])).user_id, null);
        assert.equal((await cancel(newBooking[0])).restored_amount, price);

        const otherArgs = booking(await fundedMember());
        await create(otherArgs);
        const [other, otherUser] = otherArgs;
        const blocker = await connect();
        await blocker.query("set statement_timeout = '12s'");
        await blocker.query("begin");
        await withdrawal.query("begin");
        try {
          await blocker.query(
            "select 1 from auth.users where id = $1 for key share",
            [otherUser],
          );
          const withdrawing = runWithdrawal(otherUser)().then(
            () => null,
            (error) => error,
          );
          await assertBlocked(withdrawal, blocker);
          // 기존 순서대로 탈퇴가 예약부터 잡았다면 여기서 서로 기다리게 된다.
          await blocker.query("set local role service_role");
          assert.equal((await cancel(other, blocker)).replayed, false);
          await blocker.query("commit");
          assert.equal(await withdrawing, null);
          await withdrawal.query("commit");
        } finally {
          await blocker.query("rollback");
          await withdrawal.query("rollback");
        }
        assert.equal((await reservation(other)).user_id, null);
        assert.equal((await ledger(other)).length, 2);
      },
    );

    await t.test(
      "직접 저장의 포인트 CHECK와 기존 무통장·카드 상태 변경이 유지된다",
      async () => {
        await adminBrowser();
        const startsAt = booking(adminId)[5];
        const insert = (
          id,
          method,
          status,
          confirmedAt,
          depositor,
          start = startsAt,
        ) =>
          db.query(
            `
          insert into public.reservations (
            id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
            customer_name, customer_phone, customer_email, payment_method, status, confirmed_at, depositor_name,
            kcp_order_no, kcp_hold_until
          ) values (
            $1,$2,$3,'검수 상품',30,100,$4,$4::timestamptz+interval '30 minutes',
            '검수','010-0000-0000','check@example.invalid',$5,$6,$7,$8,
            case when $5 in ('kcp_test','kcp_live') then 'b' || replace($1::uuid::text,'-','') end,
            case when $5 in ('kcp_test','kcp_live') then now()+interval '20 minutes' end
          )
        `,
            [
              id,
              counselorId,
              productId,
              start,
              method,
              status,
              confirmedAt,
              depositor,
            ],
          );
        for (const [status, confirmed, depositor] of [
          ["pending_payment", new Date(), null],
          ["confirmed", null, null],
          ["confirmed", new Date(), "입금자"],
        ]) {
          await assert.rejects(
            insert(randomUUID(), "points", status, confirmed, depositor),
            {
              code: "23514",
              constraint: "reservations_points_check",
            },
          );
        }
        for (const method of [
          "bank_transfer",
          "card",
          "kcp_test",
          "kcp_live",
        ]) {
          const id = randomUUID();
          const kcp = method.startsWith("kcp_");
          await insert(
            id,
            method,
            "pending_payment",
            null,
            method === "bank_transfer" ? "입금자" : null,
          );
          await pointError(cancel(id), "POINT_RESERVATION_INVALID_STATE");
          const confirmed = await browser.query(
            `
          update public.reservations set status = 'confirmed', confirmed_at = now(),
            kcp_hold_until = null, kcp_tno = $2 where id = $1
        `,
            [id, kcp ? randomUUID() : null],
          );
          assert.equal(confirmed.rowCount, 1);
          const cancelled = await browser.query(
            `
          update public.reservations set status = 'cancelled', cancelled_at = now(),
            kcp_refunded_amount = $2 where id = $1
        `,
            [id, kcp ? price : 0],
          );
          assert.equal(cancelled.rowCount, 1);
          assert.equal((await reservation(id)).status, "cancelled");
        }
      },
    );
  },
);
