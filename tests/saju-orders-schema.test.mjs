// SQL 본문 동기화와 주문 스키마 불변 조건을 검사한다. 실제 PostgreSQL 실행은 사전 검사가 담당한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

const migrationFile = "../supabase/migrations/20261203130100_saju_orders.sql";
const preflightFile = "../supabase/tests/saju_orders_preflight.sql";
const rollbackFile = "../supabase/tests/saju_orders_rollback_check.sql";
const kcpMigrationFile =
  "../supabase/migrations/20261218120000_kcp_payment_method.sql";
const kcpPreflightFile = "../supabase/tests/kcp_payment_method_preflight.sql";
const kcpRollbackFile =
  "../supabase/tests/kcp_payment_method_rollback_check.sql";

test("사전 검사는 주문 마이그레이션 전체를 그대로 포함한다", () => {
  const migration = read(migrationFile).trimEnd();
  const preflight = read(preflightFile);

  assert.equal(
    between(
      preflight,
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
    migration,
  );
  assert.match(preflight, /^--[\s\S]*\nrollback;\nbegin;\n/);
  assert.match(preflight, /20261203130000/);
  assert.match(preflight, /SAJU_ORDERS_PREFLIGHT_OK/);
  assert.match(preflight, /detail = baseline::text/);
  assert.doesNotMatch(migration, /create table public\.saju_products/);
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
});

test("마이그레이션은 greatest, least, coalesce, nullif에 스키마 이름을 붙이지 않는다", () => {
  const migration = read(migrationFile);

  assert.doesNotMatch(
    migration,
    /pg_catalog\.(greatest|least|coalesce|nullif)\b/,
  );
});

test("사전 검사의 정확한 마이그레이션 본문은 줄 끝 공백만 빼고 같다", () => {
  const stripLineEndSpace = (source) =>
    source
      .trimEnd()
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/, ""))
      .join("\n");
  const migration = stripLineEndSpace(read(migrationFile));
  const exact = stripLineEndSpace(
    between(
      read(preflightFile),
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
  );

  assert.equal(exact, migration);
});

test("주문·결과지는 RLS, 정책, 익명 권한 없음, 관리자 상태 열만 연다", () => {
  const migration = read(migrationFile);

  assert.match(
    migration,
    /alter table public\.saju_orders enable row level security/,
  );
  assert.match(
    migration,
    /alter table public\.saju_reports enable row level security/,
  );
  assert.match(
    migration,
    /alter table private\.saju_order_counters enable row level security/,
  );
  assert.equal((migration.match(/create policy /g) ?? []).length, 3);
  assert.match(migration, /create policy saju_orders_select_own_or_admin/);
  assert.match(migration, /create policy saju_orders_update_status_admin/);
  assert.match(migration, /create policy saju_reports_select_own_or_admin/);
  assert.match(
    migration,
    /user_id = \(select auth\.uid\(\)\)\s+or \(select private\.is_admin\(\)\)/,
  );
  assert.match(
    migration,
    /revoke all on public\.saju_orders, public\.saju_reports\s+from public, anon, authenticated, service_role;/,
  );
  assert.match(
    migration,
    /revoke all on private\.saju_order_counters\s+from public, anon, authenticated, service_role;/,
  );
  assert.doesNotMatch(migration, /\bgrant\b[^;]*\bto anon\b/i);
  assert.match(
    migration,
    /grant update \(payment_status, report_status\)\s+on public\.saju_orders to authenticated;/,
  );
  assert.match(
    migration,
    /grant select, insert, update\s+on public\.saju_orders, public\.saju_reports to service_role;/,
  );
  assert.doesNotMatch(
    migration,
    /grant\s+[^;]*\bdelete\b[^;]*to service_role/i,
  );
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /security definer/);
  assert.match(migration, /SAJU_ORDERS_ALREADY_EXISTS/);
  assert.match(migration, /SAJU_ORDERS_PREREQUISITE_FAILED/);
});

