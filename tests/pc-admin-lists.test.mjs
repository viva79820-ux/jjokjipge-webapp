import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

const reservations = read("app/admin/(panel)/reservations/page.tsx");
const orders = read("app/admin/(panel)/orders/page.tsx");
const saju = read("app/admin/(panel)/saju-orders/page.tsx");
const sajuDetail = read("app/admin/(panel)/saju-orders/[id]/page.tsx");
const reservationCards = read("components/admin/reservation-cards.tsx");
const orderCards = read("components/admin/order-cards.tsx");
const sajuCards = read("components/admin/saju-order-cards.tsx");
const dashboard = read("app/admin/(panel)/page.tsx");
const reservationControls = read("components/admin/reservation-controls.tsx");
const orderControls = read("components/admin/order-controls.tsx");
const sajuControls = read("components/admin/saju-order-controls.tsx");

const scrollBox =
  "hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface";
const narrowTable = "desk:max-[1279px]:min-w-[1120px]";

test("desk 목록은 한 줄 필터와 표이고 터치 카드 클래스는 남긴다", () => {
  assert.match(reservations, /grid gap-3 @3xl\/app:grid-cols-2/);
  assert.match(
    reservations,
    /desk:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1fr\)_minmax\(0,1\.2fr\)_minmax\(0,1\.2fr\)_minmax\(0,1fr\)_auto_auto\]!/,
  );
  assert.match(reservations, /flex flex-wrap gap-2 desk:contents/);
  assert.match(reservations, /deskTable/);
  assert.match(
    orders,
    /flex flex-col gap-3 @3xl\/app:flex-row @3xl\/app:items-end/,
  );
  assert.match(
    orders,
    /desk:grid-cols-\[minmax\(0,16rem\)_max-content_max-content\]!/,
  );
  assert.match(
    saju,
    /flex flex-col gap-3 @3xl\/app:flex-row @3xl\/app:items-end/,
  );
  assert.match(
    saju,
    /desk:grid-cols-\[minmax\(0,200px\)_minmax\(0,1fr\)_auto_auto\]!/,
  );
  for (const source of [reservationCards, orderCards, sajuCards]) {
    assert.ok(source.includes(scrollBox));
    assert.ok(source.includes(narrowTable));
    assert.match(source, /data-admin-desk-list/);
    assert.match(source, /grid gap-2 @3xl\/app:gap-3/);
    assert.match(
      source,
      /min-w-0 rounded-card border border-border bg-surface p-3 @3xl\/app:p-4/,
    );
  }
  assert.match(reservationCards, /deskTable \? " desk:hidden" : ""/);
  assert.match(orderCards, /grid gap-2 @3xl\/app:gap-3 desk:hidden/);
  assert.match(sajuCards, /grid gap-2 @3xl\/app:gap-3 desk:hidden/);
  assert.equal(reservations.includes("export const dynamic"), false);
  assert.equal(orders.includes("export const dynamic"), false);
  assert.equal(saju.includes("export const dynamic"), false);
});

test("표 열은 지금 카드 정보이고 입금 확인 셋은 주문 상세에 남긴다", () => {
  for (const label of [
    "예약번호",
    "상태",
    "상담 일시",
    "상담사",
    "예약자",
    "상품",
    "금액",
  ])
    assert.ok(reservationCards.includes(`"${label}"`), label);
  for (const label of [
    "주문번호",
    "상태",
    "주문 시각",
    "주문자",
    "금액",
    "송장번호",
  ])
    assert.ok(orderCards.includes(`"${label}"`), label);
  assert.match(orderCards, /타로 상담/);
  assert.match(orderCards, /tracking_number \?\? "없음"/);
  const headers = sajuCards.slice(
    sajuCards.indexOf("const deskHeaders"),
    sajuCards.indexOf("] as const"),
  );
  for (const label of [
    "주문번호",
    "주문 시각",
    "상품명",
    "이름",
    "연락처",
    "금액",
    "결제 방식",
    "결제 상태",
    "입금 기한",
    "결과지",
  ])
    assert.ok(headers.includes(`"${label}"`), label);
  for (const label of ["입금자명", "확인 담당 ID", "입금 확인 시각"])
    assert.equal(headers.includes(label), false, label);
  assert.match(sajuCards, /sajuBankTransferFields\(row\)/);
  assert.match(sajuDetail, /sajuBankTransferFields/);
  assert.match(sajuControls, /입금 확인/);
  assert.match(sajuControls, /환불 완료 표시/);
  assert.match(sajuControls, /실제 환불은 이 화면에서 하지 않습니다/);
  assert.match(reservationControls, /입금 확인 후 예약 확정/);
  assert.match(reservationControls, /확인 후 처리/);
  assert.match(orderControls, /입금 확인/);
  assert.match(orderControls, /배송 중으로 변경/);
  assert.match(orderControls, /확인 후 처리/);
});

test("대시보드 예약 카드는 표로 바꾸지 않는다", () => {
  assert.equal(dashboard.includes("deskTable"), false);
  assert.match(
    dashboard,
    /<ReservationCards rows=\{data\.upcoming\} compact \/>/,
  );
  assert.match(
    dashboard,
    /<ReservationCards rows=\{data\.recent\} compact \/>/,
  );
});
