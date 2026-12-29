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
    assert.ok(source.includes("desk:contain-layout"));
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
  assert.match(
    reservationCards,
    /row\.payment_method === "points" \? `\$\{amount\}포인트` : `\$\{amount\}원`/,
  );
  assert.equal(reservationCards.includes("reservationAmount(row)"), true);
  assert.match(
    read("lib/admin/reservations.ts"),
    /price,payment_method,cancel_reason/,
  );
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

const reservationDetail = read("app/admin/(panel)/reservations/[id]/page.tsx");
const orderDetail = read("app/admin/(panel)/orders/[id]/page.tsx");
const supportList = read("components/admin/support-list.tsx");
const supportEditor = read("components/admin/support-editor.tsx");
const sajuChat = read("app/admin/(panel)/saju-chat/page.tsx");
const aiUsage = read("components/admin/ai-usage-view.tsx");

test("desk 상세는 정보 8열과 처리 4열이고 터치 카드 간격은 남긴다", () => {
  for (const source of [reservationDetail, orderDetail, sajuDetail]) {
    assert.match(source, /space-y-4 desk:grid desk:min-w-0 desk:grid-cols-12/);
    assert.match(source, /desk:items-start desk:gap-6 desk:space-y-0!/);
    assert.match(source, /data-admin-desk-main/);
    assert.match(source, /data-admin-desk-aside/);
    assert.match(source, /desk:col-span-8 desk:col-start-1 desk:row-start-1/);
    assert.match(
      source,
      /desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9 desk:row-start-1/,
    );
    assert.match(source, /grid gap-3 @3xl\/app:grid-cols-2/);
    assert.equal(
      /export const (dynamic|revalidate|runtime)/.test(source),
      false,
    );
  }
  assert.match(
    reservationDetail,
    /data-admin-desk-aside[\s\S]*<ReservationControls/,
  );
  assert.match(orderDetail, /data-admin-desk-aside[\s\S]*<OrderControls/);
  assert.match(sajuDetail, /data-admin-desk-aside[\s\S]*\{controls\}/);
  assert.match(sajuDetail, /sajuBankTransferFields\(row\)/);
  const transfer = read("lib/admin/saju-orders.ts");
  for (const label of ["입금자명", "확인 담당 ID", "입금 확인 시각"])
    assert.ok(transfer.includes(`"${label}"`), label);
  assert.match(sajuDetail, /desk:hidden">\{controls\}/);
  assert.match(sajuDetail, /className=\{`hidden \$\{aside\}`\}/);
  assert.match(sajuDetail, /desk:order-1/);
});

test("고객센터 목록은 한 줄 필터와 표이고 상세는 본문 8열 처리 4열이다", () => {
  assert.match(
    supportList,
    /desk:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1fr\)_max-content\]!/,
  );
  assert.match(supportList, /space-y-3 desk:hidden/);
  assert.ok(supportList.includes(scrollBox));
  assert.ok(supportList.includes("desk:contain-layout"));
  assert.ok(supportList.includes(narrowTable));
  for (const label of ["문의번호", "이름", "접수 시각", "질문", "표시 순서"])
    assert.ok(supportList.includes(`"${label}"`), label);
  assert.match(supportEditor, /data-admin-desk-main/);
  assert.match(supportEditor, /data-admin-desk-aside/);
  assert.match(
    supportEditor,
    /desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9/,
  );
  const aside = supportEditor.slice(
    supportEditor.indexOf("data-admin-desk-aside"),
  );
  assert.match(aside, /상태/);
  assert.match(aside, /저장 전 확인/);
  assert.match(aside, /FAQ 삭제/);
  const fields = supportEditor.slice(
    supportEditor.indexOf("<fieldset"),
    supportEditor.indexOf("</fieldset>"),
  );
  assert.ok(fields.includes('name="answer"'));
  assert.ok(fields.indexOf("공개") < fields.indexOf('name="answer"'));
  assert.equal(
    /export const (dynamic|revalidate|runtime)/.test(supportEditor),
    false,
  );
});