test("주문번호, 입력 객체, 결제 시각 제약을 고정한다", () => {
  const migration = read(migrationFile);

  assert.match(migration, /order_no text unique not null/);
  assert.match(
    migration,
    /\^A-\[0-9\]\{8\}-\(\[0-9\]\{3\}\[1-9\]\|\[0-9\]\{2\}\[1-9\]\[0-9\]\|\[0-9\]\[1-9\]\[0-9\]\{2\}\|\[1-9\]\[0-9\]\{3,9\}\)\$/,
  );
  assert.match(migration, /Asia\/Seoul/);
  assert.match(migration, /private\.set_saju_order_no/);
  assert.match(migration, /private\.saju_order_counters/);
  assert.match(migration, /jsonb_typeof\(birth_input\) = 'object'/);
  assert.match(migration, /jsonb_typeof\(chart\) = 'object'/);
  assert.match(migration, /jsonb_typeof\(content\) = 'object'/);
  assert.match(migration, /payment_status <> 'paid' or paid_at is not null/);
  assert.match(migration, /expires_at is null or paid_at is not null/);
  assert.match(migration, /\^010-\[0-9\]\{4\}-\[0-9\]\{4\}\$/);
  assert.match(migration, /gender in \('female', 'male'\)/);
  assert.match(migration, /amount between 1 and 10000000/);
  assert.match(migration, /target_year between 2026 and 2100/);
  assert.match(migration, /char_length\(customer_name\) <= 30/);
  assert.match(migration, /char_length\(product_name\) <= 100/);
  assert.match(
    migration,
    /references public\.saju_products\(id\) on delete restrict/,
  );
  assert.match(migration, /references auth\.users\(id\) on delete set null/);
  assert.match(
    migration,
    /references public\.saju_orders\(id\) on delete cascade/,
  );
  assert.match(migration, /'pending', 'paid', 'cancelled', 'refunded'/);
  assert.match(migration, /'portone_test', 'bank_transfer'/);
  assert.match(migration, /'none', 'generating', 'ready', 'failed'/);
  assert.match(migration, /'gemini', 'openai', 'mock'/);
  assert.match(migration, /input_tokens >= 0/);
  assert.match(migration, /output_tokens >= 0/);
  assert.match(migration, /cost_usd is null or cost_usd >= 0/);
});

