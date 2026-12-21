import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { maskReviewAuthor } from "../lib/reviews/rules.ts";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = read(
  "supabase/migrations/20261221120000_security_hardening.sql",
);
const preflight = read("supabase/tests/security_hardening_preflight.sql");
const rollback = read("supabase/tests/security_hardening_rollback_check.sql");

test("PostgreSQL 트리거와 TypeScript 기준 함수의 마스킹 규칙이 같다", () => {
  const rollbackChecks = rollback.split("-- END EXACT MIGRATION\n")[1];
  assert.match(
    rollbackChecks,
    /on pg_temp\.security_hardening_mask_cases\s+for each row execute function private\.set_review_author_name_masked\(\)/,
  );
  assert.match(
    rollbackChecks,
    /from pg_temp\.security_hardening_mask_cases\s+where author_name_masked is distinct from expected/,
  );
  const cases = JSON.parse(rollbackChecks.split("$mask_cases$")[1]);
  assert.equal(cases.length, 12);
  for (const [name, expected] of cases) {
    assert.equal(maskReviewAuthor(name), expected, JSON.stringify(name));
  }
  assert.match(
    migration,
    /before insert or update on public\.reviews\s+for each row execute function private\.set_review_author_name_masked\(\)/,
  );
  assert.match(
    migration,
    /grant select \(author_name_masked\) on public\.reviews to anon, authenticated/,
  );
  assert.doesNotMatch(migration, /revoke [^;]*on public\.reviews/);
});

test("미동의 공개 행은 건수만 검사하고, 위반 시 스키마 변경 전에 중단한다", () => {
  const violationFilter =
    /from public\.reviews\s+where is_published is true and publish_consent is distinct from true/;
  assert.match(preflight, violationFilter);
  assert.match(migration.split("alter table")[0], violationFilter);
  assert.match(
    migration.split("alter table")[0],
    /if violation_count <> 0 then\s+raise exception 'SECURITY_HARDENING_PUBLISHED_WITHOUT_CONSENT: %'/,
  );
  assert.match(
    migration,
    /check \(not is_published or \(publish_consent is not null and publish_consent = true\)\)/,
  );
  assert.doesNotMatch(
    preflight,
    /\b(?:insert|update|delete|alter|drop)\b|select\s+(?:\*|author_name|author_id|body)\b/i,
  );
});

test("예약 카운터 RLS와 서비스 역할 전용 KCP 승인 해제를 추가한다", () => {
  assert.match(
    migration,
    /alter table private\.reservation_counters enable row level security;/,
  );
  assert.match(
    migration,
    /release_shop_kcp_approval\(p_order_no text\)\s+returns boolean\s+language plpgsql\s+security definer\s+set search_path = ''/,
  );
  assert.match(
    migration,
    /update public\.orders\s+set kcp_approval_started_at = null\s+where kcp_order_no = p_order_no\s+and status = 'pending_payment'\s+and kcp_tno is null\s+and kcp_approval_started_at is not null;\s+return found;/,
  );
  assert.match(
    migration,
    /revoke all on function public\.release_shop_kcp_approval\(text\)\s+from public, anon, authenticated, service_role;\s+grant execute on function public\.release_shop_kcp_approval\(text\) to service_role;/,
  );
});

test("롤백 검사는 실제 마이그레이션 전체를 한 트랜잭션에서 되돌린다", () => {
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.match(rollback, /^begin;/m);
  assert.match(rollback, /^rollback;\n\ndo \$verify_rollback\$/m);
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
});
