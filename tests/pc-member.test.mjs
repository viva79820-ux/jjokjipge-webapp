import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const login = read("../app/(site)/login/page.tsx");
const signup = read("../app/(site)/signup/page.tsx");
const mypage = read("../app/(site)/mypage/page.tsx");
const authScreen = read("../components/member-auth/auth-screen.tsx");
const signupForm = read("../components/member-auth/signup-form.tsx");
const frame = read("../components/member-auth/mypage-skeleton.tsx");
const nav = read("../components/member-auth/logout-form.tsx");
const reservations = read("../components/member-auth/reservation-history.tsx");
const orders = read("../components/member-auth/order-history.tsx");
const profile = read("../components/member-auth/profile-form.tsx");
const styles = read("../components/member-auth/styles.ts");
const shell = [
  "desk:mx-auto",
  "desk:box-content",
  "desk:max-w-[1200px]",
  "desk:px-10",
];

test("로그인·가입·마이페이지 최상위만 넓은 화면으로 연다", () => {
  for (const token of shell) assert.ok(styles.includes(token), token);
  for (const source of [login, signup, frame]) {
    assert.ok(source.includes("data-pc-wide"));
    assert.ok(source.includes("pcMemberFrame"));
  }
  assert.match(authScreen, /desk:hidden/);
  assert.equal(login.includes("desk:w-full"), false);
  assert.equal(signup.includes("desk:w-full"), false);
  assert.equal(frame.includes("desk:w-full"), false);
  for (const path of [
    "../app/(site)/forgot-password/page.tsx",
    "../app/(site)/mypage/withdraw/page.tsx",
    "../app/(site)/mypage/orders/[orderNo]/page.tsx",
    "../app/(site)/mypage/reviews/new/page.tsx",
    "../app/(site)/mypage/reviews/new/[reservationId]/page.tsx",
    "../app/(site)/mypage/reviews/[reviewId]/edit/page.tsx",
    "../app/(site)/mypage/lectures/page.tsx",
  ]) {
    assert.equal(read(path).includes("data-pc-wide"), false, path);
  }
});

test("로그인은 480 카드와 360 안내를 나란히 두고 모바일 여백을 남긴다", () => {
  assert.match(login, /desk:w-\[480px\]/);
  assert.match(login, /desk:w-\[360px\]/);
  assert.match(login, /desk:gap-6/);
  assert.match(login, /회원이 아니어도 괜찮아요/);
  assert.match(login, /비회원 예약/);
  assert.match(login, /예약 조회/);
  assert.match(login, /href="\/consult"/);
  assert.match(login, /href="\/booking\/lookup"/);
  assert.match(login, /gap-4 pt-4/);
  assert.match(login, /px-5/);
  assert.match(authScreen, /px-5 @3xl\/app:px-6/);
});

test("회원가입은 640 카드에서 이름·이메일과 비밀번호를 2칸으로 둔다", () => {
  assert.match(signup, /desk:w-\[640px\]/);
  assert.match(signupForm, /desk:grid desk:grid-cols-2/);
  assert.match(signupForm, /desk:col-span-2/);
  assert.match(signupForm, /약관 동의/);
  assert.match(signupForm, /가입하고 인증 메일 받기/);
  assert.match(signup, /gap-5 pt-6/);
  assert.equal(signupForm.includes("김하늘"), false);
});

test("마이페이지 메뉴는 기존 구역과 주소로 가고 예약·주문은 표다", () => {
  assert.match(nav, /aria-label="마이페이지 메뉴"/);
  assert.match(nav, /desk:w-\[240px\]/);
  assert.match(nav, /desk:top-\[96px\]/);
  for (const label of [
    "예약·상담 내역",
    "주문·배송 내역",
    "내 후기",
    "내 문의",
    "회원정보",
  ]) {
    assert.ok(nav.includes(label), label);
  }
  assert.match(nav, /#member-reservations/);
  assert.match(nav, /#member-orders/);
  assert.match(nav, /#my-reviews/);
  assert.match(nav, /#member-inquiries/);
  assert.match(nav, /#member-profile/);
  assert.match(nav, /href="\/booking\/lookup"/);
  assert.match(nav, /href="\/shop\/order\/lookup"/);
  assert.match(nav, /href="\/support\/lookup"/);
  assert.match(nav, /href="\/mypage\/withdraw"/);
  assert.match(mypage, /href="\/mypage\/lectures"/);
  assert.match(mypage, /teacher \?/);
  assert.match(reservations, /<table/);
  assert.match(reservations, /desk:hidden/);
  assert.match(orders, /<table/);
  assert.match(orders, /주문 상세/);
  assert.match(orders, /상품 금액/);
  assert.match(orders, /배송비/);
  assert.match(
    profile,
    /desk:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1fr\)_auto\]/,
  );
  assert.match(frame, /max-w-md/);
  assert.match(frame, /px-4 py-6/);
  assert.equal(mypage.includes("김하늘"), false);
  assert.equal(mypage.includes("R-20261220"), false);
  assert.equal(orders.includes("O-20261212"), false);
});