test("사전 검사와 롤백은 번호, 권한, 임시 사용자, 상품 2행을 고정한다", () => {
  const preflight = read(preflightFile);
  const rollback = read(rollbackFile);

  assert.equal(
    between(preflight, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
    between(rollback, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
  );
  assert.match(preflight, /set local role anon;/i);
  assert.match(preflight, /set local role authenticated;/i);
  assert.match(preflight, /set local role service_role;/i);
  assert.match(preflight, /love-marriage/);
  assert.match(preflight, /-0001/);
  assert.match(preflight, /-0002/);
  assert.match(preflight, /saju-orders-member@example\.invalid/);
  assert.match(preflight, /saju-orders-admin@example\.invalid/);
  assert.match(preflight, /a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/);
  assert.match(preflight, /a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/);
  assert.match(preflight, /익명 주문 조회 차단/);
  assert.match(preflight, /익명 결과지 조회 차단/);
  assert.match(preflight, /회원은 본인 주문과 결과지만 본다/);
  assert.match(preflight, /관리자는 주문과 결과지를 모두 본다/);
  assert.match(preflight, /일반 회원 주문 변경 0행/);
  assert.match(preflight, /잘못된 전화번호 거부/);
  assert.match(preflight, /잘못된 성별 거부/);
  assert.match(preflight, /paid_at 없는 결제 완료 거부/);
  assert.match(preflight, /39800/);
  assert.match(rollback, /baseline jsonb := null;/);
  assert.match(rollback, /SAJU_ORDERS_ROLLBACK_OK/);
  assert.match(rollback, /love-marriage/);
  assert.match(rollback, /newyear/);
  assert.match(rollback, /39800/);
  assert.match(rollback, /임시 사용자·profile·임시 주문 잔존/);
  assert.match(rollback, /saju_products 2행이 그대로가 아님/);
  assert.match(rollback, /20261203130000/);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
});

const insertCallArguments = (source) => {
  const marker = "select pg_temp.saju_orders_insert(";
  const calls = [];

  for (let from = 0; from < source.length;) {
    const start = source.indexOf(marker, from);
    if (start < 0) break;

    const args = [];
    let current = "";
    let depth = 1;
    let quote = false;
    let closed = false;

    for (let index = start + marker.length; index < source.length; index += 1) {
      const char = source[index];

      if (quote) {
        current += char;
        if (char === "'" && source[index + 1] === "'") {
          current += "'";
          index += 1;
        } else if (char === "'") {
          quote = false;
        }
        continue;
      }

      if (char === "'") {
        quote = true;
        current += char;
        continue;
      }
      if (char === "(") {
        depth += 1;
        current += char;
        continue;
      }
      if (char === ")") {
        depth -= 1;
        if (depth === 0) {
          args.push(current.trim());
          closed = true;
          break;
        }
        current += char;
        continue;
      }
      if (char === "," && depth === 1) {
        args.push(current.trim());
        current = "";
        continue;
      }
      current += char;
    }

    if (!closed) {
      throw new Error("saju_orders_insert 호출의 닫는 괄호가 없습니다.");
    }
    calls.push(args);
    from = start + marker.length;
  }

  return calls;
};

test("사전 검사의 주문 삽입은 대상 연도를 smallint로 넘긴다", () => {
  const calls = insertCallArguments(read(preflightFile));

  assert.equal(calls.length, 8);
  for (const args of calls) {
    assert.equal(args.length, 12);
    assert.match(args[6], /^(?:null|\d+)::smallint$/);
  }
});

test("KCP 사전 검사는 건수만 반환하고 롤백 검사는 실제 마이그레이션과 같다", () => {
  const migration = read(kcpMigrationFile);
  const preflight = read(kcpPreflightFile);
  const rollback = read(kcpRollbackFile);

  assert.match(migration, /^--.*\ndo \$prerequisite\$/);
  assert.match(preflight, /KCP_PAYMENT_METHOD_PREFLIGHT_OK/);
  assert.match(preflight, /KCP_PAYMENT_METHOD_PREFLIGHT_FAILED/);
  assert.match(preflight, /count\(\*\)/);
  assert.doesNotMatch(
    preflight,
    /\b(?:insert|update|delete|alter|customer_name|customer_phone|payment_id|email)\b/i,
  );
  assert.equal(
    between(rollback, "-- BEGIN EXACT MIGRATION\n", "\n-- END EXACT MIGRATION"),
    migration.trimEnd(),
  );
  assert.match(rollback, /\nbegin;\n/);
  assert.match(
    rollback,
    /raise exception 'KCP_PAYMENT_METHOD_ROLLBACK_OK';\nend;\n\$verify\$;\s*$/,
  );
  assert.doesNotMatch(rollback, /^\s*commit\s*;/im);
});

test("결과지와 상담권 주문은 KCP 거래번호와 상태를 함께 검사한다", () => {
  const migration = read(kcpMigrationFile);
  const kcpTnoCheck =
    /when payment_method in \('kcp_test', 'kcp_live'\) and payment_status in \('paid', 'refunded'\) then\s+kcp_tno is not null and char_length\(kcp_tno\) between 1 and 200 and kcp_tno ~ '\[\^\[:space:\]\]'\s+else kcp_tno is null/;
  for (const table of ["saju_orders", "saju_chat_orders"]) {
    const ddl = between(migration, `alter table public.${table}\n`, ";\n");
    for (const method of [
      "portone_test",
      "portone_live",
      "bank_transfer",
      "kcp_test",
      "kcp_live",
    ]) {
      assert.ok(ddl.includes(`'${method}'`), `${table}: ${method}`);
    }
    assert.match(ddl, /add column kcp_tno text,/);
    assert.match(ddl, /add column kcp_approval_started_at timestamptz,/);
    assert.match(ddl, kcpTnoCheck);
    assert.ok(
      migration.includes(
        `create unique index ${table}_kcp_tno_uidx\non public.${table} (kcp_tno) where kcp_tno is not null;`,
      ),
    );
    assert.doesNotMatch(ddl, /(?:drop|alter) column payment_id/);
  }
});