test("AI 대화 상담권은 표이고 입금·환불 폼은 오른쪽이나 행 안에 둔다", () => {
  assert.match(
    sajuChat,
    /desk:grid-cols-\[minmax\(0,16rem\)_max-content_max-content\]!/,
  );
  assert.match(sajuChat, /grid gap-2 @3xl\/app:gap-3 desk:hidden/);
  assert.ok(sajuChat.includes(scrollBox));
  assert.ok(sajuChat.includes(narrowTable));
  for (const label of [
    "상담권 번호",
    "사용/전체 질문",
    "남은 상태",
    "주문 번호",
    "입금자명",
  ])
    assert.ok(sajuChat.includes(`"${label}"`), label);
  assert.match(sajuChat, /data-admin-desk-aside[\s\S]*<DepositForm/);
  assert.match(sajuChat, /data-admin-desk-aside[\s\S]*<BankRefundForm/);
  assert.match(
    sajuChat,
    /data-admin-desk-aside[\s\S]*<SajuChatPartialRefundForm/,
  );
  assert.match(sajuChat, /data-admin-desk-aside[\s\S]*<SajuChatRefundForm/);
  assert.match(sajuChat, /colSpan=\{6\}[\s\S]*<DepositForm/);
  assert.match(
    sajuChat,
    /canReflectSajuChatFullRefund\(order\) && \(\s*<SajuChatRefundForm/,
  );
  assert.equal(sajuChat.includes("환불 처리"), false);
  assert.equal(
    /export const (dynamic|revalidate|runtime)/.test(sajuChat),
    false,
  );
});

test("AI 사용량 숫자 카드는 한 줄이고 최근 호출 표는 가로 스크롤 상자에 둔다", () => {
  assert.match(aiUsage, /grid gap-3 desk:grid-cols-3/);
  assert.match(aiUsage, /grid gap-3 desk:hidden/);
  assert.ok(aiUsage.includes(scrollBox));
  assert.ok(aiUsage.includes(narrowTable));
  assert.match(aiUsage, /desk:overflow-x-auto/);
  for (const label of ["시각", "입력 토큰", "주문번호"])
    assert.ok(aiUsage.includes(`"${label}"`), label);
  assert.ok(aiUsage.includes("날짜"));
  assert.ok(aiUsage.includes("호출 수"));
  assert.equal(
    /export const (dynamic|revalidate|runtime)/.test(aiUsage),
    false,
  );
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

test("desk 목록 제목과 상태 배지는 시안 값만 더한다", () => {
  const badge = read("components/ui/badge.tsx");
  const desk = read("components/admin/dashboard-desk.tsx");
  const rules = read("lib/admin/saju-order-rules.ts");
  const support = read("components/admin/support-list.tsx");
  const usage = read("components/admin/ai-usage-view.tsx");
  const chat = read("app/admin/(panel)/saju-chat/page.tsx");
  const products = read("components/products/pages.tsx");
  const contents = read("components/contents/pages.tsx");
  const title = "desk:text-[28px] desk:leading-9 desk:font-extrabold";
  const hasTitle = (source) => assert.ok(source.includes(title));
  assert.match(badge, /tone === "halo"[\s\S]*font-extrabold text-foreground/);
  assert.match(badge, /tone === "brand"[\s\S]*font-bold text-brand/);
  assert.match(
    badge,
    /tone === "wait"[\s\S]*bg-halo px-2 py-1 text-fine font-bold text-foreground/,
  );
  assert.match(
    badge,
    /tone === "confirmed"[\s\S]*bg-brand px-2 py-1 text-fine font-bold text-on-brand/,
  );
  assert.match(
    badge,
    /tone === "quiet"[\s\S]*bg-background px-2 py-1 text-fine font-bold text-muted/,
  );
  assert.match(
    badge,
    /tone === "done"[\s\S]*bg-brand-soft px-2 py-1 text-fine font-bold text-brand-deep/,
  );
  assert.match(
    badge,
    /: "bg-brand-soft px-2 py-1 text-fine font-semibold text-brand-deep"/,
  );
  assert.match(rules, /export function sajuStatusBadgeTone/);
  assert.match(reservationCards, /reservationStatusTone/);
  assert.match(reservationCards, /<Badge>\{statusText\(row\)\}<\/Badge>/);
  assert.match(reservationCards, /카드 결제 대기/);
  assert.match(
    reservationCards,
    /label === "입금 대기" \|\| label === "카드 결제 대기"/,
  );
  assert.match(
    read("components/admin/dashboard-desk.tsx"),
    /statusText\(row\)/,
  );
  assert.equal(
    read("components/admin/dashboard-desk.tsx").includes("카드 결제 대기"),
    false,
  );
  assert.match(sajuCards, /text-fine font-bold text-muted/);
  assert.match(sajuCards, /sajuStatusBadgeTone/);
  assert.match(orderCards, /tone="quiet"/);
  assert.match(orderCards, /<OrderStatusBadge status=\{row\.status\} \/>/);
  assert.match(desk, /text-\[28px\] leading-9 font-extrabold/);
  assert.match(desk, /text-\[32px\] leading-10 font-extrabold/);
  assert.match(desk, /text-\[16px\] leading-6 font-bold/);
  assert.match(desk, /text-\[18px\] leading-7 font-bold/);
  assert.match(desk, /h-9! min-h-9!/);
  assert.match(desk, /border-border!/);
  assert.match(desk, /text-caption! font-semibold!/);
  assert.match(desk, /text-foreground!/);
  hasTitle(reservations);
  hasTitle(saju);
  hasTitle(orders);
  assert.match(support, /kind === "faqs"[\s\S]*text-xl font-bold/);
  hasTitle(support);
  assert.ok(usage.includes("desk:text-[28px] desk:leading-9"));
  hasTitle(chat);
  assert.ok(products.includes("desk:text-[28px] desk:leading-9"));
  assert.ok(products.includes("desk:text-[32px] desk:leading-10"));
  assert.ok(contents.includes("desk:text-[32px] desk:leading-10"));
  hasTitle(contents);
});
