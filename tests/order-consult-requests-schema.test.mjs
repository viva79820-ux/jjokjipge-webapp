import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readMigration = (name) =>
  readFileSync(
    new URL(`../supabase/migrations/${name}.sql`, import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n");
const migration = readMigration("20261209130000_order_consult_requests");
const existing = readMigration("20261125004138_orders_schema");

test("상담 주문은 기존 주문 RPC 인자와 반환 형식을 유지한다", () => {
  const signature = (sql, schema, name) => {
    const [, args, result] = sql.match(
      new RegExp(
        `create function ${schema}\\.${name}\\(([\\s\\S]*?)\\)\\nreturns table \\(([\\s\\S]*?)\\)`,
      ),
    );
    return { args, result };
  };
  const order = signature(existing, "public", "create_shop_order");
  for (const schema of ["private", "public"]) {
    const consult = signature(migration, schema, "create_shop_consult_order");
    assert.equal(consult.result, order.result);
    assert.equal(
      consult.args,
      `${order.args.trimEnd()},\n  p_birth_date text,\n  p_calendar text,\n  p_birth_time time,\n  p_gender text,\n  p_question text\n`,
    );
  }
  assert.doesNotMatch(
    migration,
    /^(?:create|alter|drop) (?:or replace )?function (?:private|public)\.(?:create_shop_order|order_request_matches|enforce_order_transition)\(/im,
  );
});

test("상담 정보는 주문당 한 행이며 RLS와 파기 기준을 선언한다", () => {
  assert.match(
    migration,
    /order_id uuid primary key references public\.orders\(id\) on delete cascade/,
  );
  assert.match(migration, /\bbirth_date text not null,/);
  assert.match(
    migration,
    /alter table public\.order_consult_requests enable row level security;/,
  );
  assert.match(
    migration,
    /for select to authenticated\s+using \(\(select private\.is_admin\(\)\)\);/,
  );
  assert.match(migration, /where created_at < p_before;/);
  assert.match(migration, /-- 되돌리기[\s\S]*저장된 상담 정보가 모두 지워진다/);
});

test("생년월일 검사 함수는 문자열을 받고 immutable을 유지한다", () => {
  assert.match(
    migration,
    /create function private\.is_valid_order_consult_request\(\s*p_birth_date text,[\s\S]*?\)\s*returns boolean\s+language \w+\s+immutable\b/,
  );
});
