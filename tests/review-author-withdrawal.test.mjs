import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const filename = "20261229110000_review_author_withdrawal.sql";
const migrations = new URL("../supabase/migrations/", import.meta.url);
const sqlTests = new URL("../supabase/tests/", import.meta.url);
const read = (dir, name) =>
  readFileSync(new URL(name, dir), "utf8").replaceAll("\r\n", "\n");
const migration = read(migrations, filename);
const preflight = read(sqlTests, "review_author_withdrawal_preflight.sql");
const rollbackCheck = read(
  sqlTests,
  "review_author_withdrawal_rollback_check.sql",
);
const include = `\\ir ../migrations/${filename}`;
const rollback = migration
  .split("-- BEGIN ROLLBACK SQL\n")[1]
  .split("-- END ROLLBACK SQL")[0]
  .replace(/^-- ?/gm, "");
const canRunPostgres =
  process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE;
const first = async (client, sql, args) =>
  (await client.query(sql, args)).rows[0];
const protectedColumn = { code: "42501", message: "REVIEW_COLUMN_FORBIDDEN" };
const baselineMismatch = {
  message: "REVIEW_AUTHOR_WITHDRAWAL_BASELINE_MISMATCH",
};

test("탈퇴 수정과 되돌리기는 기존 후기 함수에서 외래 키 예외만 바꾼다", () => {
  const baseline = read(migrations, "20261125032020_review_write_policies.sql");
  const definition = (sql) =>
    sql
      .match(
        /^create (?:or replace )?function private\.protect_review_row\(\)[\s\S]*?^\$\$;/m,
      )[0]
      .replace("create or replace function", "create function");
  const exception =
    /\n  -- 프로필 삭제의 FK 동작만 허용한다\.[\s\S]*?\n  end if;\n/;
  assert.match(definition(migration), exception);
  assert.equal(
    definition(migration).replace(exception, ""),
    definition(baseline),
  );
  assert.equal(definition(rollback), definition(baseline));
  assert.doesNotMatch(
    migration,
    /^(?:grant|revoke|alter|drop|create trigger)\b/im,
  );
  assert.equal(rollbackCheck.split(include).length, 2);
});

