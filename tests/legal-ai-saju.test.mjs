import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

const versionLine = /^버전 1\.2 · 시행일 2027년 1월 1일$/m;

test("환불 방침과 이용약관은 버전 1.2이고 AI 사주 조항이 있다", () => {
  const refund = read("content/legal/refund-policy.md");
  const terms = read("content/legal/terms-of-service.md");

  assert.match(refund, versionLine);
  assert.match(terms, versionLine);
  assert.match(refund, /^## AI 사주 결과지$/m);
  assert.match(refund, /전자상거래법 제17조 제2항 제5호/);
  assert.match(terms, /^## 제8조의2 \(AI 사주의 이용\)$/m);
  assert.match(
    terms,
    /"AI 사주"란 이용자가 입력한 생년월일 등으로 회사의 계산 프로그램이 사주 명식을 계산하고, 인공지능\(AI\)이 그 결과를 바탕으로 풀이 글을 만들어 제공하는 서비스\(무료 미리보기, 유료 결과지, 캐릭터와의 대화 상담\)를 말합니다\./,
  );
  assert.match(
    terms,
    /다른 사람의 이름·휴대폰 번호로 AI 사주 결과지를 조회하거나, 자동화된 방법으로 AI 사주를 반복해서 이용하는 행위/,
  );
});

test("AI 사주 조항에 카드·결제대행·결제 직후 문구를 사용하지 않는다", () => {
  const privacy = read("content/legal/privacy-policy.md");
  const refund = read("content/legal/refund-policy.md");
  const terms = read("content/legal/terms-of-service.md");
  const refundClauses = refund
    .split(/\n(?=## )/)
    .filter((section) => section.startsWith("## AI 사주"));
  const termsClauses = terms
    .split(/\n(?=## )/)
    .flatMap((section) =>
      section.startsWith("## 제8조의2")
        ? [section]
        : section
            .split("\n")
            .filter((line) => /AI 사주|결과지|상담권/.test(line)),
    );

  assert.equal(refundClauses.length, 3);
  for (const clause of [privacy, ...refundClauses, ...termsClauses]) {
    assert.doesNotMatch(
      clause,
      /카드|포트원|\bPG\b|결제\s*대행|결제\s*직후|결제\s*(아이디|ID)/i,
    );
  }
});

test("AI 사주 약관과 환불 방침에 입금과 환불 절차를 안내한다", () => {
  const refund = read("content/legal/refund-policy.md");
  const terms = read("content/legal/terms-of-service.md");
  for (const document of [refund, terms]) {
    assert.match(document, /입금 기한은 주문 후 24시간/);
    assert.match(document, /자동 취소는 입금 기한이 끝난 뒤 3일/);
    assert.match(document, /기한 뒤에 입금된 금액은 .* 진행하거나 환불/);
    assert.match(document, /입금 확인일부터 1년 동안/);
    assert.match(document, /발급일부터 14일/);
    assert.match(
      document,
      /결과지를 열람할 수 있게 되기 전까지 취소를 요청하면 입금액 전액을 환불합니다\./,
    );
    assert.match(
      document,
      /결과지를 열람할 수 있게 되면 청약철회가 제한될 수 있습니다/,
    );
    assert.doesNotMatch(document, /생성이 시작되기 전에 취소/);
    assert.match(document, /관리자가 .* 알려 준 계좌로 송금/);
  }
  assert.match(refund, /입금 전에 주문 화면에서 안내하고 확인을 받습니다/);
});

test("개인정보 처리방침에 AI 사주 입금자명과 보관 기간을 안내한다", () => {
  const privacy = read("content/legal/privacy-policy.md");
  assert.match(privacy, /AI 사주 결과지 구매.*\(필수\).*입금자명/);
  assert.match(privacy, /AI 사주 상담권 구매.*\(필수\) 입금자명/);
  assert.match(privacy, /입금자명은 입금 확인과 주문 문의에 사용/);
  assert.match(privacy, /환불받을 계좌 정보는 .* 앱에 저장하지 않습니다/);
  assert.match(privacy, /결과지 주문·결제·환불 기록.*5년/);
  assert.match(
    privacy,
    /상담권 주문의 입금자명은 결제·환불 기록과 함께 결제일부터 5년 보관합니다/,
  );
  assert.match(
    privacy,
    /결과지 주문의 입금자명은 입금 확인일부터 1년이 지나면 지웁니다/,
  );
});
