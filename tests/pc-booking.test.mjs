import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

const page = read("../app/(site)/consult/[id]/book/page.tsx");
const form = read("../components/booking/booking-form.tsx");

test("예약 페이지는 넓은 PC 틀과 경로를 표시한다", () => {
  assert.match(page, /data-pc-wide/);
  assert.match(page, /desk:mx-auto desk:box-content desk:max-w-\[1200px\]/);
  assert.match(page, /desk:px-10/);
  assert.match(page, /desk:pt-10!/);
  assert.match(page, /aria-label="현재 위치"/);
  assert.match(page, /전화상담/);
  assert.match(page, />\s*예약\s*</);
  assert.match(page, /상담사 정보/);
  assert.equal(page.split("data-pc-wide").length - 1, 4);
});

test("입력은 8열, 예약 요약은 4열이고 본문 위 여백은 40px이다", () => {
  assert.match(form, /desk:grid-cols-12/);
  assert.match(form, /desk:col-span-8/);
  assert.match(form, /desk:col-span-4/);
  assert.match(form, /desk:sticky desk:top-\[96px\]/);
  assert.match(form, /desk:grid-cols-3!/);
  assert.match(form, /desk:grid desk:grid-cols-3/);
  assert.match(form, /desk:grid-cols-6/);
  assert.match(form, /desk:min-\[1280px\]:grid-cols-8!/);
  assert.equal(
    form.split("min-w-0 text-right font-semibold wrap-anywhere").length - 1,
    3,
  );
  assert.match(form, /desk:h-13 desk:min-h-13/);
  assert.equal(form.split("contactInputClass").length - 1, 3);
});

test("desk에서는 하단 예약 버튼을 숨기고 요약 카드가 같은 폼을 제출한다", () => {
  assert.match(form, /id="booking-form"/);
  assert.match(form, /onSubmit=\{validateBeforeSubmit\}/);
  assert.match(
    form,
    /className="mt-3 w-full disabled:opacity-50 desk:hidden!"/,
  );
  assert.match(form, /form="booking-form"/);
  assert.equal(form.split("useActionState<").length - 1, 1);
  assert.equal(form.split("createReservation(").length - 1, 1);
  assert.equal(form.split("onSubmit={validateBeforeSubmit}").length - 1, 1);
  assert.equal(form.includes("requestSubmit"), false);
});

test("모바일 예약 배치는 원래 클래스를 유지한다", () => {
  assert.match(page, /min-w-0 space-y-7 px-4 pt-3/);
  assert.match(page, /@3xl\/app:space-y-9 @3xl\/app:px-6/);
  assert.match(page, /inline-flex min-h-11 items-center text-sm text-muted/);
  assert.match(page, /mt-2 text-xl font-bold/);
  assert.match(form, /grid gap-2 @3xl\/app:grid-cols-2/);
  assert.match(form, /grid grid-cols-4 gap-2 @3xl\/app:grid-cols-6/);
  assert.match(form, /<DragRow/);
  assert.match(form, /containerClassName="gap-2 pb-2"/);
  assert.match(
    form,
    /inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm disabled:opacity-40/,
  );
  assert.match(form, /space-y-7 @3xl\/app:space-y-9/);
  assert.match(form, /rounded-card bg-brand-soft p-3 @3xl\/app:p-4/);
  assert.match(form, /space-y-3 \$\{deskCard\}/);
});