test(
  "격리 PostgreSQL에서 후기 작성자의 탈퇴와 후기 보존을 검증한다",
  {
    skip: canRunPostgres ? false : "격리 PostgreSQL 경로가 필요합니다.",
  },
  async (t) => {
    const { db, connect } = await startIsolatedPostgres(t);
    await db.query(supabaseBootstrap);
    await db.query(`
      alter table auth.users add column email text;
      grant usage on schema auth to anon, authenticated;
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
    t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);
    // Supabase의 기본 예약 조회 권한만 재현한다. 후기는 실제 마이그레이션 권한을 쓴다.
    await db.query("grant select on public.reservations to authenticated");

    const [memberId, adminId, otherId, counselorId, productId] = Array.from(
      { length: 5 },
      () => randomUUID(),
    );
    await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [
      memberId,
      adminId,
      otherId,
    ]);
    await db.query("update public.profiles set role = 'admin' where id = $1", [
      adminId,
    ]);
    await db.query(
      `insert into public.counselors (id, slug, name, field, fields)
       values ($1,'review-withdrawal-fixture','[테스트]','saju',array['saju'])`,
      [counselorId],
    );
    await db.query(
      `insert into public.consult_products (id, counselor_id, name, minutes, price)
       values ($1,$2,'[테스트]',30,1000)`,
      [productId, counselorId],
    );

    const claim = (client, id) =>
      client.query("select set_config('request.jwt.claim.sub', $1, false)", [
        id,
      ]);
    const member = await connect();
    const admin = await connect();
    const anon = await connect();
    await member.query("set role authenticated");
    await admin.query("set role authenticated");
    await anon.query("set role anon");
    await claim(member, memberId);
    await claim(admin, adminId);

    async function reserve(status = "completed") {
      return (
        await first(
          db,
          `
        insert into public.reservations (
          user_id, counselor_id, product_id, product_name, minutes, price,
          starts_at, ends_at, customer_name, customer_phone, customer_email, payment_method, status
        ) values ($1,$2,$3,'[테스트]',30,1000,now(),now()+interval '30 minutes',
          '가온별','010-0000-0000','fixture@example.invalid','bank_transfer',$4)
        returning id
      `,
          [memberId, counselorId, productId, status],
        )
      ).id;
    }
    async function write(reservationId, consent, rating = 5) {
      return (
        await first(
          member,
          `
        insert into public.reviews (
          counselor_id, author_id, author_name, rating, body, reservation_id, publish_consent
        ) values ($1,$2,'가온별',$3,'[테스트] 후기',$4,$5) returning id
      `,
          [counselorId, memberId, rating, reservationId, consent],
        )
      ).id;
    }
    const publicReservation = await reserve();
    const publicId = await write(publicReservation, true);
    const privateId = await write(await reserve(), false, 3);
    const hiddenId = await write(await reserve(), true, 1);
    const ids = [publicId, privateId, hiddenId];
    const readReviews = async () =>
      (
        await db.query(
          `
      select r.id, r.author_id, to_jsonb(r) - array['author_id','updated_at'] as content
      from public.reviews r where r.id = any($1) order by r.id
    `,
          [ids],
        )
      ).rows;
    const accountState = (id) =>
      first(
        db,
        `
      select exists(select 1 from auth.users where id = $1) as account,
        exists(select 1 from public.profiles where id = $1) as profile
    `,
        [id],
      );
    const withdraw = () => member.query("select public.delete_own_account()");
    const verifyPreflight = async () =>
      assert.equal(
        (await db.query(preflight)).at(-1).rows[0].result,
        "REVIEW_AUTHOR_WITHDRAWAL_PREFLIGHT_OK",
      );

    await t.test(
      "기존 함수는 탈퇴를 중단하고 회원과 후기·예약 연결을 보존한다",
      async () => {
        const before = await readReviews();
        await assert.rejects(withdraw(), protectedColumn);
        assert.deepEqual(await accountState(memberId), {
          account: true,
          profile: true,
        });
        assert.deepEqual(await readReviews(), before);
        assert.deepEqual(
          await first(
            db,
            "select user_id from public.reservations where id = $1",
            [publicReservation],
          ),
          { user_id: memberId },
        );
      },
    );

    await t.test(
      "함수 정의가 다르면 적용을 막고, 롤백하면 기준 정의와 권한을 복원한다",
      async () => {
        await verifyPreflight();
        await db.query(
          "alter function private.protect_review_row() set search_path = 'public'",
        );
        try {
          await assert.rejects(db.query(preflight), baselineMismatch);
          await assert.rejects(db.query(migration), baselineMismatch);
        } finally {
          await db.query(
            "alter function private.protect_review_row() set search_path = ''",
          );
        }

        const smoke = await db.query(
          rollbackCheck.replace(include, () => migration),
        );
        assert.equal(
          smoke.at(-1).rows[0].result,
          "REVIEW_AUTHOR_WITHDRAWAL_ROLLBACK_OK",
        );
        await verifyPreflight();
        await assert.rejects(db.query(rollback), {
          message: "REVIEW_AUTHOR_WITHDRAWAL_ROLLBACK_MISMATCH",
        });
        await db.query("rollback");

        await db.query(migration);
        await assert.rejects(db.query(preflight), baselineMismatch);
        await db.query(rollback);
        await verifyPreflight();
        await assert.rejects(withdraw(), protectedColumn);
      },
    );
    await db.query(migration);

    await t.test("후기 작성·수정·삭제와 관리자 숨김은 그대로다", async () => {
      const disposable = await write(await reserve(), false);
      await assert.rejects(write(await reserve("pending_payment"), true), {
        code: "42501",
        message: "REVIEW_NOT_ELIGIBLE",
      });
      assert.deepEqual(
        await first(
          member,
          `update public.reviews set rating = 4, body = '[테스트] 수정'
          where id = $1 returning rating, body, is_published`,
          [publicId],
        ),
        { rating: 4, body: "[테스트] 수정", is_published: true },
      );
      assert.equal(
        (
          await member.query("delete from public.reviews where id = $1", [
            disposable,
          ])
        ).rowCount,
        1,
      );
      assert.equal(
        (
          await admin.query(
            "update public.reviews set is_published = false where id = $1",
            [hiddenId],
          )
        ).rowCount,
        1,
      );
      assert.deepEqual(
        await first(
          db,
          "select is_published, publish_consent, hidden_by_admin from public.reviews where id = $1",
          [hiddenId],
        ),
        { is_published: false, publish_consent: true, hidden_by_admin: true },
      );
    });

    await t.test(
      "회원과 관리자 직접 작성자 변경은 권한과 기존 보호 함수로 막는다",
      async () => {
        const update = "update public.reviews set author_id = $1 where id = $2";
        for (const client of [member, admin]) {
          for (const newAuthor of [null, otherId]) {
            await assert.rejects(client.query(update, [newAuthor, publicId]), {
              code: "42501",
            });
          }
        }
        // 격리 DB에서만 열 권한을 잠시 주어 행 보호 함수의 거부도 별도로 확인한다.
        await db.query(
          "grant update (author_id) on public.reviews to authenticated",
        );
        try {
          for (const client of [member, admin]) {
            for (const newAuthor of [null, otherId]) {
              await assert.rejects(
                client.query(update, [newAuthor, publicId]),
                protectedColumn,
              );
            }
          }
        } finally {
          await db.query(
            "revoke update (author_id) on public.reviews from authenticated",
          );
        }
      },
    );

    await t.test(
      "탈퇴 뒤 공개·비공개·숨김 후기의 내용과 가린 이름이 그대로다",
      async () => {
        const before = await readReviews();
        assert.equal(before.length, 3);
        assert.ok(
          before.every(
            (r) =>
              r.author_id === memberId &&
              r.content.author_name_masked === "가*별",
          ),
        );
        assert.equal(
          before.find((r) => r.id === privateId).content.publish_consent,
          false,
        );
        assert.equal(
          before.find((r) => r.id === hiddenId).content.hidden_by_admin,
          true,
        );

        await withdraw();
        assert.deepEqual(await accountState(memberId), {
          account: false,
          profile: false,
        });
        // 기존 updated_at 트리거는 유지한다. 그 시각과 작성자 연결 외에는 모든 칸을 비교한다.
        assert.deepEqual(
          await readReviews(),
          before.map((r) => ({ ...r, author_id: null })),
        );
        assert.deepEqual(
          (
            await anon.query(
              "select id, author_name_masked from public.reviews where id = any($1)",
              [ids],
            )
          ).rows,
          [{ id: publicId, author_name_masked: "가*별" }],
        );
      },
    );

    await t.test("후기가 없는 회원도 지금처럼 탈퇴할 수 있다", async () => {
      await claim(member, otherId);
      await withdraw();
      assert.deepEqual(await accountState(otherId), {
        account: false,
        profile: false,
      });
    });
  },
);
