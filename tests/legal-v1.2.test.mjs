import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return nextResolve("data:text/javascript,export{}", context);
    }
    if (specifier.startsWith("@/lib/")) {
      const url = new URL(`../${specifier.slice(2)}.ts`, import.meta.url);
      return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { readLegalDocument } = await import("../lib/legal/documents.ts");
hooks.deregister();

const documents = [
  ["privacy-policy", "처리방침", "1.4", "2027년 1월 4일"],
  ["refund-policy", "방침", "1.3", "2026년 12월 31일"],
  ["terms-of-service", "약관", "1.3", "2026년 12월 31일"],
];

for (const [name, label, version, date] of documents) {
  test(`${name}은 v${version} 시행일과 부칙을 표시하고 사업자 정보를 채운다`, () => {
    const body = readLegalDocument(name).replaceAll("\r\n", "\n");
    assert.equal(body.split("\n")[2], `버전 ${version} · 시행일 ${date}`);
    const supplementary = body.split(/^## 부칙$/m)[1]?.split(/^---$/m)[0];
    assert.equal(
      supplementary?.trim(),
      `이 ${label}은 ${date}부터 시행합니다.`,
    );
    assert.match(body, /^사업자 정보: 상호 .+ · 대표자 .+/m);
    assert.doesNotMatch(body, /\{\{|1월 24일/);
  });
}

test("처리방침에 Railway 백업 파기, 위탁, 국외 이전 내용을 공개한다", () => {
  const privacy = readLegalDocument("privacy-policy").replaceAll("\r\n", "\n");
  const sections = privacy.split(/\n(?=## )/);
  const disposal = sections.find((section) => section.startsWith("## 4. "));
  const outsourcing = sections.find((section) => section.startsWith("## 6. "));
  const transfers = sections.find((section) => section.startsWith("## 7. "));
  const railway = transfers.split(/^- Railway Corp$/m)[1]?.split(/^\S/m)[0];

  assert.ok(
    disposal.includes(
      "장애 복구를 위해 매일 만드는 백업 사본은 만든 날부터 14일 안에 자동으로 삭제합니다. 삭제한 정보가 백업 사본에는 최대 14일 동안 남을 수 있습니다.",
    ),
  );
  assert.match(
    outsourcing,
    /^- Railway Corp: 강의 영상 파일 저장과 재생 주소 제공, 장애 복구를 위한 데이터베이스 백업 보관$/m,
  );
  assert.match(railway, /데이터 저장 위치: 싱가포르/);
  assert.match(railway, /^  - 이전 목적: 강의 영상 저장과 재생$/m);
  assert.match(
    railway,
    /^  - 백업 이전 항목: 회원 계정, 예약·주문·문의·후기, AI 사주 정보와 대화 등 데이터베이스에 저장된 정보의 백업 사본$/m,
  );
  assert.match(railway, /^  - 백업 이전 목적: 장애 복구를 위한 백업 보관$/m);
  assert.match(railway, /^  - 백업 보유 기간: 백업한 날부터 최대 14일$/m);
});

test("대화 상담의 개인정보 처리, 이용 조건과 환불 조건을 공개한다", () => {
  const privacy = readLegalDocument("privacy-policy");
  const refund = readLegalDocument("refund-policy");
  const terms = readLegalDocument("terms-of-service");

  assert.match(privacy, /대화방 쿠키\(이름 "saju_chat_guest"\)/);
  assert.match(privacy, /대화방.*마지막 이용 후 1년/);
  assert.match(privacy, /같은 접속 기준 24시간에 무료 질문 5개까지/);
  assert.ok(
    privacy.includes(
      "성별, 나이대, 계산한 사주 명식과 올해 흐름, 캐릭터, 질문 내용과 같은 대화방의 최근 대화(질문·답변) 10개. 이름, 휴대폰 번호, 생년월일 원문은 따로 보내지 않지만, 질문에 직접 적은 내용은 그대로 전송됩니다.",
    ),
  );
  assert.ok(
    privacy.includes(
      "결과지 문장과 대화 답변을 만들 때 AI 업체에는 이름, 휴대폰 번호, 생년월일 원문을 따로 보내지 않습니다(대화 질문에 직접 적은 내용은 제외).",
    ),
  );
  assert.match(refund, /^## AI 사주 상담권$/m);
  assert.match(refund, /회원은 9,900원에 질문 10개를 구매/);
  assert.match(refund, /14일 안에 사용한 질문이 없으면 전액을 환불/);
  assert.match(terms, /대화방마다 첫 질문 1개를 무료로/);
  assert.match(terms, /답변을 만들기 위해 AI 업체로 전송/);
});

test("천사샵 타로 상담의 개인정보 처리 목적, 항목, 보유 기간과 파기 방법을 공개한다", () => {
  const privacy = readLegalDocument("privacy-policy");

  assert.match(
    privacy,
    /^- 천사샵 주문: 주문 접수, 입금 확인, 상품 배송, 타로 상담 결과 작성과 문자 안내, 주문 조회$/m,
  );
  assert.match(
    privacy,
    /^- 천사샵 타로 상담 상품 주문: \(필수\) 생년월일\(양력·음력, 윤달 여부\), 태어난 시각 또는 모름 여부, 성별, 궁금한 점\. 궁금한 점에는 다른 사람의 개인정보나 민감한 정보를 적지 않도록 주문 화면에서 안내합니다\.$/m,
  );
  assert.match(
    privacy,
    /^- 타로 상담 정보\(생년월일·태어난 시각·성별·궁금한 점\): 주문일로부터 1년$/m,
  );
  assert.match(
    privacy,
    /^- 타로 상담 정보는 주문일로부터 1년이 지나면 매일 자동으로 지웁니다\.$/m,
  );
});

test("천사샵 타로 상담의 환불 조건을 공개한다", () => {
  const refund = readLegalDocument("refund-policy");
  const heading = "## 천사샵 타로 상담 상품(배송 없는 상품)";
  const sections = refund.replaceAll("\r\n", "\n").split(/\n(?=## )/);
  const tarot = sections.find((section) => section.startsWith(`${heading}\n`));

  assert.ok(tarot, "천사샵 타로 상담 상품 절이 있어야 한다");
  assert.match(
    tarot,
    /입금이 확인된 날\(카드는 결제한 날\)부터 영업일 2일 안에 상담사가/,
  );
  assert.match(
    tarot,
    /청약철회가 제한될 수 있습니다\(전자상거래법 제17조 제2항 제5호\)/,
  );
  assert.match(
    tarot,
    /상품 화면과 주문 화면에서 미리 안내합니다\(전자상거래법 제17조 제6항\)/,
  );
});

test("법적 문서 세 개에 미확정 자리표시가 없다", () => {
  for (const [name] of documents) {
    assert.doesNotMatch(readLegalDocument(name), /\[확인|확정 필요\]/, name);
  }
});

test("OpenAI 기본 학습 정책과 상담권 부분 환불 산식을 공개한다", () => {
  assert.ok(
    readLegalDocument("privacy-policy").includes(
      "OpenAI는 API로 받은 자료를 기본적으로 모델 학습에 쓰지 않습니다(업체 정책 기준).",
    ),
  );
  assert.ok(
    readLegalDocument("refund-policy").includes(
      "부분 환불액은 결제 금액을 전체 질문 수로 나눈 금액에 답변을 받지 않은 질문 수를 곱해 정합니다(9,900원에 질문 10개인 상담권은 질문 1개당 990원).",
    ),
  );
});
