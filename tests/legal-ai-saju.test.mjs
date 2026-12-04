import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

const versionLine = /^버전 1\.1 · 시행일 2026년 12월 31일$/m;

test("환불 방침과 이용약관은 버전 1.1이고 AI 사주 조항이 있다", () => {
  const refund = read("content/legal/refund-policy.md");
  const terms = read("content/legal/terms-of-service.md");

  assert.match(refund, versionLine);
  assert.match(terms, versionLine);
  assert.match(refund, /^## AI 사주 결과지$/m);
  assert.match(refund, /전자상거래법 제17조 제2항 제5호/);
  assert.match(terms, /^## 제8조의2 \(AI 사주의 이용\)$/m);
  assert.match(
    terms,
    /"AI 사주"란 이용자가 입력한 생년월일 등으로 회사의 계산 프로그램이 사주 명식을 계산하고, 인공지능\(AI\)이 그 결과를 바탕으로 풀이 글을 만들어 제공하는 서비스\(무료 미리보기와 유료 결과지\)를 말합니다\./,
  );
  assert.match(
    terms,
    /다른 사람의 이름·휴대폰 번호로 AI 사주 결과지를 조회하거나, 자동화된 방법으로 AI 사주를 반복해서 이용하는 행위/,
  );
});
