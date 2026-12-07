import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("카테고리의 소개와 연혁은 한 페이지의 두 구역으로 연결된다", () => {
  const category = read("../app/(site)/category/page.tsx");
  const about = read("../app/(site)/about/page.tsx");
  const tabs = read("../components/top-tabs.tsx");
  const noticeAt = category.indexOf('href="/notices"');
  const supportAt = category.indexOf('href="/support"');
  const introAt = category.indexOf('href="/about#intro"');
  const historyAt = category.indexOf('href="/about#history"');

  assert.ok(noticeAt >= 0 && supportAt > noticeAt);
  assert.ok(introAt > supportAt);
  assert.ok(historyAt > introAt);
  assert.match(category, /쪽집게천사 소개/);
  assert.match(category, />\s*연혁\s*</);
  assert.match(about, /id="intro"/);
  assert.match(about, /id="history"/);
  assert.match(about, /\[소개 본문\]/);
  assert.match(about, /\[소개 사진\]/);
  assert.match(about, /\[연혁\]/);
  assert.equal(about.includes("<img"), false);
  assert.equal(about.includes("export const dynamic"), false);
  assert.equal(about.includes("export const revalidate"), false);
  assert.equal(/\d{4}/.test(about), false);
  assert.deepEqual(
    [...tabs.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map((match) => [
      match[1],
      match[2],
    ]),
    [
      ["전화상담", "/consult"],
      ["AI 사주", "/ai-saju"],
      ["클래스", "/class"],
      ["매장상담", "/stores"],
      ["천사샵", "/shop"],
      ["콘텐츠", "/contents"],
    ],
  );
});
