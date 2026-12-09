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
  ["privacy-policy", "처리방침"],
  ["refund-policy", "방침"],
  ["terms-of-service", "약관"],
];

for (const [name, label] of documents) {
  test(`${name}은 v1.2 시행일과 부칙을 표시하고 사업자 정보를 채운다`, () => {
    const body = readLegalDocument(name).replaceAll("\r\n", "\n");
    assert.equal(body.split("\n")[2], "버전 1.2 · 시행일 2027년 1월 1일");
    assert.ok(
      body.includes(
        `이 ${label}은 2027년 1월 1일부터 시행합니다. 종전 ${label}(버전 1.1)은 2026년 12월 31일에 적용되었습니다.`,
      ),
    );
    assert.match(body, /^사업자 정보: 상호 .+ · 대표자 .+/m);
    assert.doesNotMatch(body, /\{\{|1월 24일/);
  });
}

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
