import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(
  new URL(
    "../supabase/migrations/20261209100000_saju_chat_pass_uses.sql",
    import.meta.url,
  ),
  "utf8",
);

test("차감 기록은 대화방·회원 삭제 뒤 남고 상담권을 파기할 때 삭제된다", () => {
  assert.match(sql, /request_id uuid primary key/);
  assert.match(
    sql,
    /pass_id uuid not null references public\.saju_chat_passes \(id\) on delete cascade/,
  );
  assert.match(
    sql,
    /user_id uuid references auth\.users \(id\) on delete set null/,
  );
  assert.match(
    sql,
    /thread_id uuid references public\.saju_chat_threads \(id\) on delete set null/,
  );
  assert.match(
    sql,
    /on public\.saju_chat_pass_uses \(user_id, created_at\)\s+where status = 'consumed'/,
  );
});

test("답변의 요청 연결은 선택 사항이고 한 요청에 한 개만 기록된다", () => {
  assert.match(
    sql,
    /add column pass_request_id uuid\s+references public\.saju_chat_pass_uses \(request_id\) on delete set null/,
  );
  assert.match(
    sql,
    /create unique index \w+\s+on public\.saju_chat_messages \(pass_request_id\)\s+where pass_request_id is not null/,
  );
  assert.equal([...sql.matchAll(/set status = 'committed'/g)].length, 1);
});

test("새 함수 네 개만 만들고 서버 역할에 실행을 허용한다", () => {
  assert.deepEqual(
    [...sql.matchAll(/^create function public\.(\w+)\(/gm)].map(
      ([, name]) => name,
    ),
    [
      "consume_saju_chat_pass_use",
      "save_saju_chat_pass_answer",
      "release_saju_chat_pass_use",
      "settle_stale_saju_chat_pass_uses",
    ],
  );
  assert.equal(
    [...sql.matchAll(/security definer\s+set search_path = ''/g)].length,
    4,
  );
  assert.match(
    sql,
    /alter table public\.saju_chat_pass_uses enable row level security/,
  );
  assert.match(sql, /from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant execute on function[\s\S]+to service_role;/);
  assert.doesNotMatch(sql, /create or replace|create policy/i);
});
