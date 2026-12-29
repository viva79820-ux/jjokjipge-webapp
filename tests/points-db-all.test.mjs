import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  startIsolatedPostgres,
  supabaseBootstrap,
} from "./saju-isolated-postgres.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = "supabase/tests/points_all_rollback_check.sql";
const withdrawal = "20261229110000_review_author_withdrawal.sql";
const purge = "supabase/migrations/20261229200000_points_charge_purge.sql";
const read = (path) =>
  readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
const template = read(file);
const tmp = join(root, "tmp");
const includes =
  /^\\copy pg_temp\.points_all_source\((preflight|migration)\) from '(supabase\/(?:tests|migrations)\/[a-z0-9_]+\.sql)' with .+$/gm;

function bundleSql(load = read) {
  let count = 0;
  const bundled = template
    .replace(/^\\set ON_ERROR_STOP on\n/m, "")
    .replace(includes, (_, column, path) => {
      count += 1;
      const source = load(path).replace(/\n$/, "");
      assert.ok(!source.includes("$points_all_source$"));
      assert.ok(
        [0, 1, 2, 3].every(
          (code) => !source.includes(String.fromCharCode(code)),
        ),
      );
      return `insert into pg_temp.points_all_source (${column})
select line from string_to_table($points_all_source$${source}$points_all_source$, E'\\n')
with ordinality as source(line, line_no) order by line_no;`;
    });
  assert.equal(count, 20);
  assert.doesNotMatch(bundled, /^\\/m);
  return bundled;
}

