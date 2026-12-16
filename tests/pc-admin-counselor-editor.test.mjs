import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../components/admin/counselors/editor.tsx", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

test("상담사 편집 desk 배치는 시안의 사진·순서·경로·삭제 높이를 쓴다", () => {
  assert.match(
    source,
    /data-counselor-crumb[\s\S]{0,240}text-caption text-muted[\s\S]{0,200}상담사 관리/,
  );
  assert.match(
    source,
    /flex flex-wrap gap-2 desk:hidden[\s\S]{0,80}목록으로 돌아가기/,
  );
  assert.match(source, /상품 관리/);
  assert.match(source, /desk:aspect-\[4\/5\]/);
  const select = source.slice(
    source.indexOf("사진 선택") - 500,
    source.indexOf("사진 선택"),
  );
  assert.match(select, /desk:h-10 desk:min-h-10/);
  assert.equal(source.includes("desk:sr-only"), true);
  const removeAt = source.indexOf("사진 제거");
  const remove = source.slice(removeAt - 700, removeAt);
  assert.match(remove, /desk:h-10 desk:min-h-10/);
  assert.match(source, /사진 크게 보기/);
  const sort = source.slice(
    source.indexOf("표시 순서") - 200,
    source.indexOf("표시 순서") + 500,
  );
  assert.match(sort, /desk:h-10 desk:min-h-10 desk:w-\[72px\]/);
  const removeButton = source.slice(
    source.indexOf("desk:h-8 desk:min-h-8"),
    source.indexOf("desk:h-8 desk:min-h-8") + 220,
  );
  assert.match(removeButton, /삭제/);
});
