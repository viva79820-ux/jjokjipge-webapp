// 예약 부분 색인의 status 철자를 체크 제약과 조회 조건에 대조한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

const migrationFile =
  "../supabase/migrations/20261201161626_reservation_indexes.sql";
const schemaFile =
  "../supabase/migrations/20261102035714_reservations_schema.sql";

const literals = (sql) =>
  [...sql.matchAll(/'([^']+)'/g)].map((match) => match[1]);

const executableSql = (source) =>
  source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

test("예약 부분 색인은 상태 체크와 조회 조건의 철자와 같다", () => {
  const migration = read(migrationFile);
  const schema = read(schemaFile);
  const availability = read("../lib/reservations/availability.ts");
  const actions = read("../lib/reservations/actions.ts");
  const expire = read("../lib/reservations/expire-reservations.ts");
  const executable = executableSql(migration);

  const check = schema.match(
    /status text not null default 'pending_payment' check \(status in \(([^)]+)\)\)/,
  );
  assert.ok(check);
  const allowed = literals(check[1]);
  assert.deepEqual(allowed, [
    "pending_payment",
    "confirmed",
    "completed",
    "cancelled",
  ]);

  assert.match(
    executable,
    /create index if not exists reservations_busy_ends_idx\s+on public\.reservations \(counselor_id, ends_at\)\s+include \(starts_at\)\s+where status in \('pending_payment', 'confirmed'\);/,
  );
  assert.match(
    executable,
    /create index if not exists reservations_pending_created_idx\s+on public\.reservations \(created_at\)\s+where status = 'pending_payment';/,
  );
  assert.equal(executable.match(/create index/g).length, 2);

  const busy = executable.match(
    /reservations_busy_ends_idx[\s\S]*?where status in \(([^)]+)\)/,
  );
  const pending = executable.match(
    /reservations_pending_created_idx[\s\S]*?where status = '([^']+)'/,
  );
  assert.ok(busy);
  assert.ok(pending);
  const busyStatuses = literals(busy[1]);
  assert.deepEqual(busyStatuses, ["pending_payment", "confirmed"]);
  assert.equal(pending[1], "pending_payment");
  for (const status of [...busyStatuses, pending[1]]) {
    assert.ok(allowed.includes(status), status);
  }
  assert.deepEqual(
    literals(executable).filter(
      (status, index, all) => all.indexOf(status) === index,
    ),
    ["pending_payment", "confirmed"],
  );

  assert.match(
    schema,
    /exclude using gist \([\s\S]*?\) where \(status in \('pending_payment', 'confirmed'\)\)/,
  );
  assert.match(availability, /status: "pending_payment" \| "confirmed"/);
  assert.match(availability, /\.eq\("counselor_id", counselorId\)/);
  assert.match(availability, /\.eq\("status", status\)/);
  assert.match(availability, /\.lt\("starts_at"/);
  assert.match(availability, /\.gt\("ends_at"/);
  assert.match(
    availability,
    /occupiedRanges\(counselorId, first, last, "pending_payment", now\)/,
  );
  assert.match(
    availability,
    /occupiedRanges\(counselorId, first, last, "confirmed", now\)/,
  );
  assert.match(
    availability,
    /\.gte\("created_at", pendingWindowStart\(now\.getTime\(\)\)\)/,
  );
  assert.match(actions, /\.eq\("status", "pending_payment"\)/);
  assert.match(actions, /\.gte\("created_at", pendingWindowStart\(now\)\)/);
  assert.match(expire, /\.eq\("status", "pending_payment"\)/);
  assert.match(expire, /\.lt\("created_at", pendingWindowStart\(now\)\)/);

  assert.match(
    migration,
    /트랜잭션 안에서 실행하므로 concurrently는 쓰지 않는다\. 예약 표가 작아 잠금은 짧다\./,
  );
  assert.doesNotMatch(executable, /concurrently/i);
  assert.doesNotMatch(
    executable,
    /\b(?:insert|update|delete|alter|drop|truncate)\b/i,
  );
});
