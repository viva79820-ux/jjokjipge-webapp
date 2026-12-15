import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

test("desk 편집 틀은 본문 8열과 설정 4열이고 저장 막대를 새로 고정하지 않는다", () => {
  for (const [file] of editors) {
    const source = read(file);
    assert.equal(source.includes("editor-desk"), false, file);
    assert.equal(source.includes("EditorDesk"), false, file);
    assert.match(source, /data-editor-body/);
    assert.match(source, /desk:col-span-8/);
    assert.match(source, /data-editor-settings/);
    assert.match(source, /desk:sticky desk:top-6 desk:col-span-4/);
    assert.match(source, /desk:grid desk:min-w-0 desk:grid-cols-12/);
    assert.match(source, /desk:gap-6/);
    assert.match(source, /className="space-y-4 desk:grid/);
    const settings = source.match(/data-editor-settings\s+className="([^"]+)"/);
    assert.ok(settings, file);
    assert.equal(settings[1].includes("fixed"), false, file);
  }
});

const editors = [
  ["components/admin/counselors/editor.tsx", "소속 매장", "image-heading"],
  ["components/admin/counselor-products/editor.tsx", "상품명", "정렬 순서"],
  ["components/admin/stores/editor.tsx", "매장명", "정렬 순서"],
  ["components/notices/editor.tsx", "본문", "상단 고정"],
  ["components/classes/editor.tsx", "포스터 대체 설명", "표시 순서"],
  ["components/contents/editor.tsx", "원본 게시일", 'name="is_published"'],
  ["components/products/editor.tsx", "사진 대체 설명", "품절"],
  ["app/admin/(panel)/saju-products/editor.tsx", "소개 문구", "노출"],
];

test("같은 폼 안에서 본문 다음에 설정 칸과 저장 버튼이 있다", () => {
  for (const [file, bodyMarker, settingsMarker] of editors) {
    const source = read(file);
    const bodyAt = source.indexOf("data-editor-body");
    const settingsAt = source.indexOf("data-editor-settings");
    const formAt = source.indexOf("<form");
    const formEnd = source.indexOf("</form>");
    assert.ok(formAt >= 0 && formAt < bodyAt && settingsAt > bodyAt, file);
    assert.ok(formEnd > settingsAt, file);
    assert.ok(
      source.indexOf(bodyMarker, bodyAt) > bodyAt &&
        source.indexOf(bodyMarker, bodyAt) < settingsAt,
      file,
    );
    assert.ok(source.indexOf(settingsMarker, settingsAt) > settingsAt, file);
    const submitAt = source.indexOf('type="submit"', settingsAt);
    assert.ok(submitAt > settingsAt && submitAt < formEnd, file);
  }
});

test("상담사 편집은 desk에서 기본 정보 2열과 주제·경력 2열이다", () => {
  const source = read("components/admin/counselors/editor.tsx");
  assert.match(source, /desk:grid-cols-2 desk:gap-4/);
  assert.match(source, /desk:col-start-2 desk:row-start-1/);
  assert.match(source, /상담 주제/);
  assert.match(source, /경력·교육·자격/);
  assert.match(source, /desk:rounded-none desk:border-0 desk:bg-transparent/);
});

test("신규와 수정은 같은 편집 컴포넌트를 쓴다", () => {
  const pages = [
    "app/admin/(panel)/counselors/new/page.tsx",
    "app/admin/(panel)/counselors/[id]/page.tsx",
    "app/admin/(panel)/counselors/[id]/products/new/page.tsx",
    "app/admin/(panel)/counselors/[id]/products/[productId]/page.tsx",
    "app/admin/(panel)/stores/new/page.tsx",
    "app/admin/(panel)/stores/[id]/page.tsx",
    "app/admin/(panel)/notices/new/page.tsx",
    "app/admin/(panel)/notices/[id]/page.tsx",
    "app/admin/(panel)/classes/new/page.tsx",
    "app/admin/(panel)/classes/[id]/page.tsx",
    "app/admin/(panel)/contents/new/page.tsx",
    "app/admin/(panel)/contents/[id]/page.tsx",
    "app/admin/(panel)/shop-products/new/page.tsx",
    "app/admin/(panel)/shop-products/[id]/page.tsx",
  ];
  for (const page of pages) {
    const source = read(page);
    assert.match(source, /EditorPage/, page);
  }
  assert.match(read("app/admin/(panel)/saju-products/[id]/page.tsx"), /editor/);
});
