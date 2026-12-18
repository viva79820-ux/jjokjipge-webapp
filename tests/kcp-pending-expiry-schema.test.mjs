import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = readSql("migrations/20261218230000_kcp_pending_expiry");
const preflight = readSql("tests/kcp_pending_expiry_preflight");
const rollback = readSql("tests/kcp_pending_expiry_rollback_check");
const functions = [
  [
    "expire_saju_kcp_pending_orders",
    "saju_orders",
    "payment_status",
    "pending",
  ],
  [
    "expire_saju_chat_kcp_pending_orders",
    "saju_chat_orders",
    "payment_status",
    "pending",
  ],
  ["expire_shop_kcp_pending_orders", "orders", "status", "pending_payment"],
];
const compact = (sql) => sql.replace(/\s+/g, " ").trim();
const expiryWhere = (column, status, now) =>
  compact(`
    where payment_method in ('kcp_test', 'kcp_live')
      and ${column} = '${status}'
      and kcp_tno is null
      and kcp_approval_started_at is null
      and created_at <= ${now} - interval '1 hour'
  `);

for (const [name, table, column, status] of functions) {
  test(`${name}: 승인 전 카드 대기만 1시간에 취소하고 건수를 반환한다`, () => {
    const signature = `create function public.${name}(p_now timestamptz)`;
    const block = migration.split(signature)[1]?.split("\n$$;")[0];
    assert.ok(block, signature);
    assert.match(
      block,
      /^\nreturns integer\nlanguage plpgsql\nsecurity definer\nset search_path = ''\n/,
    );
    assert.match(
      block,
      /if p_now is null or not pg_catalog\.isfinite\(p_now\)/,
    );
    assert.equal(
      compact(block.match(/update public\.[\s\S]*?;/)[0]),
      `update public.${table} set ${column} = 'cancelled' ${expiryWhere(column, status, "p_now")};`,
    );
    assert.match(
      block,
      /get diagnostics cancelled_count = row_count;\s+return cancelled_count;/,
    );
    assert.ok(
      compact(preflight).includes(
        `select count(*) from public.${table} ${expiryWhere(column, status, "pg_catalog.now()")}`,
      ),
    );
  });
}

test("정해진 함수 세 개만 추가하고 service_role에만 실행 권한을 준다", () => {
  const sql = migration.replace(/^--.*$/gm, "");
  const signatures = functions
    .map(([name]) => `public.${name}(timestamptz)`)
    .join(", ");
  assert.equal([...sql.matchAll(/^create function /gm)].length, 3);
  assert.doesNotMatch(sql, /\b(?:alter|drop)\b/i);
  assert.deepEqual(
    [...sql.matchAll(/^(?:revoke|grant) [\s\S]*?;/gm)].map(([acl]) =>
      compact(acl),
    ),
    [
      `revoke all on function ${signatures} from public, anon, authenticated, service_role;`,
      `grant execute on function ${signatures} to service_role;`,
    ],
  );
  for (const [name] of functions) {
    assert.ok(
      migration.includes(`-- drop function public.${name}(timestamptz);`),
    );
  }
});

test("사전 검사는 읽기 전용이고 롤백 검사는 실제 마이그레이션 전체를 되돌린다", () => {
  assert.doesNotMatch(preflight, /\b(?:insert|update|delete|alter|drop)\b/i);
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
  assert.match(
    rollback,
    /^rollback;\n\ndo \$verify_rollback\$[\s\S]*KCP_PENDING_EXPIRY_ROLLBACK_OK/m,
  );
});
