// SQL 본문과 서버 전용 권한을 검사한다. 운영 데이터베이스에는 적용하지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

const migrationFile =
  "../supabase/migrations/20261214150000_saju_email_sends.sql";

const forbiddenColumns = [
  "email",
  "recipient",
  "name",
  "phone",
  "birth",
  "contact",
  "body",
  "subject",
  "content",
];

function tableBody(sql, name) {
  const marker = `create table public.${name} (`;
  const start = sql.indexOf(marker);
  assert.notEqual(start, -1, name);
  const rest = sql.slice(start + marker.length);
  const end = rest.indexOf("\n);");
  assert.notEqual(end, -1, name);
  return rest.slice(0, end);
}

function columnNames(body) {
  return [...body.matchAll(/^  ([a-z_]+) /gm)]
    .map((match) => match[1])
    .filter((name) => name !== "constraint");
}

test("이메일 발송 기록은 해시만 담고 서버만 읽고 쓰고 지운다", () => {
  const migration = read(migrationFile);
  const columns = columnNames(tableBody(migration, "saju_email_sends"));

  assert.deepEqual(columns, [
    "id",
    "kind",
    "order_id",
    "client_key_hash",
    "recipient_hash",
    "created_at",
  ]);
  for (const name of forbiddenColumns) {
    assert.equal(columns.includes(name), false, name);
  }

  assert.equal((migration.match(/create table /g) ?? []).length, 1);
  assert.equal(
    (migration.match(/generated always as identity primary key/g) ?? []).length,
    1,
  );
  assert.match(migration, /kind in \('report', 'preview'\)/);
  assert.match(
    migration,
    /order_id uuid null references public\.saju_orders\(id\) on delete cascade/,
  );
  assert.match(
    migration,
    /\(kind = 'report' and order_id is not null\)\s+or \(kind = 'preview' and order_id is null\)/,
  );
  assert.equal((migration.match(/~ '\^\[0-9a-f\]\{64\}\$'/g) ?? []).length, 2);
  assert.match(
    migration,
    /create index saju_email_sends_client_key_created_idx\non public\.saju_email_sends \(client_key_hash, created_at\);/,
  );
  assert.match(
    migration,
    /create index saju_email_sends_recipient_created_idx\non public\.saju_email_sends \(recipient_hash, created_at\);/,
  );
  assert.match(
    migration,
    /create index saju_email_sends_order_id_created_idx\non public\.saju_email_sends \(order_id, created_at\);/,
  );
  assert.match(
    migration,
    /alter table public\.saju_email_sends enable row level security;/,
  );
  assert.equal((migration.match(/create policy /g) ?? []).length, 0);
  assert.match(migration, /message = 'SAJU_EMAIL_SENDS_ALREADY_EXISTS'/);
  assert.match(migration, /SAJU_EMAIL_SENDS_PREREQUISITE_FAILED/);
  assert.match(migration, /public\.saju_orders RLS 비활성/);
  assert.match(migration, /to_regclass\('public\.saju_orders'\) is null/);
  assert.match(migration, /to_regrole\('anon'\) is null/);
  assert.match(migration, /to_regrole\('authenticated'\) is null/);
  assert.match(migration, /to_regrole\('service_role'\) is null/);
  assert.match(migration, /purge_saju_retention은 바꾸지 않는다/);
  assert.doesNotMatch(migration, /create function/i);
  assert.doesNotMatch(migration, /create or replace function/i);
  assert.doesNotMatch(
    migration,
    /(?:drop|alter|replace) function public\.purge_saju_retention/i,
  );
  assert.doesNotMatch(migration, /create trigger/i);
  assert.doesNotMatch(migration, /security definer/i);
  assert.doesNotMatch(migration, /\bjsonb\b/i);
  assert.doesNotMatch(migration, /\bbytea\b/i);
  assert.doesNotMatch(migration, /\bemail\b/i);
  assert.doesNotMatch(migration, /@/);
  assert.doesNotMatch(
    migration,
    /\bcreate\s+(?:table|index)\s+if\s+not\s+exists\b/i,
  );
  assert.doesNotMatch(migration, /on delete set null/i);
  assert.doesNotMatch(migration, /\bgrant\b[^;]*\bupdate\b/i);

  const grants = migration.match(/\bgrant\b[^;]*;/gi) ?? [];
  assert.deepEqual(grants, [
    "grant select, insert, delete on public.saju_email_sends to service_role;",
    "grant usage on sequence public.saju_email_sends_id_seq to service_role;",
  ]);
  for (const grant of grants) {
    assert.doesNotMatch(grant, /\bto anon\b/);
    assert.doesNotMatch(grant, /\bto authenticated\b/);
    assert.doesNotMatch(grant, /\bto public\b/);
  }
  assert.match(
    migration,
    /revoke all on public\.saju_email_sends\nfrom public, anon, authenticated, service_role;/,
  );
  assert.match(
    migration,
    /revoke all on sequence public\.saju_email_sends_id_seq\nfrom public, anon, authenticated, service_role;/,
  );
});
