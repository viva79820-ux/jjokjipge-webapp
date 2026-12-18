import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = readSql("migrations/20261218200000_shop_booking_kcp");
const preflight = readSql("tests/shop_booking_kcp_preflight");
const rollback = readSql("tests/shop_booking_kcp_rollback_check");

const check = (name) =>
  migration.match(
    new RegExp(`add constraint ${name}\\s+check \\(([\\s\\S]*?)\\n  \\)`),
  )?.[1] ?? "";

test("무통장 기본값과 기존 예약 card를 유지하며 결제수단 제약 이름을 조회한다", () => {
  assert.match(
    migration,
    /add column payment_method text not null default 'bank_transfer'/,
  );
  assert.match(
    migration,
    /constraint orders_payment_method_check\s+check \(payment_method in \('bank_transfer', 'kcp_test', 'kcp_live'\)\)/,
  );
  assert.match(
    migration,
    /constraint reservations_payment_method_check\s+check \(payment_method in \('bank_transfer', 'card', 'kcp_test', 'kcp_live'\)\)/,
  );
  assert.match(migration, /c\.conkey = array\[a\.attnum\]/);
  assert.match(migration, /drop constraint %I', v_check/);
  assert.doesNotMatch(migration, /^(update|delete from) public\./im);
  assert.doesNotMatch(migration, /\bexclude\b|enforce_order_transition/i);
});

test("상점 주문번호와 상태별 거래번호 검사에서 NULL을 명시하고 부분 유일 인덱스를 둔다", () => {
  for (const [table, prefix, paidStates, paidAt] of [
    [
      "orders",
      "s",
      "'payment_confirmed', 'shipping', 'completed'",
      "payment_confirmed_at",
    ],
    ["reservations", "b", "'confirmed', 'completed'", "confirmed_at"],
  ]) {
    const fields = check(`${table}_kcp_fields_check`);
    assert.ok(
      fields.includes(
        `kcp_order_no is not null and kcp_order_no = '${prefix}' || replace(id::text, '-', '')`,
      ),
    );
    assert.match(
      fields,
      /else\s+kcp_order_no is null and kcp_approval_started_at is null/,
    );
    const tno = check(`${table}_kcp_tno_check`);
    assert.match(
      tno,
      new RegExp(
        `when payment_method in \\('kcp_test', 'kcp_live'\\) and \\(\\s+status in \\(${paidStates}\\)\\s+or \\(status = 'cancelled' and ${paidAt} is not null\\)\\s+\\) then`,
      ),
    );
    assert.match(
      tno,
      /kcp_tno is not null and char_length\(kcp_tno\) between 1 and 200/,
    );
    assert.match(tno, /else kcp_tno is null/);
    for (const field of ["kcp_order_no", "kcp_tno"]) {
      assert.match(
        migration,
        new RegExp(
          `create unique index ${table}_${field}_uidx on public\\.${table} \\(${field}\\)\\s+where ${field} is not null;`,
        ),
      );
    }
  }
});

test("예약 시간 점유와 부분·전액 환불 증빙은 정해진 상태에서만 허용한다", () => {
  assert.match(
    check("reservations_kcp_hold_check"),
    /when payment_method in \('kcp_test', 'kcp_live'\) and status = 'pending_payment' then\s+kcp_hold_until is not null and kcp_hold_until > created_at and depositor_name is null\s+else kcp_hold_until is null/,
  );
  for (const [table, amount] of [
    ["orders", "total"],
    ["reservations", "price"],
  ]) {
    const refund = check(`${table}_kcp_refund_check`);
    assert.ok(refund.includes(`kcp_refunded_amount = ${amount}`));
    assert.match(
      refund,
      /status = 'cancelled' then\s+kcp_cancel_receipt is null/,
    );
    assert.ok(
      refund.includes(
        `kcp_refunded_amount > 0 and kcp_refunded_amount < ${amount}`,
      ),
    );
    assert.match(refund, /kcp_cancel_receipt is not null/);
  }

  const [fullRefund] = migration.match(
    /if v_refunded = v_order\.total then[\s\S]*?(?=\n  else)/,
  );
  assert.match(fullRefund, /set status = 'cancelled'/);
  assert.match(fullRefund, /kcp_cancel_receipt = null/);
  assert.doesNotMatch(fullRefund, /\bkcp_tno\s*=/);
});

test("카드 RPC만 service_role로 열고 orders 직접 쓰기는 열지 않는다", () => {
  const [, revoked, granted] = migration.match(
    /revoke all on function\n([\s\S]*?)\nfrom public, anon, authenticated, service_role;\n\ngrant execute on function\n([\s\S]*?)\nto service_role;/,
  );
  assert.equal(granted, revoked);
  for (const [, name] of revoked.matchAll(/public\.(\w+)\(/g)) {
    assert.match(
      migration,
      new RegExp(
        `create function public\\.${name}\\([\\s\\S]*?\\nlanguage plpgsql\\nsecurity definer\\nset search_path = ''\\n`,
      ),
    );
  }
  assert.equal([...revoked.matchAll(/public\./g)].length, 6);
  assert.match(
    migration,
    /has_any_column_privilege\('service_role', 'public\.orders', 'INSERT, UPDATE'\)/,
  );
  assert.match(
    migration,
    /alter policy orders_update_status_admin on public\.orders\s+with check \(\s+\(select private\.is_admin\(\)\)\s+and \(payment_method = 'bank_transfer' or status <> 'cancelled'\)/,
  );
  assert.doesNotMatch(migration, /grant [^;]* on (?:table )?public\.orders\b/i);
});

test("사전 검사는 건수만 담고 롤백 검사는 실제 마이그레이션과 동일하다", () => {
  assert.doesNotMatch(
    preflight.replace(/'(?:''|[^'])*'/g, "''"),
    /\b(insert|update|delete|alter|drop)\b/i,
  );
  assert.match(
    preflight,
    /'card', count\(\*\) filter \(where payment_method = 'card'\)/,
  );
  assert.match(preflight, /'orders_by_status', order_counts\.by_status/);
  assert.match(rollback, /^--.*\nbegin;/ms);
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
  assert.match(
    rollback,
    /raise exception 'SHOP_BOOKING_KCP_ROLLBACK_OK';\nend \$\$;$/,
  );
});
