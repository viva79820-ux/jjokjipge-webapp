import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(
  new URL(
    "../supabase/migrations/20261209140000_saju_chat_pass_use_begin.sql",
    import.meta.url,
  ),
  "utf8",
);

test("기존 스키마를 건드리지 않고 처리 시작 함수만 추가한다", () => {
  assert.deepEqual(
    [...sql.matchAll(/^(?:create|alter|drop) .+$/gm)].map(([line]) => line),
    ["create function public.begin_saju_chat_pass_use("],
  );
  assert.match(
    sql,
    /\(\s*p_request_id uuid,\s*p_user_id uuid,\s*p_thread_id uuid,\s*p_now timestamptz default pg_catalog\.now\(\)\s*\)\s*returns table \(pass_id uuid, remaining integer, use_state text\)/,
  );
  assert.match(
    sql.trimEnd(),
    /-- drop function public\.begin_saju_chat_pass_use\(uuid, uuid, uuid, timestamptz\);$/,
  );
});

test("기존 차감과 같은 요청 잠금에서 재호출 여부를 먼저 확인한다", () => {
  const lock =
    /perform pg_catalog\.pg_advisory_xact_lock\(\s*pg_catalog\.hashtextextended\('saju_chat_pass_use:' \|\| p_request_id::text, 0\)\s*\);/;
  assert.match(sql, lock);
  assert.ok(sql.search(lock) < sql.indexOf("where uses.request_id ="));
  assert.match(
    sql,
    /if found then[\s\S]+return;\s+end if;\s+return query\s+select consumed\.pass_id, consumed\.remaining, 'started'::text\s+from public\.consume_saju_chat_pass_use\(p_request_id, p_user_id, p_thread_id, p_now\)/,
  );
});

test("빈 검색 경로에서 실행하며 서버 역할에만 실행을 허용한다", () => {
  assert.match(sql, /security definer\s+set search_path = ''/);
  assert.match(
    sql,
    /revoke all on function public\.begin_saju_chat_pass_use\(uuid, uuid, uuid, timestamptz\)\s+from public, anon, authenticated, service_role;/,
  );
  assert.match(
    sql,
    /grant execute on function public\.begin_saju_chat_pass_use\(uuid, uuid, uuid, timestamptz\)\s+to service_role;/,
  );
});