if (process.argv[2] === "--bundle") {
  mkdirSync(tmp, { recursive: true });
  writeFileSync(
    join(tmp, "points_all_rollback_check.sql"),
    bundleSql(),
    "utf8",
  );
  console.log("tmp/points_all_rollback_check.sql");
} else {
  test("통합 검사는 탈퇴 1개와 포인트 9개의 원본 사전 검사·마이그레이션을 순서대로 불러온다", () => {
    const steps = [
      "review_author_withdrawal",
      "points_ledger",
      "points_settings",
      "points_reservations",
      "points_saju_orders",
      "points_saju_chat",
      "points_grants",
      "points_charge",
      "points_charge_refund",
      "points_charge_purge",
    ];
    assert.deepEqual(
      Array.from(template.matchAll(includes), ([, column, path]) => [
        column,
        path,
      ]),
      steps.flatMap((step, index) => [
        ["preflight", `supabase/tests/${step}_preflight.sql`],
        [
          "migration",
          `supabase/migrations/20261229${11 + index}0000_${step}.sql`,
        ],
      ]),
    );
    assert.match(template, /set local lock_timeout = '2s';/);
    assert.match(template, /set local statement_timeout = '60s';/);
    assert.match(bundleSql(), /\nrollback;\s*$/);
  });

  test(
    "격리 PostgreSQL에서 두 탈퇴 기준선, 두 실행 방식과 실패 시 롤백을 확인한다",
    {
      skip:
        process.env.SAJU_TEST_POSTGRES_BIN && process.env.SAJU_TEST_PG_MODULE
          ? false
          : "격리 PostgreSQL 경로가 필요합니다.",
    },
    async (t) => {
      const { db } = await startIsolatedPostgres(t);
      const scratch = mkdtempSync(join(tmp, "points-all-check-"));
      t.after(() => rmSync(scratch, { recursive: true, force: true }));
      await db.query(supabaseBootstrap);
      await db.query(`
        alter table auth.users add column email varchar(255),
          add column email_confirmed_at timestamptz,
          add column is_anonymous boolean not null default false;
        grant usage on schema auth to anon, authenticated, service_role;
      `);
      const baseline = readdirSync(join(root, "supabase/migrations"))
        .filter((name) => name.endsWith(".sql") && name < withdrawal)
        .sort();
      for (const migration of baseline) {
        await db.query(read(`supabase/migrations/${migration}`));
      }
      await db.query(`
        grant select on public.reservations to authenticated;
        alter default privileges in schema public, private
          grant execute on functions to anon, authenticated, service_role;
      `);
      t.diagnostic(`기준 마이그레이션 ${baseline.length}개 적용`);

      const psql = process.env.SAJU_TEST_PSQL || "psql";
      const psqlEnv = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !/^pg/i.test(key)),
      );
      Object.assign(psqlEnv, {
        PGCLIENTENCODING: "UTF8",
        PGPASSFILE: join(scratch, "no-password-file"),
      });
      function runPsql(path) {
        const run = spawnSync(
          psql,
          [
            "-X",
            "-qAtw",
            "-v",
            "VERBOSITY=terse",
            "-h",
            "127.0.0.1",
            "-p",
            String(db.port),
            "-U",
            "postgres",
            "-d",
            "postgres",
            "-f",
            path,
          ],
          {
            cwd: root,
            encoding: "utf8",
            env: psqlEnv,
            timeout: 65_000,
            windowsHide: true,
          },
        );
        if (run.error) throw run.error;
        return { ...run, lines: run.stdout.trim().split(/\r?\n/) };
      }

      const catalog = template
        .split("create temporary view points_all_catalog as\n")[1]
        .split(";\n\ncreate temporary table points_all_before")[0];
      async function fingerprint() {
        const { rows } = await db.query(`
          select encode(sha256(convert_to(jsonb_agg(to_jsonb(x) order by kind, object_id)::text, 'UTF8')), 'hex') as digest
          from (${catalog}) x
        `);
        return rows[0].digest;
      }
      async function unchanged(before) {
        assert.equal(await fingerprint(), before);
        const { rows } = await db.query(
          "select to_regclass('pg_temp.points_all_before') is null as removed",
        );
        assert.equal(rows[0].removed, true);
      }

      function appliedSteps(applied) {
        return [
          `withdrawal|${1 - applied}`,
          "ledger|1",
          "settings|1",
          "reservations|1",
          "report|1",
          "chat|1",
          "grants|1",
          "charge|1",
          "charge_refund|1",
          "charge_purge|1",
        ];
      }

      for (const applied of [0, 1]) {
        if (applied) await db.query(read(`supabase/migrations/${withdrawal}`));
        const before = await fingerprint();
        const expected = [
          ...appliedSteps(applied),
          "rls|9",
          "rpc|26",
          "private|12",
          "signup|0",
          "review|0",
          "payment_checks|8",
          "triggers|4",
          "table_acl|1",
          "charge_purge_index|1",
          "rollback_diff|0",
        ];
        const native = runPsql(file);
        assert.equal(native.status, 0, native.stderr);
        assert.equal(native.stderr, "");
        assert.deepEqual(native.lines, expected);
        await unchanged(before);

        const results = await db.query(bundleSql());
        const plain = results
          .flatMap(({ rows }) => rows)
          .map((row) => Object.values(row).join("|"));
        assert.deepEqual(plain, native.lines);
        assert.equal(results.at(-1).command, "ROLLBACK");
        await unchanged(before);
      }

      const before = await fingerprint();
      const failMigration = `${read(purge)}\nselect points_all_missing_function();\n`;
      const brokenMigration = join(scratch, "broken_migration.sql");
      writeFileSync(brokenMigration, failMigration, "utf8");
      const brokenScript = join(scratch, "broken_check.sql");
      writeFileSync(
        brokenScript,
        template.replace(
          purge,
          relative(root, brokenMigration).replaceAll("\\", "/"),
        ),
        "utf8",
      );
      const broken = runPsql(brokenScript);
      assert.equal(broken.status, 3);
      assert.match(broken.stderr, /charge_purge_migration 42883/);
      assert.deepEqual(broken.lines, appliedSteps(1).slice(0, -1));
      await unchanged(before);

      async function failsAndRollsBack(sql, error) {
        await assert.rejects(db.query(sql), error);
        await assert.rejects(db.query("select 1"), { code: "25P02" });
        await db.query("rollback");
        await unchanged(before);
      }
      await failsAndRollsBack(
        bundleSql((path) => (path === purge ? failMigration : read(path))),
        { code: "42883", message: "charge_purge_migration 42883" },
      );
      await failsAndRollsBack(
        bundleSql((path) =>
          path.endsWith("points_charge_refund_preflight.sql")
            ? `select '{"code":"NOT_READY"}'::jsonb as result;`
            : read(path),
        ),
        { message: "charge_refund_preflight P0001" },
      );
      await failsAndRollsBack(
        bundleSql().replace(
          "do $verify$",
          "grant select (request_key) on public.point_charge_orders to authenticated;\ndo $verify$",
        ),
        { message: "charge_table_acl" },
      );
      await failsAndRollsBack(
        bundleSql().replace(
          "do $verify$",
          "drop index public.point_charge_orders_cancelled_created_idx;\ndo $verify$",
        ),
        { message: "charge_purge_index" },
      );

      // SELECT만 있어서는 KEY SHARE를 쓸 수 없다. 슈퍼유저가 아닌 소유자로 검증한다.
      const ownershipProbe = `
        create role points_lock_probe bypassrls;
        grant usage on schema public, private, auth to points_lock_probe;
        grant select (id) on auth.users to points_lock_probe;
        grant select, insert, update on public.point_accounts to points_lock_probe;
        alter function private.lock_point_account(uuid, boolean) owner to points_lock_probe;
      `;
      const beforeAclCheck = "do $privileges$";
      await failsAndRollsBack(
        bundleSql().replace(beforeAclCheck, ownershipProbe + beforeAclCheck),
        { message: "table_acl private.lock_point_account auth.users LOCK" },
      );
      const withColumnUpdate = await db.query(
        bundleSql().replace(
          beforeAclCheck,
          ownershipProbe +
            "grant update (email) on auth.users to points_lock_probe;\n" +
            beforeAclCheck,
        ),
      );
      assert.equal(withColumnUpdate.at(-1).command, "ROLLBACK");
      await unchanged(before);
    },
  );
}
