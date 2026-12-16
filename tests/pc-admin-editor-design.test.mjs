import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

const title = "desk:text-[28px] desk:leading-9 desk:font-extrabold";
const saveHeight = "desk:h-[52px] desk:min-h-[52px]";
const saveType = "desk:text-[16px] desk:leading-6";
const cardButton = "desk:h-12 desk:min-h-12";

const titles = [
  ["components/admin/counselors/editor.tsx", "상담사 편집"],
  ["components/products/editor.tsx", "상품 편집"],
  ["components/classes/editor.tsx", "클래스 편집"],
  ["components/admin/stores/editor.tsx", "매장 편집"],
  ["components/notices/editor.tsx", "공지 편집"],
  ["components/admin/support-editor.tsx", "FAQ 편집"],
  ["app/admin/(panel)/lectures/[id]/page.tsx", "lecture.title"],
  ["app/admin/(panel)/reservations/[id]/page.tsx", "예약 상세"],
  ["app/admin/(panel)/saju-orders/[id]/page.tsx", "AI 사주 주문 상세"],
  ["app/admin/(panel)/orders/[id]/page.tsx", "주문 상세"],
];

test("수정·상세 제목은 desk에서 28px 36 800이다", () => {
  for (const [file, marker] of titles) {
    const source = read(file);
    assert.ok(source.includes(marker), file);
    assert.ok(source.includes(title), file);
  }
  const saju = read("app/admin/(panel)/saju-orders/[id]/page.tsx");
  assert.equal(saju.split(title).length - 1, 2);
});

test("입력 라벨은 desk 14px 700이고 선생님 주제·경력 소제목은 16px 700이다", () => {
  for (const file of [
    "components/admin/counselors/editor.tsx",
    "components/products/editor.tsx",
    "components/classes/editor.tsx",
    "components/admin/stores/editor.tsx",
    "components/notices/editor.tsx",
    "components/admin/support-editor.tsx",
  ]) {
    const source = read(file);
    assert.ok(source.includes("text-label"), file);
    assert.ok(source.includes("desk:font-bold"), file);
  }
  const counselor = read("components/admin/counselors/editor.tsx");
  assert.match(counselor, /상담 주제[\s\S]*desk:text-\[16px\] desk:font-bold/);
  assert.match(counselor, /desk:text-\[16px\] desk:font-bold/);
  assert.match(counselor, /desk:size-\[18px\]/);
  assert.match(
    counselor,
    /name="store_id"[\s\S]{0,180}desk:h-12 desk:min-h-12/,
  );
  const classes = read("components/classes/editor.tsx");
  assert.match(classes, /name="is_online"[\s\S]{0,220}desk:h-12 desk:min-h-12/);
  assert.match(classes, /name="field"[\s\S]{0,220}desk:h-12 desk:min-h-12/);
  assert.equal(classes.includes('name="poster_file"'), true);
  const poster = classes.slice(classes.indexOf('name="poster_file"'));
  assert.equal(poster.slice(0, 280).includes("desk:h-12"), false);
});

test("오른쪽 카드의 저장은 52px 16px이고 같은 카드의 다른 버튼은 48px이다", () => {
  for (const file of [
    "components/admin/counselors/editor.tsx",
    "components/products/editor.tsx",
    "components/classes/editor.tsx",
    "components/admin/stores/editor.tsx",
    "components/notices/editor.tsx",
    "components/admin/support-editor.tsx",
  ]) {
    const source = read(file);
    const settings = source.indexOf("data-editor-settings");
    const aside =
      settings >= 0 ? settings : source.indexOf("data-admin-desk-aside");
    assert.ok(aside > 0, file);
    const card = source.slice(aside, source.indexOf("</form>", aside));
    assert.ok(card.includes(saveHeight), file);
    assert.ok(card.includes(saveType), file);
    assert.ok(card.includes("저장 전 확인"), file);
  }
  for (const file of [
    "components/admin/reservation-controls.tsx",
    "components/admin/order-controls.tsx",
    "components/admin/saju-order-controls.tsx",
  ]) {
    const source = read(file);
    assert.ok(source.includes(cardButton), file);
    assert.equal(source.includes(saveHeight), false, file);
  }
  const counselor = read("components/admin/counselors/editor.tsx");
  const photo = counselor.slice(
    counselor.indexOf("선택한 파일 취소") - 200,
    counselor.indexOf("선택한 파일 취소"),
  );
  assert.equal(photo.includes(cardButton), false);
  assert.equal(photo.includes(saveHeight), false);
});
