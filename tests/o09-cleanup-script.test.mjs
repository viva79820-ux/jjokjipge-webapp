// 정리 SQL이 대상 조건, 트랜잭션, 기대 행 수 검사를 갖는지 문자열로 확인한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

const cleanup = read("../supabase/scripts/o09_cleanup.sql");
const dryRun = read("../supabase/scripts/o09_cleanup_dryrun.sql");

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
}

function between(source, start, end) {
  const startAt = source.indexOf(start);
  const endAt = source.indexOf(end);
  assert.ok(startAt >= 0 && endAt > startAt);
  return source.slice(startAt + start.length, endAt);
}

function deletes(sql) {
  return [
    ...stripComments(sql).matchAll(
      /\bdelete\s+from\s+public\.([a-z_]+)\b[\s\S]*?;/gi,
    ),
  ].map((match) => ({
    table: match[1],
    statement: match[0],
  }));
}

const inquiryNos = [
  "I-20261127-0001",
  "I-20261126-0001",
  "I-20261106-0002",
  "I-20261106-0001",
];

test("확인용 행 수 쿼리는 실행 파일과 dry-run이 같다", () => {
  assert.equal(
    between(cleanup, "-- BEGIN COUNT SUMMARY\n", "\n-- END COUNT SUMMARY"),
    between(dryRun, "-- BEGIN COUNT SUMMARY\n", "\n-- END COUNT SUMMARY"),
  );
});

test("실행 파일은 하나의 트랜잭션에서 기대 행 수를 검사한다", () => {
  const active = stripComments(cleanup);
  assert.equal(active.match(/\bbegin\s*;/gi).length, 1);
  assert.equal(active.match(/\bcommit\s*;/gi).length, 1);
  assert.match(active, /\braise exception\b/i);
  assert.match(active, /O09_COUNT_MISMATCH reservations expected 1/);
  assert.match(active, /O09_COUNT_MISMATCH reviews expected 1/);
  assert.match(active, /O09_COUNT_MISMATCH order_items expected 1/);
  assert.match(active, /O09_COUNT_MISMATCH inquiries expected 4/);
  assert.match(active, /O09_COUNT_MISMATCH consult_products expected 1/);
  assert.match(active, /O09_COUNT_MISMATCH storage_objects expected 0/);
  assert.match(active, /O09_COUNT_MISMATCH mail_log_tables expected 0/);
  assert.match(active, /O09_DELETE_MISMATCH reviews expected 1/);
  assert.match(active, /O09_DELETE_MISMATCH order_items expected 1/);
  assert.match(active, /O09_DELETE_MISMATCH reservations expected 1/);
  assert.match(active, /O09_DELETE_MISMATCH orders expected 1/);
  assert.match(active, /O09_DELETE_MISMATCH inquiries expected 4/);
  assert.match(active, /O09_DELETE_MISMATCH consult_products expected 1/);
  const firstLock = active.search(/\bfor update\b/i);
  const firstDelete = active.search(/\bdelete\s+from\b/i);
  assert.ok(firstLock >= 0 && firstLock < firstDelete);
});

test("각 DELETE는 번호나 이름 조건을 가진다", () => {
  const statements = deletes(cleanup);
  assert.deepEqual(
    statements.map((item) => item.table),
    [
      "reviews",
      "order_items",
      "reservations",
      "orders",
      "inquiries",
      "consult_products",
    ],
  );

  const byTable = Object.fromEntries(
    statements.map((item) => [item.table, item.statement]),
  );
  assert.match(byTable.reviews, /\bwhere\b/i);
  assert.match(byTable.reviews, /R-20261126-0001/);
  assert.match(byTable.reviews, /\[테스트\] 후기 작성 확인/);
  assert.match(byTable.order_items, /\bwhere\b/i);
  assert.match(byTable.order_items, /O-20261126-0001/);
  assert.match(byTable.reservations, /\bwhere\b/i);
  assert.match(byTable.reservations, /R-20261126-0001/);
  assert.match(byTable.orders, /\bwhere\b/i);
  assert.match(byTable.orders, /O-20261126-0001/);
  assert.match(byTable.inquiries, /\bwhere\b/i);
  for (const inquiryNo of inquiryNos) {
    assert.match(byTable.inquiries, new RegExp(inquiryNo));
  }
  assert.match(byTable.consult_products, /\bwhere\b/i);
  assert.match(byTable.consult_products, /청남/);
  assert.match(byTable.consult_products, /\[테스트\] 사주 상담 30분/);

  const active = stripComments(cleanup);
  assert.doesNotMatch(
    active,
    /\bdelete\s+from\s+(storage\.objects|public\.(products|counselors|profiles|teachers)|auth\.users)\b/i,
  );
  assert.doesNotMatch(active, /viva79820@gmail\.com/);
  assert.match(cleanup, /viva79820@gmail\.com/);
  assert.match(cleanup, /-- delete from public\.teachers/);
});

test("dry-run은 같은 조건의 SELECT만 한다", () => {
  const active = stripComments(dryRun);
  assert.match(active, /\bbegin\s+read\s+only\s*;/i);
  assert.equal(active.match(/\brollback\b/gi).length, 2);
  assert.equal(active.match(/\bcommit\b/gi), null);
  assert.doesNotMatch(active, /\b(delete\s+from|update\s+|insert\s+into)\b/i);
  assert.match(active, /from\s+storage\.objects\b/i);
  assert.match(active, /R-20261126-0001/);
  assert.match(active, /O-20261126-0001/);
  assert.match(active, /\[테스트\] 후기 작성 확인/);
  assert.match(active, /청남/);
  assert.match(active, /\[테스트\] 사주 상담 30분/);
  assert.match(active, /has_answer/);
  for (const inquiryNo of inquiryNos)
    assert.match(active, new RegExp(inquiryNo));
  assert.doesNotMatch(dryRun, /viva79820@gmail\.com/);
});
