import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const policy = readFileSync(
  new URL("../content/legal/privacy-policy.md", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

const removedSentence =
  "AI 사주 화면에 입력하는 이름, 성별, 생년월일, 태어난 시각은 서버로 보내거나 저장하지 않습니다";

test("개인정보 처리방침 v1.3는 AI 사주 결과지 보관과 국외 이전을 유지한다", () => {
  assert.match(policy, /^버전 1\.3 · 시행일 2026년 12월 31일$/m);
  assert.match(policy, /이 처리방침은 2026년 12월 31일부터 시행합니다\./);
  assert.equal(policy.includes(removedSentence), false);
  assert.equal(policy.includes("OpenAI OpCo, LLC"), true);
  assert.equal(policy.includes('이름 "saju_access"'), true);
  assert.equal(
    policy.includes(
      "결과지 내용, 생년월일·태어난 시각, 사주 명식, 결과지 주문의 입금자명: 입금 확인일(카드는 결제 승인일)부터 1년(결과지 다시 보기 기간)",
    ),
    true,
  );
  assert.equal(
    policy.includes("미입금·취소 주문(결과지와 상담권): 주문 후 30일"),
    true,
  );
  assert.equal(policy.includes("다시 보기 조회 실패 기록: 24시간"), true);
});
