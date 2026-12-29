import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229170000_points_grants.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replaceAll("\r\n", "\n");
const migration = read(migrations, filename);
const withdrawal = read(
  migrations,
  "20261229110000_review_author_withdrawal.sql",
);
const preflight = read(sqlTests, "points_grants_preflight.sql");
const rollbackCheck = read(sqlTests, "points_grants_rollback_check.sql");
const include = `\\ir ../migrations/${filename}`;
const extractRollback = (sql) =>
  sql
    .split("-- BEGIN ROLLBACK SQL\n")[1]
    .split("-- END ROLLBACK SQL")[0]
    .replace(/^-- ?/gm, "");
const rollback = extractRollback(migration);
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;
const denied = { code: "42501" };
const signupSql = "select public.grant_signup_points($1) as value";
const batchSql = "select public.grant_missing_signup_points($1) as value";
const name = "검수 회원";
const reviewSql = `insert into public.reviews (
  counselor_id, author_id, author_name, rating, body, reservation_id, publish_consent
) values ($1,$2,'${name}',$3,'[테스트] 후기',$4,$5)`;
const one = async (client, sql, args) =>
  (await client.query(sql, args)).rows[0];
const value = async (client, sql, args) => (await one(client, sql, args)).value;
const claim = (client, id) =>
  client.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);

