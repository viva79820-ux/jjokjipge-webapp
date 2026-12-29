import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229120000_points_ledger.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, filename) =>
  readFileSync(new URL(filename, dir), "utf8").replace(/\r\n/g, "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "points_ledger_preflight.sql");
const rollbackCheck = read(sqlTests, "points_ledger_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  ?.split("-- END ROLLBACK SQL")[0]
  .replace(/^-- /gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;

const calls = {
  grant: "select public.grant_points($1,$2,$3,$4,$5,$6,$7,$8,$9) as id",
  spend: "select public.spend_points($1,$2,$3,$4,$5) as id",
  restore: "select public.restore_points($1,$2,$3,$4,$5) as id",
  revoke: "select public.revoke_points($1,$2,$3,$4,$5) as id",
  summary: "select * from public.get_point_summary($1)",
  expire: "select public.expire_points($1) as count",
  find: "select * from public.find_point_member($1)",
};
const emptySummary = {
  paid_balance: 0,
  free_balance: 0,
  expiring_amount: 0,
  next_expires_at: null,
};
const first = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];
const pointError = (promise, message) =>
  assert.rejects(promise, { code: "P0001", message });
const inDays = (days) => new Date(Date.now() + days * 86_400_000);

test("포인트 장부 사전 검사와 롤백 검사가 같은 마이그레이션을 참조한다", () => {
  assert.match(preflight, /POINTS_LEDGER_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollbackCheck, /rollback to savepoint before_points_ledger;/);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINT_LEDGER_ROLLBACK_HAS_HISTORY/);
});

test(
  "격리 PostgreSQL에서 포인트 장부를 검증한다",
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
    for (const name of prior) {
      try {
        await db.query(read(migrations, name));
      } catch (cause) {
        throw new Error(`${name} 적용 실패`, { cause });
      }
    }
    t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);

    await db.query(`
      alter default privileges in schema public grant all on tables to public, anon, authenticated, service_role;
      alter default privileges in schema public, private grant execute on functions to anon, authenticated, service_role;
    `);
    const preflightCode = async () => (await first(db, preflight)).result.code;
    assert.equal(await preflightCode(), "POINTS_LEDGER_PREFLIGHT_OK");
    // psql의 파일 포함 지시를 pg 클라이언트에서도 그대로 실행한다.
    const smoke = await db.query(
      rollbackCheck.replace(include, () => migration),
    );
    assert.equal(smoke.at(-1).rows[0].result, "POINTS_LEDGER_ROLLBACK_OK");
    assert.equal(await preflightCode(), "POINTS_LEDGER_PREFLIGHT_OK");
    await db.query(migration);
    assert.equal(await preflightCode(), "POINTS_LEDGER_OBJECT_ALREADY_EXISTS");
    await db.query(rollback);
    assert.equal(await preflightCode(), "POINTS_LEDGER_PREFLIGHT_OK");
    await db.query(migration);

    const writer = await connect();
    const contender = await connect();
    const withdrawal = await connect();
    for (const client of [writer, contender, withdrawal]) {
      await client.query("set statement_timeout = '15s'");
    }
    await writer.query("set role service_role");
    await contender.query("set role service_role");
    await withdrawal.query("set role authenticated");
    const adminId = randomUUID();
    await db.query("insert into auth.users (id) values ($1)", [adminId]);
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      adminId,
    ]);

    async function member(email = `${randomUUID()}@example.invalid`) {
      const id = randomUUID();
      await db.query(
        `insert into auth.users (id, email, raw_user_meta_data)
         values ($1, $2, '{"name":"검수 회원"}')`,
        [id, email],
      );
      return id;
    }

    const grantArgs = (
      userId,
      kind,
      amount,
      expires,
      key = randomUUID(),
      refType = kind === "paid" ? "point_charge" : null,
      refId = refType === "point_charge" ? randomUUID() : null,
    ) => [userId, kind, amount, expires, "지급", key, adminId, refType, refId];
    const grant = async (args) => (await first(writer, calls.grant, args)).id;
    const spendArgs = (id, amount, key = randomUUID()) => [
      id,
      amount,
      "reservation",
      randomUUID(),
      key,
    ];
    const summary = (id) => first(writer, calls.summary, [id]);
    const allocation = async (id) =>
      (
        await writer.query(
          `select lot_id, source_lot_id, amount from public.point_transaction_lots
           where transaction_id = $1`,
          [id],
        )
      ).rows;
    const singleLot = async (id) => {
      const rows = await allocation(id);
      assert.equal(rows.length, 1);
      return rows[0].lot_id;
    };
    const allocationAmounts = async (id) =>
      Object.fromEntries(
        (await allocation(id)).map((r) => [r.lot_id, r.amount]),
      );
    const txAmounts = (id) =>
      first(
        writer,
        "select paid_amount, free_amount from public.point_transactions where id = $1",
        [id],
      );
    const accountHistory = async (id) =>
      (
        await db.query(
          `select t.*, (
             select jsonb_agg(to_jsonb(tl) order by tl.lot_id)
             from public.point_transaction_lots tl where tl.transaction_id = t.id
           ) as lots
           from public.point_transactions t where account_id = $1 order by t.id`,
          [id],
        )
      ).rows;

    async function assertBlocked(blocked, blocker) {
      const deadline = Date.now() + 5_000;
      do {
        const row = await first(
          db,
          "select $2::integer = any(pg_blocking_pids($1)) as waiting",
          [blocked.processID, blocker.processID],
        );
        if (row.waiting) return;
        await delay(25);
      } while (Date.now() < deadline);
      assert.fail("두 PostgreSQL 세션 사이의 잠금 대기를 관측하지 못했습니다.");
    }

    async function startWithdrawal(id) {
      await withdrawal.query("begin");
      await first(
        withdrawal,
        "select set_config('request.jwt.claim.sub', $1, true)",
        [id],
      );
    }

    await t.test(
      "일곱 RPC와 네 표는 서비스 역할의 최소 권한만 허용한다",
      async () => {
        const serviceTables = [
          "point_accounts",
          "point_lots",
          "point_transactions",
          "point_transaction_lots",
        ];
        const browser = await connect();
        for (const role of ["anon", "authenticated"]) {
          await browser.query(`set role ${role}`);
          for (const sql of Object.values(calls)) {
            const args = Array.from({
              length: Number(sql.match(/\$(\d+)\)/)[1]),
            });
            await assert.rejects(browser.query(sql, args), { code: "42501" });
          }
          for (const table of serviceTables) {
            await assert.rejects(
              browser.query(`select * from public.${table}`),
              {
                code: "42501",
              },
            );
          }
        }
        for (const table of serviceTables) {
          await writer.query(`select * from public.${table}`);
          await assert.rejects(writer.query(`delete from public.${table}`), {
            code: "42501",
          });
        }
        for (const name of [
          "lock_point_account",
          "point_existing_request",
          "check_point_credit",
          "take_points",
        ]) {
          const row = await first(
            db,
            `select has_function_privilege('service_role', p.oid, 'execute') as allowed
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' and p.proname = $1`,
            [name],
          );
          assert.deepEqual(row, { allowed: false });
        }
      },
    );

    await t.test("회원 이메일은 대소문자와 양끝 공백만 무시한다", async () => {
      const email = "  Point.Member@Example.invalid  ";
      const id = await member(email);
      await member("xpoint.member@example.invalid");
      const { rows } = await writer.query(calls.find, [
        "\tpoint.member@EXAMPLE.INVALID \n",
      ]);
      assert.deepEqual(rows, [{ user_id: id, name: "검수 회원", email }]);
      for (const value of [
        "%point.member@example.invalid",
        "point.member",
        "",
        null,
      ]) {
        assert.equal((await writer.query(calls.find, [value])).rowCount, 0);
      }
      assert.deepEqual(await summary(id), emptySummary);
    });

    await t.test(
      "입력 제약, 지급 재요청, 예약별 후기 중복 지급 방지",
      async () => {
        const id = await member();
        const end = inDays(10);
        const valid = grantArgs(id, "free", 30, end);
        for (const [index, invalid] of [
          [0, null],
          [1, null],
          [1, "coin"],
          [2, null],
          [2, 0],
          [2, 1_000_001],
          [3, null],
          [3, inDays(-1)],
          [3, "infinity"],
          [4, " \t\n"],
          [5, null],
          [5, "  "],
          [5, "expire:manual"],
          [7, "unknown"],
          [7, "review"],
          [8, randomUUID()],
        ]) {
          const args = [...valid];
          args[index] = invalid;
          await pointError(
            writer.query(calls.grant, args),
            "POINT_INVALID_INPUT",
          );
        }
        assert.deepEqual(await summary(id), emptySummary);
        assert.equal(
          (
            await writer.query(
              "select id from public.point_accounts where user_id = $1",
              [id],
            )
          ).rowCount,
          0,
        );
        await pointError(
          writer.query(
            calls.grant,
            grantArgs(id, "paid", 2, end, randomUUID(), null),
          ),
          "POINT_INVALID_INPUT",
        );
        await pointError(
          writer.query(calls.grant, grantArgs(randomUUID(), "free", 30, end)),
          "POINT_MEMBER_NOT_FOUND",
        );
        await pointError(
          writer.query(calls.expire, [0]),
          "POINT_INVALID_INPUT",
        );
        await pointError(
          writer.query(calls.restore, [
            randomUUID(),
            1,
            "되돌림",
            randomUUID(),
            null,
          ]),
          "POINT_SPEND_NOT_FOUND",
        );

        const firstId = await grant(valid);
        assert.equal(await grant(valid), firstId);
        const beforeRetry = await summary(id);
        const laterExpiry = [...valid];
        laterExpiry[3] = inDays(11);
        assert.equal(await grant(laterExpiry), firstId);
        assert.deepEqual(await summary(id), beforeRetry);
        for (const [index, different] of [
          [1, "paid"],
          [2, 31],
          [4, "다른 사유"],
          [6, null],
          [7, "signup"],
          [8, randomUUID()],
        ]) {
          const args = [...valid];
          args[index] = different;
          await pointError(
            writer.query(calls.grant, args),
            "POINT_REQUEST_CONFLICT",
          );
        }
        const invalidSpend = spendArgs(id, 1);
        invalidSpend[2] = "shop_order";
        await pointError(
          writer.query(calls.spend, invalidSpend),
          "POINT_INVALID_INPUT",
        );
        const reservationId = randomUUID();
        const review = grantArgs(
          id,
          "free",
          15,
          end,
          `review:${reservationId}`,
          "review",
          reservationId,
        );
        const reviewTx = await grant(review);
        assert.equal(await grant(review), reviewTx);
        await pointError(
          writer.query(
            calls.grant,
            grantArgs(
              await member(),
              "free",
              15,
              end,
              randomUUID(),
              "review",
              reservationId,
            ),
          ),
          "POINT_REQUEST_CONFLICT",
        );
        assert.deepEqual(await summary(id), {
          ...emptySummary,
          free_balance: 45,
          expiring_amount: 45,
          next_expires_at: end,
        });

        await assert.rejects(
          db.query(
            `insert into public.point_transactions (account_id,type,paid_amount,free_amount,reason,request_key)
           select id,'grant',5,0,'검수',gen_random_uuid()::text from public.point_accounts where user_id = $1`,
            [id],
          ),
          { code: "23514" },
        );
      },
    );

    await t.test(
      "가입 지급과 충전별 충전 포인트·보너스 지급은 요청 키를 바꿔도 중복되지 않는다",
      async () => {
        const id = await member();
        const end = inDays(10);
        const chargeId = randomUUID();
        for (const args of [
          grantArgs(id, "free", 20, end, randomUUID(), "signup"),
          grantArgs(
            id,
            "paid",
            100,
            end,
            randomUUID(),
            "point_charge",
            chargeId,
          ),
          grantArgs(
            id,
            "free",
            10,
            end,
            randomUUID(),
            "point_charge",
            chargeId,
          ),
        ]) {
          await grant(args);
          const beforeDuplicate = await summary(id);
          const duplicate = [...args];
          duplicate[5] = randomUUID();
          await pointError(
            writer.query(calls.grant, duplicate),
            "POINT_REQUEST_CONFLICT",
          );
          assert.deepEqual(await summary(id), beforeDuplicate);
        }
        assert.deepEqual(await summary(id), {
          ...emptySummary,
          paid_balance: 100,
          free_balance: 30,
          expiring_amount: 130,
          next_expires_at: end,
        });
      },
    );

    await t.test(
      "무료 우선·충전 선입 순서, 일부 복원과 회수, 부족 시 원자성",
      async () => {
        const id = await member();
        const soon = inDays(3);
        const paidNewExpiry = inDays(5);
        const paidOld = await singleLot(
          await grant(grantArgs(id, "paid", 50, inDays(45))),
        );
        const paidNew = await singleLot(
          await grant(grantArgs(id, "paid", 70, paidNewExpiry)),
        );
        const freeLate = await singleLot(
          await grant(grantArgs(id, "free", 40, inDays(15))),
        );
        const freeEarly = await singleLot(
          await grant(grantArgs(id, "free", 30, soon)),
        );
        const before = {
          paid_balance: 120,
          free_balance: 70,
          expiring_amount: 140,
          next_expires_at: soon,
        };
        assert.deepEqual(await summary(id), before);
        const small = (await first(writer, calls.spend, spendArgs(id, 20))).id;
        assert.deepEqual(await allocationAmounts(small), { [freeEarly]: 20 });
        await first(writer, calls.restore, [
          small,
          20,
          "복원",
          randomUUID(),
          null,
        ]);
        assert.deepEqual(await summary(id), before);
        const tooMuch = spendArgs(id, 191);
        await pointError(
          writer.query(calls.spend, tooMuch),
          "POINT_BALANCE_INSUFFICIENT",
        );
        assert.deepEqual(await summary(id), before);
        assert.equal(
          (
            await writer.query(
              "select id from public.point_transactions where request_key = $1",
              [tooMuch[4]],
            )
          ).rowCount,
          0,
        );

        const args = spendArgs(id, 130);
        const spendId = (await first(writer, calls.spend, args)).id;
        assert.equal((await first(writer, calls.spend, args)).id, spendId);
        await pointError(
          writer.query(calls.spend, [id, 129, ...args.slice(2)]),
          "POINT_REQUEST_CONFLICT",
        );
        assert.deepEqual(await txAmounts(spendId), {
          paid_amount: 60,
          free_amount: 70,
        });
        assert.deepEqual(await allocationAmounts(spendId), {
          [freeEarly]: 30,
          [freeLate]: 40,
          [paidOld]: 50,
          [paidNew]: 10,
        });

        const firstRestore = [spendId, 25, "일부 복원", randomUUID(), adminId];
        const restored = (await first(writer, calls.restore, firstRestore)).id;
        assert.equal(
          (await first(writer, calls.restore, firstRestore)).id,
          restored,
        );
        await pointError(
          writer.query(calls.restore, [spendId, 26, ...firstRestore.slice(2)]),
          "POINT_REQUEST_CONFLICT",
        );
        assert.deepEqual(await allocationAmounts(restored), {
          [paidNew]: 10,
          [paidOld]: 15,
        });
        const second = (
          await first(writer, calls.restore, [
            spendId,
            45,
            "복원",
            randomUUID(),
            adminId,
          ])
        ).id;
        assert.deepEqual(await allocationAmounts(second), {
          [paidOld]: 35,
          [freeLate]: 10,
        });
        await pointError(
          writer.query(calls.restore, [
            spendId,
            61,
            "초과 복원",
            randomUUID(),
            null,
          ]),
          "POINT_RESTORE_EXCEEDED",
        );
        assert.deepEqual(await summary(id), {
          paid_balance: 120,
          free_balance: 10,
          expiring_amount: 80,
          next_expires_at: paidNewExpiry,
        });

        const newFree = await singleLot(
          await grant(grantArgs(id, "free", 5, inDays(1))),
        );
        await pointError(
          writer.query(calls.revoke, [id, 16, "회수", randomUUID(), adminId]),
          "POINT_BALANCE_INSUFFICIENT",
        );
        const revokeArgs = [id, 8, "회수", randomUUID(), adminId];
        const revokeId = (await first(writer, calls.revoke, revokeArgs)).id;
        assert.equal(
          (await first(writer, calls.revoke, revokeArgs)).id,
          revokeId,
        );
        assert.deepEqual(await allocationAmounts(revokeId), {
          [newFree]: 5,
          [freeLate]: 3,
        });
        assert.deepEqual(await txAmounts(revokeId), {
          paid_amount: 0,
          free_amount: 8,
        });
      },
    );

    await t.test(
      "만료 처리와 만료 묶음별 새 복원 묶음의 원본 추적",
      async () => {
        const id = await member();
        const early = await singleLot(
          await grant(grantArgs(id, "free", 15, inDays(2))),
        );
        const late = await singleLot(
          await grant(grantArgs(id, "free", 40, inDays(4))),
        );
        const paid = await singleLot(
          await grant(grantArgs(id, "paid", 45, inDays(6))),
        );
        const spendId = (await first(writer, calls.spend, spendArgs(id, 70)))
          .id;
        // 기다리지 않고 만료 경계를 넘긴다. 최초 소비 순서는 그대로 둔다.
        await db.query(
          `update public.point_lots set expires_at = case id
          when $1 then now() - interval '3 days' when $2 then now() - interval '2 days'
          else now() - interval '1 day' end where id in ($1, $2, $3)`,
          [early, late, paid],
        );
        assert.deepEqual(await summary(id), emptySummary);
        assert.deepEqual(await first(writer, calls.expire, [1]), { count: 1 });
        assert.deepEqual(await first(writer, calls.expire, [1]), { count: 0 });
        const expiration = await first(
          writer,
          "select id, paid_amount, free_amount from public.point_transactions where request_key = $1",
          [`expire:${paid}`],
        );
        assert.equal(expiration.paid_amount, 30);
        assert.equal(expiration.free_amount, 0);
        assert.deepEqual(await allocationAmounts(expiration.id), {
          [paid]: 30,
        });

        const restoreA = [spendId, 20, "만료 뒤 복원", randomUUID(), adminId];
        const a = (await first(writer, calls.restore, restoreA)).id;
        assert.equal((await first(writer, calls.restore, restoreA)).id, a);
        const b = (
          await first(writer, calls.restore, [
            spendId,
            50,
            "나머지 복원",
            randomUUID(),
            adminId,
          ])
        ).id;
        for (const [tx, expected] of [
          [a, { [paid]: 15, [late]: 5 }],
          [b, { [late]: 35, [early]: 15 }],
        ]) {
          const { rows } = await writer.query(
            `select tl.lot_id, tl.source_lot_id, tl.amount, l.remaining, l.amount as lot_amount,
             l.expires_at = l.created_at + interval '30 days' as valid_for_30_days,
             l.kind = source.kind as same_kind, source.remaining as source_remaining
           from public.point_transaction_lots tl
           join public.point_lots l on l.id = tl.lot_id
           join public.point_lots source on source.id = tl.source_lot_id
           where tl.transaction_id = $1`,
            [tx],
          );
          assert.equal(rows.length, 2);
          assert.deepEqual(
            Object.fromEntries(rows.map((r) => [r.source_lot_id, r.amount])),
            expected,
          );
          for (const row of rows) {
            assert.notEqual(row.lot_id, row.source_lot_id);
            assert.equal(row.lot_amount, row.amount);
            assert.equal(row.remaining, row.amount);
            assert.equal(row.valid_for_30_days, true);
            assert.equal(row.same_kind, true);
            assert.equal(row.source_remaining, 0);
          }
        }
        await pointError(
          writer.query(calls.restore, [spendId, 1, "초과", randomUUID(), null]),
          "POINT_RESTORE_EXCEEDED",
        );
        const restoredSummary = await summary(id);
        assert.equal(restoredSummary.free_balance, 55);
        assert.equal(restoredSummary.paid_balance, 15);
      },
    );

    await t.test(
      "동시 사용은 계정 잠금 뒤 재검사하고, 동시 재시도는 최초 거래를 반환한다",
      async () => {
        const id = await member();
        await grant(grantArgs(id, "free", 100, inDays(1)));
        const spend = spendArgs(id, 80);

        await writer.query("begin");
        const winner = (await first(writer, calls.spend, spend)).id;
        const losing = pointError(
          contender.query(calls.spend, spendArgs(id, 80)),
          "POINT_BALANCE_INSUFFICIENT",
        );
        await assertBlocked(contender, writer);
        await writer.query("commit");
        await losing;
        assert.equal((await summary(id)).free_balance, 20);
        assert.equal((await first(contender, calls.spend, spend)).id, winner);

        const retryArgs = spendArgs(id, 20);
        await writer.query("begin");
        const finalSpend = (await first(writer, calls.spend, retryArgs)).id;
        const retry = first(contender, calls.spend, retryArgs);
        await assertBlocked(contender, writer);
        await writer.query("commit");
        assert.equal((await retry).id, finalSpend);
        assert.deepEqual(await summary(id), emptySummary);
      },
    );

    await t.test(
      "같은 예약은 잔액이 충분해도 다른 요청 키로 동시에 또는 다시 차감할 수 없다",
      async () => {
        const id = await member();
        const end = inDays(1);
        const lot = await singleLot(
          await grant(grantArgs(id, "free", 100, end)),
        );
        const spend = spendArgs(id, 30);
        const duplicate = [...spend.slice(0, -1), randomUUID()];

        await writer.query("begin");
        const winner = (await first(writer, calls.spend, spend)).id;
        const losing = pointError(
          contender.query(calls.spend, duplicate),
          "POINT_REQUEST_CONFLICT",
        );
        await assertBlocked(contender, writer);
        await writer.query("commit");
        await losing;
        assert.deepEqual(await allocationAmounts(winner), { [lot]: 30 });
        const afterFirst = {
          ...emptySummary,
          free_balance: 70,
          expiring_amount: 70,
          next_expires_at: end,
        };
        assert.deepEqual(await summary(id), afterFirst);

        await pointError(
          writer.query(calls.spend, [...spend.slice(0, -1), randomUUID()]),
          "POINT_REQUEST_CONFLICT",
        );
        assert.deepEqual(await summary(id), afterFirst);
      },
    );

    await t.test("동시 복원도 원래 사용량을 넘지 못한다", async () => {
      const id = await member();
      await grant(grantArgs(id, "free", 100, inDays(1)));
      const spendId = (await first(writer, calls.spend, spendArgs(id, 100))).id;
      const restore = (amount) => [
        spendId,
        amount,
        "복원",
        randomUUID(),
        adminId,
      ];
      await writer.query("begin");
      await first(writer, calls.restore, restore(80));
      const losing = pointError(
        contender.query(calls.restore, restore(80)),
        "POINT_RESTORE_EXCEEDED",
      );
      await assertBlocked(contender, writer);
      await writer.query("commit");
      await losing;
      await first(contender, calls.restore, restore(20));
      assert.equal((await summary(id)).free_balance, 100);
    });

    await t.test(
      "유효 잔액 합계가 조회 반환 범위를 넘으면 지급하지 않는다",
      async () => {
        const id = await member();
        const end = inDays(1);
        const lot = await singleLot(await grant(grantArgs(id, "paid", 1, end)));
        // 수천 번 지급하는 대신 격리 DB에서 정수 한도 직전의 묶음을 만든다.
        await db.query(
          "update public.point_lots set amount = 2147483642, remaining = 2147483642 where id = $1",
          [lot],
        );
        await grant(grantArgs(id, "free", 5, end));
        await pointError(
          writer.query(calls.grant, grantArgs(id, "free", 1, end)),
          "POINT_INVALID_INPUT",
        );
        assert.deepEqual(await summary(id), {
          paid_balance: 2147483642,
          free_balance: 5,
          expiring_amount: 2147483647,
          next_expires_at: end,
        });
      },
    );

    await t.test(
      "여러 계정의 동시 요청 키 충돌은 패자의 계정 생성도 되돌린다",
      async () => {
        const [a, b] = [await member(), await member()];
        const key = randomUUID();
        const end = inDays(1);
        await writer.query("begin");
        await grant(grantArgs(a, "free", 1, end, key));
        const losing = pointError(
          contender.query(calls.grant, grantArgs(b, "free", 1, end, key)),
          "POINT_REQUEST_CONFLICT",
        );
        await assertBlocked(contender, writer);
        await writer.query("commit");
        await losing;
        assert.equal((await summary(a)).free_balance, 1);
        assert.deepEqual(await summary(b), emptySummary);
        assert.equal(
          (
            await db.query(
              "select id from public.point_accounts where user_id = $1",
              [b],
            )
          ).rowCount,
          0,
        );
      },
    );

    await t.test(
      "탈퇴와 포인트 변경이 양방향으로 기다려도 교착과 장부 손실이 없다",
      async () => {
        const id = await member();
        await grant(grantArgs(id, "free", 10, inDays(1)));
        const account = await first(
          writer,
          "select id from public.point_accounts where user_id = $1",
          [id],
        );
        await writer.query("begin");
        await first(writer, calls.spend, spendArgs(id, 3));
        const history = await accountHistory(account.id);
        // 다른 세션은 미커밋 사용을 아직 볼 수 없다.
        assert.equal(history.length, 1);
        await startWithdrawal(id);
        const deleting = withdrawal.query("select public.delete_own_account()");
        await assertBlocked(withdrawal, writer);
        await writer.query("commit");
        const committed = await accountHistory(account.id);
        await deleting;
        await withdrawal.query("commit");
        assert.equal(committed.length, 2);
        assert.deepEqual(await accountHistory(account.id), committed);
        assert.deepEqual(
          await first(
            writer,
            "select user_id from public.point_accounts where id = $1",
            [account.id],
          ),
          { user_id: null },
        );
        assert.deepEqual(await summary(id), emptySummary);
        assert.equal(
          (await db.query("select id from auth.users where id = $1", [id]))
            .rowCount,
          0,
        );
        assert.equal(
          (await db.query("select id from public.profiles where id = $1", [id]))
            .rowCount,
          0,
        );

        const other = await member();
        const lot = await singleLot(
          await grant(grantArgs(other, "free", 10, inDays(1))),
        );
        await db.query(
          "update public.point_lots set expires_at = now() - interval '1 day' where id = $1",
          [lot],
        );
        await startWithdrawal(other);
        await withdrawal.query("select public.delete_own_account()");
        const spending = pointError(
          writer.query(calls.spend, spendArgs(other, 1)),
          "POINT_MEMBER_NOT_FOUND",
        );
        await assertBlocked(writer, withdrawal);
        assert.deepEqual(await first(contender, calls.expire, [1]), {
          count: 0,
        });
        await withdrawal.query("commit");
        await spending;
        assert.deepEqual(await first(contender, calls.expire, [1]), {
          count: 1,
        });
        assert.deepEqual(await first(contender, calls.expire, [1]), {
          count: 0,
        });
      },
    );

    await t.test(
      "내역이 생긴 DB에서는 실제 되돌리기 SQL이 멈춘다",
      async () => {
        await pointError(
          db.query(rollback),
          "POINT_LEDGER_ROLLBACK_HAS_HISTORY",
        );
        await db.query("rollback");
        assert.equal(
          await preflightCode(),
          "POINTS_LEDGER_OBJECT_ALREADY_EXISTS",
        );
        assert.ok(
          (
            await first(
              db,
              "select count(*)::integer as count from public.point_transactions",
            )
          ).count > 0,
        );
      },
    );
  },
);
