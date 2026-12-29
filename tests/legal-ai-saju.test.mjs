import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");

const versionLine = /^버전 1\.3 · 시행일 2027년 1월 6일$/m;

test("환불 방침과 이용약관은 버전 1.3이고 AI 사주 조항이 있다", () => {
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

test("AI 사주 조항은 NHN KCP 카드 결제만 적고 다른 결제대행 문구는 쓰지 않는다", () => {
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
  assert.match(privacy, /엔에이치엔케이씨피 주식회사\(NHN KCP\)/);
  assert.match(terms, /신용카드로 결제합니다/);
  assert.match(refund, /무통장입금 또는 카드로 결제합니다/);
  for (const clause of [privacy, ...refundClauses, ...termsClauses]) {
    assert.doesNotMatch(
      clause,
      /포트원|\bPG\b|결제\s*직후|결제\s*(아이디|ID)/i,
    );
  }
});

test("AI 사주 약관과 환불 방침에 입금과 환불 절차를 안내한다", () => {
  const refund = read("content/legal/refund-policy.md");
  const terms = read("content/legal/terms-of-service.md");
  for (const document of [refund, terms]) {
    assert.match(document, /주문 후 24시간/);
    assert.match(document, /자동 취소는 입금 기한이 끝난 뒤 3일/);
    assert.match(document, /기한 뒤에 입금된 금액은 .* 진행하거나 환불/);
    assert.match(document, /1년 동안/);
    assert.match(document, /발급일부터 14일/);
    assert.match(
      document,
      /결과지를 열람할 수 있게 되기 전까지 취소를 요청하면 결제 금액 전액을 환불합니다\./,
    );
    assert.match(
      document,
      /결과지를 열람할 수 있게 되면 청약철회가 제한될 수 있습니다/,
    );
    assert.doesNotMatch(document, /생성이 시작되기 전에 취소/);
    assert.match(document, /관리자가 .* 알려 준 계좌로 송금/);
  }
  assert.match(refund, /결제 전에 주문 화면에서 안내하고 확인을 받습니다/);
  assert.match(terms, /입금 확인일부터 1년 동안/);
  assert.match(
    refund,
    /결제 확인일\(무통장입금은 입금 확인일, 카드는 결제 승인일\)부터 1년 동안/,
  );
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
    /결과지 주문의 입금자명은 입금 확인일\(카드는 결제 승인일\)부터 1년이 지나면 지웁니다/,
  );
});

test("개인정보 처리방침에 결과지·무료 풀이 메일과 24시간 파기를 안내한다", () => {
  const privacy = read("content/legal/privacy-policy.md");
  assert.match(privacy, /^버전 1\.3 · 시행일 2027년 1월 6일$/m);
  assert.match(
    privacy,
    /이 처리방침은 2027년 1월 6일부터 시행합니다\. 종전 처리방침\(버전 1\.2\)은 2027년 1월 1일부터 1월 5일까지 적용하며, 이 기간에는 무통장입금으로만 결제를 받습니다\./,
  );
  assert.match(
    privacy,
    /주문 문의 대응, 원하는 사람에게 결과지 안내·무료 풀이 메일 발송/,
  );
  assert.match(
    privacy,
    /- AI 사주 대화 무료 질문 남용 방지:[^\n]*\n- AI 사주 결과지·무료 풀이 이메일 받기\(회원·비회원, 원하는 사람만\): \(필수\) 받을 이메일 주소\. 메일을 보내는 데만 쓰고 주소 원문은 저장하지 않습니다\. 너무 많이 보내는 것을 막기 위해 이메일 주소와 접속 IP 주소를 각각 복원할 수 없게 변환한 값, 보낸 종류와 시각을 보관합니다\./,
  );
  assert.match(privacy, /^  - 이메일 발송 남용 방지 기록: 24시간$/m);
  assert.match(
    privacy,
    /무료 질문 남용 방지 기록은 24시간이 지나면, 이메일 발송 남용 방지 기록은 24시간이 지나면 지웁니다\./,
  );
  assert.match(
    privacy,
    /Plus Five Five, Inc\.\(Resend\): 예약 확정 메일, 문의 답변 알림 메일, AI 사주 결과지 안내·무료 풀이 메일 발송/,
  );
  assert.match(
    privacy,
    /예약·문의 조회 링크; AI 사주 메일은 받는 사람 이메일, 상품 이름, 결과지 요약 또는 무료 풀이 문장, 결과지 링크/,
  );
  assert.match(
    privacy,
    /이전 목적: 예약 확정과 문의 답변 알림 메일 발송, AI 사주 결과지 안내·무료 풀이 메일 발송/,
  );
});

test("개인정보 처리방침에 회원 사주 입력 정보 저장을 안내한다", () => {
  const privacy = read("content/legal/privacy-policy.md");
  assert.match(privacy, /^버전 1\.3 · 시행일 2027년 1월 6일$/m);
  assert.match(
    privacy,
    /주문 문의 대응, 원하는 사람에게 결과지 안내·무료 풀이 메일 발송, 회원이 저장한 사주 입력 정보로 입력 칸 채우기/,
  );
  assert.match(
    privacy,
    /- AI 사주 상담권 구매\(회원\): \(필수\) 입금자명\(무통장입금으로 결제할 때\) \/ 서비스 과정에서 만들어지는 정보: 상담권 번호, 결제 금액과 입금 확인 시각\(카드는 결제 승인 시각\), 사용한 질문 수, 사용 기한\n- 카드 결제\(전화상담·천사샵·AI 사주\): 서비스 과정에서 만들어지는 정보: 결제 대행사의 거래번호, 결제 금액, 결제 승인·취소 시각, 취소·부분 취소 금액과 접수번호\n- AI 사주 입력 정보 저장\(회원, 원하는 사람만\): \(선택\) 성별, 생년월일\(양력·음력, 윤달 여부\), 태어난 시각\(모르면 저장하지 않음\), 저장 동의 시각과 동의 문구 버전\. AI 사주 결과지 구매와 대화 상담의 입력 칸을 채우는 데만 쓰며, 저장하지 않아도 AI 사주를 이용할 수 있습니다\./,
  );
  assert.match(
    privacy,
    /^  - 이메일 발송 남용 방지 기록: 24시간\n  - 회원이 저장한 사주 입력 정보: 회원이 직접 지우거나 탈퇴할 때까지$/m,
  );
  assert.match(
    privacy,
    /^- 회원이 탈퇴하면 계정, 회원 프로필, 가입 동의 기록, 강의 수강 기록, 저장한 AI 사주 입력 정보를 바로 삭제합니다\.\n- 회원이 저장한 AI 사주 입력 정보를 지우면 바로 삭제합니다\.$/m,
  );
  assert.match(
    privacy,
    /^- 저장한 AI 사주 입력 정보는 로그인한 뒤 AI 사주 내 정보 화면에서 직접 보고 고치고 지울 수 있습니다\.\n- AI 사주 결과지는 주문할 때/m,
  );
});