test("포인트 지급 검사는 원본 마이그레이션을 적용하고 되돌린다", () => {
  assert.match(preflight, /POINT_GRANTS_PREFLIGHT_OK/);
  assert.equal(rollbackCheck.split(include).length, 2);
  assert.match(rollbackCheck, /rollback to savepoint before_points_grants;/);
  assert.match(rollback, /^begin;\n[\s\S]+\ncommit;\n$/);
  assert.match(rollback, /POINT_GRANTS_ROLLBACK_HAS_REWARDS/);
  assert.doesNotMatch(rollback, /\bcascade\b/i);
  assert.doesNotMatch(
    migration,
    /create (?:or replace )?function private\.protect_review_row\(/i,
  );
});

test(
  "격리 PostgreSQL에서 가입·후기 지급과 롤백을 확인한다",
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
    t.diagnostic(
      `${await value(db, "select version() as value")}, 선행 마이그레이션 ${prior.length}개 적용`,
    );
    await db.query(`
      -- 실제 Supabase 공개 스키마의 기본 예약 조회 권한을 재현한다.
      grant select on public.reservations to authenticated;
      alter default privileges in schema public, private grant execute on functions to anon, authenticated, service_role;
    `);

    const session = async (role) => {
      const client = await connect();
      await client.query("set statement_timeout = '10s'");
      if (role) await client.query(`set role ${role}`);
      return client;
    };
    const service = await session("service_role");
    const member = await session("authenticated");
    const admin = await session("authenticated");
    const anon = await session("anon");
    const reviewer = await session("authenticated");
    const waiter = await session("service_role");
    const locker = await session();
    const operator = await session();

    async function addMember({
      id = randomUUID(),
      email = `${id}@example.invalid`,
      confirmed = true,
      anonymous = false,
    } = {}) {
      await db.query(
        `insert into auth.users (id, email, email_confirmed_at, is_anonymous)
         values ($1,$2,case when $3 then now() else null end,$4)`,
        [id, email, confirmed, anonymous],
      );
      return id;
    }
    const oldMember = await addMember();
    const adminId = await addMember();
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      adminId,
    ]);
    await claim(member, oldMember);
    await claim(reviewer, oldMember);
    await claim(admin, adminId);
    const counselorId = randomUUID();
    const productId = randomUUID();
    await db.query(
      `insert into public.counselors (id, slug, name, field, fields)
       values ($1, 'points-grants-fixture', '[테스트]', 'saju', array['saju'])`,
      [counselorId],
    );
    await db.query(
      `insert into public.consult_products (id, counselor_id, name, minutes, price)
       values ($1,$2,'[테스트]',30,1000)`,
      [productId, counselorId],
    );
    async function reservation(userId, status = "completed") {
      return (
        await one(
          db,
          `insert into public.reservations (
            user_id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
            customer_name, customer_phone, customer_email, payment_method, status
          ) values ($1,$2,$3,'[테스트]',30,1000,now(),now()+interval '30 minutes',
            $4,'010-0000-0000','fixture@example.invalid','bank_transfer',$5) returning id`,
          [userId, counselorId, productId, name, status],
        )
      ).id;
    }
    const reviewArgs = (id, userId, consent = true, rating = 5) => [
      counselorId,
      userId,
      rating,
      id,
      consent,
    ];
    const write = async (id, userId, consent, rating) =>
      (
        await one(
          member,
          `${reviewSql} returning id`,
          reviewArgs(id, userId, consent, rating),
        )
      ).id;
    const rewarded = async (client, id) =>
      (
        await one(
          client,
          "select point_rewarded from public.reviews where id = $1",
          [id],
        )
      )?.point_rewarded;
    const signup = (id, client = service) => value(client, signupSql, [id]);
    const batch = (limit) => value(service, batchSql, [limit]);
    const settings = (signup, review) =>
      db.query("select public.update_point_settings($1,$2,0,3,5,10,$3)", [
        signup,
        review,
        adminId,
      ]);
    const rewards = async (ref) =>
      (
        await db.query(
          `select t.ref_id, t.free_amount, t.paid_amount, a.user_id, l.kind, l.amount,
             l.expires_at <= t.created_at + interval '1 year'
               and l.expires_at > t.created_at + interval '1 year' - interval '2 seconds' as year,
             tl.amount = l.amount as linked
           from public.point_transactions t join public.point_accounts a on a.id = t.account_id
           join public.point_transaction_lots tl on tl.transaction_id = t.id
           join public.point_lots l on l.id = tl.lot_id
           where t.type = 'grant' and t.ref_type = $1`,
          [ref],
        )
      ).rows;
    function assertReward(row, userId, amount, refId = null) {
      assert.deepEqual(row, {
        ref_id: refId,
        free_amount: amount,
        paid_amount: 0,
        user_id: userId,
        kind: "free",
        amount,
        year: true,
        linked: true,
      });
    }
    async function blockedBy(blocked, blocker) {
      const deadline = Date.now() + 5_000;
      do {
        if (
          await value(
            db,
            "select $2::integer = any(pg_blocking_pids($1)) as value",
            [blocked.processID, blocker.processID],
          )
        )
          return;
        await delay(25);
      } while (Date.now() < deadline);
      assert.fail("두 PostgreSQL 세션 사이의 잠금 대기를 관측하지 못했습니다.");
    }
    async function rejectRollback() {
      await assert.rejects(operator.query(rollback), {
        message: "POINT_GRANTS_ROLLBACK_HAS_REWARDS",
      });
      await operator.query("rollback");
    }

    const oldReservation = await reservation(oldMember);
    const oldReview = await write(oldReservation, oldMember);
    const protection = () =>
      value(
        db,
        "select pg_get_functiondef('private.protect_review_row()'::regprocedure) as value",
      );
    const checkBefore = async () => {
      const rows = (await db.query(preflight)).at(-1).rows;
      assert.deepEqual(rows, [
        {
          result: "POINT_GRANTS_PREFLIGHT_OK",
          signup_points: 0,
          review_points: 0,
        },
      ]);
    };
    await t.test(
      "탈퇴 수정이 없으면 사전 검사와 지급 적용을 중단한다",
      async () => {
        const fixedProtection = await protection();
        await db.query(extractRollback(withdrawal));
        try {
          assert.notEqual(await protection(), fixedProtection);
          const missing = {
            message: "POINT_GRANTS_REVIEW_WITHDRAWAL_REQUIRED",
          };
          await assert.rejects(db.query(preflight), missing);
          await assert.rejects(db.query(migration), missing);
        } finally {
          await db.query(withdrawal);
        }
        assert.equal(await protection(), fixedProtection);
        await checkBefore();
      },
    );

    await t.test(
      "사전 검사와 지급 되돌리기는 선행 탈퇴 수정을 유지한다",
      async () => {
        await checkBefore();
        const fixedProtection = await protection();
        const smoke = await db.query(
          rollbackCheck.replace(include, () => migration),
        );
        assert.equal(smoke.at(-1).rows[0].result, "POINT_GRANTS_ROLLBACK_OK");
        await checkBefore();

        await db.query("grant update on public.reviews to service_role");
        try {
          await assert.rejects(db.query(preflight), {
            message: "POINT_GRANTS_REVIEW_ACL_UNSAFE",
          });
          await assert.rejects(db.query(migration), {
            message: "POINT_GRANTS_REVIEW_ACL_UNSAFE",
          });
        } finally {
          await db.query("revoke update on public.reviews from service_role");
        }
        await checkBefore();

        await db.query(migration);
        assert.equal(await protection(), fixedProtection);
        await assert.rejects(db.query(preflight), {
          message: "POINT_GRANTS_OBJECT_ALREADY_EXISTS",
        });
        assert.equal(await rewarded(service, oldReview), false);
        await db.query(rollback);
        await checkBefore();
        assert.equal(await protection(), fixedProtection);
      },
    );
    await db.query(migration);

    await t.test(
      "0원 설정에서는 가입·기존 회원·후기 모두 지급하지 않는다",
      async () => {
        assert.equal(await signup(oldMember), 0);
        assert.equal(await batch(100), 0);
        assert.equal(await batch(null), 0);
        const id = await write(await reservation(oldMember), oldMember);
        assert.equal(await rewarded(member, id), false);
        assert.deepEqual(await rewards("signup"), []);
        assert.deepEqual(await rewards("review"), []);
        assert.equal(
          await value(
            db,
            "select count(*)::int as value from public.point_accounts",
          ),
          0,
        );
      },
    );

    await t.test("지급 표시만 남아 있어도 되돌리지 않는다", async () => {
      await claim(db, oldMember);
      try {
        await db.query(
          "update public.reviews set point_rewarded = true where id = $1",
          [oldReview],
        );
        await rejectRollback();
        assert.equal(await rewarded(service, oldReview), true);
        assert.deepEqual(await rewards("review"), []);
      } finally {
        await db.query(
          "update public.reviews set point_rewarded = false where id = $1",
          [oldReview],
        );
        await claim(db, "");
      }
    });

    await t.test("두 서비스 함수와 후기 지급 표시 권한을 지킨다", async () => {
      for (const client of [anon, member, admin]) {
        await assert.rejects(client.query(signupSql, [oldMember]), denied);
        await assert.rejects(client.query(batchSql, [1]), denied);
        assert.equal(await rewarded(client, oldReview), false);
      }
      assert.equal(await rewarded(service, oldReview), false);
      for (const [client, id] of [
        [member, oldMember],
        [admin, adminId],
        [service, oldMember],
      ]) {
        const args = reviewArgs(await reservation(id), id);
        await assert.rejects(
          client.query(
            reviewSql
              .replace("publish_consent\n", "publish_consent, point_rewarded\n")
              .replace("$4,$5)", "$4,$5,true)"),
            args,
          ),
          denied,
        );
        await assert.rejects(
          client.query(
            "update public.reviews set point_rewarded = true where id = $1",
            [oldReview],
          ),
          denied,
        );
      }
    });

    await t.test(
      "인증된 새 회원과 기존 회원만 가입 지급을 한 번 받는다",
      async () => {
        await settings(1000, 500);
        const newMember = await addMember();
        assert.equal(await signup(newMember), 1000);
        for (const id of [
          await addMember({ confirmed: false }),
          await addMember({ anonymous: true }),
          await addMember({ email: null }),
          await addMember({ email: "  " }),
          adminId,
          randomUUID(),
          null,
        ])
          assert.equal(await signup(id), 0);
        assert.equal(await batch(1), 1);
        await settings(1200, 500);
        assert.equal(await signup(oldMember), 0);
        assert.equal(await signup(newMember), 0);
        const rows = await rewards("signup");
        assert.equal(rows.length, 2);
        assertReward(
          rows.find((r) => r.user_id === newMember),
          newMember,
          1000,
        );
        assertReward(
          rows.find((r) => r.user_id === oldMember),
          oldMember,
          1000,
        );
      },
    );

    await t.test(
      "동시 가입 호출은 지급액이 바뀌어도 한 거래만 남긴다",
      async () => {
        const id = await addMember();
        await service.query("begin");
        let replay;
        try {
          assert.equal(await signup(id), 1200);
          replay = signup(id, waiter).then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
          await blockedBy(waiter, service);
          await settings(1300, 500);
        } finally {
          await service.query("commit");
        }
        assert.deepEqual(await replay, { value: 0 });
        const rows = (await rewards("signup")).filter((r) => r.user_id === id);
        assert.equal(rows.length, 1);
        assertReward(rows[0], id, 1200);

        const pending = await addMember();
        await db.query(
          "insert into public.point_accounts (user_id) values ($1)",
          [pending],
        );
        await locker.query("begin");
        let fresh;
        try {
          await locker.query(
            "select id from public.point_accounts where user_id = $1 for update",
            [pending],
          );
          fresh = signup(pending, waiter).then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
          await blockedBy(waiter, locker);
          await settings(1400, 500);
        } finally {
          await locker.query("rollback");
        }
        assert.deepEqual(await fresh, { value: 1400 });
        assertReward(
          (await rewards("signup")).find((r) => r.user_id === pending),
          pending,
          1400,
        );
        await settings(1300, 500);
      },
    );

    await t.test(
      "일괄 지급 한도를 지키고 잠긴 회원과 계정을 건너뛴다",
      async () => {
        for (const limit of [null, 0, -1]) {
          await assert.rejects(batch(limit), {
            code: "22023",
            message: "POINT_INVALID_INPUT",
          });
        }
        const ids = [];
        for (const n of [1, 2, 3, 4]) {
          ids.push(
            await addMember({ id: `00000000-0000-4000-8000-00000000000${n}` }),
          );
        }
        await db.query(
          "insert into public.point_accounts (user_id) values ($1)",
          [ids[1]],
        );
        await locker.query("begin");
        try {
          await locker.query(
            "select id from auth.users where id = $1 for key share",
            [ids[0]],
          );
          await locker.query(
            "select id from public.point_accounts where user_id = $1 for update",
            [ids[1]],
          );
          assert.equal(await batch(1), 1);
          let rows = (await rewards("signup")).filter((r) =>
            ids.includes(r.user_id),
          );
          assert.deepEqual(
            rows.map((r) => r.user_id),
            [ids[2]],
          );
          assert.equal(await batch(10), 1);
          rows = (await rewards("signup")).filter((r) =>
            ids.includes(r.user_id),
          );
          assert.deepEqual(rows.map((r) => r.user_id).sort(), ids.slice(2));
        } finally {
          await locker.query("rollback");
        }
        assert.equal(await batch(2147483647), 2);
        assert.equal(await batch(1), 0);
        for (const row of (await rewards("signup")).filter((r) =>
          ids.includes(r.user_id),
        )) {
          assertReward(row, row.user_id, 1300);
        }
      },
    );

    let activeReview;
    let activeReservation;
    await t.test(
      "신규 후기만 별점과 공개 동의에 관계없이 지급한다",
      async () => {
        await member.query(
          "update public.reviews set body = '[테스트] 수정' where id = $1",
          [oldReview],
        );
        assert.equal(
          (
            await member.query(
              `${reviewSql} on conflict do nothing returning id`,
              reviewArgs(oldReservation, oldMember),
            )
          ).rowCount,
          0,
        );
        assert.equal(await rewarded(member, oldReview), false);
        assert.deepEqual(await rewards("review"), []);

        activeReservation = await reservation(oldMember);
        await member.query("begin");
        let duplicate;
        try {
          activeReview = await write(activeReservation, oldMember, true, 1);
          duplicate = reviewer
            .query(
              `${reviewSql} on conflict do nothing returning id`,
              reviewArgs(activeReservation, oldMember),
            )
            .then(
              ({ rowCount }) => ({ rowCount }),
              (error) => ({ error }),
            );
          await blockedBy(reviewer, member);
        } finally {
          await member.query("commit");
        }
        assert.deepEqual(await duplicate, { rowCount: 0 });
        const privateReservation = await reservation(oldMember);
        await locker.query("begin");
        let privateInsert;
        try {
          await locker.query(
            "select id from public.point_accounts where user_id = $1 for update",
            [oldMember],
          );
          privateInsert = write(privateReservation, oldMember, false).then(
            (id) => ({ id }),
            (error) => ({ error }),
          );
          await blockedBy(member, locker);
          await settings(1300, 550);
        } finally {
          await locker.query("rollback");
        }
        const { id: privateReview, error } = await privateInsert;
        if (error) throw error;
        assert.equal(await rewarded(member, activeReview), true);
        assert.equal(await rewarded(anon, activeReview), true);
        assert.equal(await rewarded(member, privateReview), true);
        assert.equal(await rewarded(anon, privateReview), undefined);
        const rows = await rewards("review");
        assert.equal(rows.length, 2);
        for (const id of [activeReservation, privateReservation]) {
          assertReward(
            rows.find((r) => r.ref_id === id),
            oldMember,
            id === activeReservation ? 500 : 550,
            id,
          );
        }
      },
    );

    await t.test(
      "자격 거부·장부 오류 때 후기와 지급 중 어느 것도 남지 않는다",
      async () => {
        const pending = await reservation(oldMember, "pending_payment");
        const foreign = await reservation(adminId);
        const valid = await reservation(oldMember);
        for (const id of [pending, foreign]) {
          await assert.rejects(write(id, oldMember), {
            code: "42501",
            message: "REVIEW_NOT_ELIGIBLE",
          });
        }
        await assert.rejects(write(valid, oldMember, true, 0), {
          code: "23514",
        });

        await db.query(`alter table public.point_transactions add constraint points_grants_fixture_check
        check (ref_id is null or (ref_id is not null and ref_id <> '${valid}'::uuid)) not valid`);
        try {
          await assert.rejects(write(valid, oldMember), {
            code: "23514",
            constraint: "points_grants_fixture_check",
          });
        } finally {
          await db.query(
            "alter table public.point_transactions drop constraint points_grants_fixture_check",
          );
        }
        assert.equal(
          await value(
            db,
            "select count(*)::int as value from public.reviews where reservation_id = any($1)",
            [[pending, foreign, valid]],
          ),
          0,
        );
        assert.equal((await rewards("review")).length, 2);
      },
    );

    await t.test(
      "수정·관리자 숨김과 삭제 후 재작성은 기존 지급을 유지한다",
      async () => {
        assert.equal(
          (
            await admin.query(
              "update public.reviews set is_published = false where id = $1",
              [activeReview],
            )
          ).rowCount,
          1,
        );
        assert.equal(
          (
            await member.query(
              "update public.reviews set rating = 3, body = '[테스트] 수정' where id = $1",
              [activeReview],
            )
          ).rowCount,
          1,
        );
        assert.deepEqual(
          await one(
            db,
            "select is_published, hidden_by_admin, point_rewarded, rating from public.reviews where id = $1",
            [activeReview],
          ),
          {
            is_published: false,
            hidden_by_admin: true,
            point_rewarded: true,
            rating: 3,
          },
        );
        assert.equal(
          (
            await member.query("delete from public.reviews where id = $1", [
              activeReview,
            ])
          ).rowCount,
          1,
        );
        assert.equal((await rewards("review")).length, 2);
        await settings(1300, 0);
        activeReview = await write(activeReservation, oldMember);
        assert.equal(await rewarded(member, activeReview), true);
        assert.equal((await rewards("review")).length, 2);
        await settings(1300, 650);
        const id = await reservation(oldMember);
        assert.equal(await rewarded(member, await write(id, oldMember)), true);
        assertReward(
          (await rewards("review")).find((r) => r.ref_id === id),
          oldMember,
          650,
          id,
        );
      },
    );

    await t.test(
      "회원 탈퇴 뒤에도 가입·후기 거래와 포인트 묶음을 보존한다",
      async () => {
        const snapshot = await db.query(`
        select t.id, t.account_id, t.ref_type, t.ref_id, t.free_amount, tl.lot_id
        from public.point_transactions t join public.point_accounts a on a.id = t.account_id
        join public.point_transaction_lots tl on tl.transaction_id = t.id
        where a.user_id = '${oldMember}'::uuid order by t.id
      `);
        assert.ok(snapshot.rows.some((r) => r.ref_type === "signup"));
        assert.ok(snapshot.rows.some((r) => r.ref_type === "review"));
        await member.query("select public.delete_own_account()");
        assert.equal(
          await value(
            db,
            "select exists(select 1 from auth.users where id = $1) as value",
            [oldMember],
          ),
          false,
        );
        assert.deepEqual(
          await one(
            db,
            "select author_id, point_rewarded from public.reviews where id = $1",
            [activeReview],
          ),
          { author_id: null, point_rewarded: true },
        );
        assert.deepEqual(
          (
            await db.query(
              `
        select t.id, t.account_id, t.ref_type, t.ref_id, t.free_amount, tl.lot_id
        from public.point_transactions t join public.point_accounts a on a.id = t.account_id
        join public.point_transaction_lots tl on tl.transaction_id = t.id
        join public.point_lots l on l.id = tl.lot_id
        where a.user_id is null and t.id = any($1) and l.remaining = t.free_amount
        order by t.id
      `,
              [snapshot.rows.map((r) => r.id)],
            )
          ).rows,
          snapshot.rows,
        );
      },
    );

    await t.test(
      "장부에 지급 기록이 남으면 실제 되돌리기를 거부한다",
      async () => {
        await db.query("delete from public.reviews where point_rewarded");
        await rejectRollback();
        assert.ok((await rewards("signup")).length > 0);
        assert.ok((await rewards("review")).length > 0);
        assert.equal(await rewarded(service, oldReview), false);
      },
    );
  },
);
