import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = (file) =>
  readFileSync(
    new URL(`../supabase/migrations/${file}.sql`, import.meta.url),
    "utf8",
  );

const sql = migration("20261209150000_saju_chat_partial_refunds");

test("관리자 앱이 사용할 부분 환불 RPC 인자와 반환 타입을 유지한다", () => {
  const functions = [
    ...sql.matchAll(
      /^create function public\.(\w+)\(([\s\S]*?)\)\s+returns public\.saju_chat_partial_refunds\s+language plpgsql\s+security invoker\s+set search_path = ''/gm,
    ),
  ];
  assert.deepEqual(
    functions.map(([, name, args]) => [name, args.trim().split(/,\s+/)]),
    [
      [
        "prepare_saju_chat_partial_refund",
        [
          "p_order_id uuid",
          "p_refund_id uuid",
          "p_admin_id uuid",
          "p_received_at timestamptz",
          "p_eligibility_basis text",
        ],
      ],
      [
        "apply_saju_chat_partial_refund",
        [
          "p_refund_id uuid",
          "p_payment_id text",
          "p_cancellation_id text",
          "p_cancelled_amount integer",
          "p_cancelled_total integer",
        ],
      ],
      ["void_saju_chat_partial_refund", ["p_refund_id uuid"]],
    ],
  );
  assert.doesNotMatch(
    sql,
    /first_submitted_at|idempotency|submit_saju_chat|advance_saju_chat/i,
  );
});

test("환불 제약과 서버 전용 권한을 설정한다", () => {
  assert.match(
    sql,
    /payment_status not in \('paid', 'refund_pending', 'partially_refunded'\)\s+or \(paid_at is not null and expires_at is not null\)/,
  );
  assert.match(sql, /portone_cancellation_id text unique/);
  assert.match(
    sql,
    /create unique index \w+\s+on public\.saju_chat_partial_refunds \(order_id\) where voided_at is null/,
  );
  assert.match(
    sql,
    /alter table public\.saju_chat_partial_refunds enable row level security/,
  );
  assert.match(
    sql,
    /revoke all on public\.saju_chat_partial_refunds from public, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /grant select, insert, update on public\.saju_chat_partial_refunds to service_role/,
  );
  assert.match(
    sql,
    /revoke all on function[^;]+from public, anon, authenticated, service_role/,
  );
  assert.match(sql, /grant execute on function[^;]+to service_role/);
});

test("전액 환불의 기존 동작을 보존하고 차감·보관 함수는 교체하지 않는다", () => {
  const functionBody = (source) =>
    source
      .match(/function public\.apply_saju_chat_full_refund\([\s\S]*?\$\$;/)[0]
      .replace(/^ *--[^\n]*\n/gm, "")
      .replaceAll("\r\n", "\n");
  assert.equal(
    functionBody(sql),
    functionBody(migration("20261208130000_saju_chat_full_refund")),
  );
  assert.deepEqual(
    [...sql.matchAll(/^create or replace function public\.(\w+)\(/gm)].map(
      ([, name]) => name,
    ),
    ["apply_saju_chat_full_refund"],
  );
});

test("KCP 환불은 기존 포트원 RPC와 트리거에서 수단 조건만 넓힌다", () => {
  const before = migration("20261209170000_saju_chat_bank_transfer").replaceAll(
    "\r\n",
    "\n",
  );
  const after = migration("20261218120000_kcp_payment_method").replaceAll(
    "\r\n",
    "\n",
  );
  const functions = (source) =>
    new Map(
      [
        ...source.matchAll(
          /^create (?:or replace )?function ((?:public|private)\.\w+)\(([\s\S]*?\n\$\$;)/gm,
        ),
      ].map(([, name, body]) => [name, body]),
    );
  const oldFunctions = functions(before);
  const newFunctions = functions(after);
  const trigger = "private.check_saju_chat_refund_payment_method";
  const full = "public.apply_saju_chat_full_refund";
  const partial = "public.apply_saju_chat_partial_refund";
  const cardMethods = "not in ('portone_test', 'kcp_test', 'kcp_live')";

  assert.deepEqual([...newFunctions.keys()], [trigger, partial, full]);
  for (const name of [full, partial]) {
    assert.equal(
      newFunctions.get(name),
      oldFunctions
        .get(name)
        .replace(
          "payment_method <> 'portone_test'",
          `payment_method ${cardMethods}`,
        ),
    );
  }
  assert.equal(
    newFunctions.get(trigger),
    oldFunctions
      .get(trigger)
      .replace(
        "order_method is distinct from 'portone_test' and new.portone_cancellation_id is not null",
        `new.portone_cancellation_id is not null\n      and (order_method is null or order_method ${cardMethods})`,
      ),
  );
  const privileges = [
    "private.check_saju_chat_refund_payment_method()",
    "public.apply_saju_chat_full_refund(uuid, text, integer)",
    "public.apply_saju_chat_partial_refund(uuid, text, text, integer, integer)",
  ].join(",\n  ");
  assert.ok(
    after.includes(
      `revoke all on function\n  ${privileges}\nfrom public, anon, authenticated, service_role;`,
    ),
  );
  assert.ok(
    after.includes(
      `grant execute on function\n  ${privileges}\nto service_role;`,
    ),
  );
});
