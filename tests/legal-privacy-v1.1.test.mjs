import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const policy = readFileSync(
  new URL("../content/legal/privacy-policy.md", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

const removedSentence =
  "AI 사주 화면에 입력하는 이름, 성별, 생년월일, 태어난 시각은 서버로 보내거나 저장하지 않습니다";

test("개인정보 처리방침 v1.2는 AI 사주 결과지 보관과 국외 이전을 유지한다", () => {
  assert.match(policy, /^버전 1\.2 · 시행일 2027년 1월 1일$/m);
  assert.match(policy, /이 처리방침은 2027년 1월 1일부터 시행합니다\./);
  assert.equal(policy.includes(removedSentence), false);
  assert.equal(policy.includes("OpenAI OpCo, LLC"), true);
  assert.equal(policy.includes("주식회사 코리아포트원"), true);
  assert.equal(policy.includes('이름 "saju_access"'), true);
  assert.equal(
    policy.includes(
      "결과지 내용, 생년월일·태어난 시각, 사주 명식: 결제 후 1년(결과지 다시 보기 기간)",
    ),
    true,
  );
  assert.equal(
    policy.includes(
      "결제가 끝나지 않은 주문(결제 대기·실패·취소): 주문 후 30일",
    ),
    true,
  );
  assert.equal(policy.includes("다시 보기 조회 실패 기록: 24시간"), true);
});
