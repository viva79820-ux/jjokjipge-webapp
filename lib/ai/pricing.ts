// 100만 토큰당 미국 달러. 표준 텍스트 입력·출력 단가만 담는다.
// 확인: 2026-12-03
// OpenAI Standard: https://developers.openai.com/api/docs/pricing
// Gemini: https://aistudio.google.com/docs/pricing
// 캐시 할인, 배치 단가, 긴 문맥 가산은 적용하지 않는다.
// 단가가 둘로 나뉜 모델은 넣지 않는다.
// Gemini 무료 등급은 실제 청구가 없어도 이 유료 단가로 계산한다.

const microPerDollar = 1_000_000;

export type TokenPrice = {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
};

export const tokenPrices: Record<string, TokenPrice> = {
  "gpt-6.2-sol": { inputPerMillionUsd: 2, outputPerMillionUsd: 10 },
  "gpt-6.2-astra": { inputPerMillionUsd: 8, outputPerMillionUsd: 40 },
  "gpt-6.1-sol": { inputPerMillionUsd: 2, outputPerMillionUsd: 10 },
  // 2026-12-31까지 입력 0.75·출력 3.75, 2027-01-01부터 입력 1.50·출력 7.50.
  // 운영 기간 기준으로 높은 쪽을 넣는다.
  "gemini-3.8-flash": { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5 },
  "gemini-3.5-flash-lite": {
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
  },
  "gemini-3.1-flash-lite": {
    inputPerMillionUsd: 0.25,
    outputPerMillionUsd: 1.5,
  },
  "gemini-2.5-flash-lite": {
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
  },
};

function toMicro(dollars: number): number {
  return Math.round(dollars * microPerDollar);
}

function wholeTokens(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const price = tokenPrices[model];
  if (!price) return null;
  const micro =
    wholeTokens(inputTokens) * toMicro(price.inputPerMillionUsd) +
    wholeTokens(outputTokens) * toMicro(price.outputPerMillionUsd);
  return micro / microPerDollar / microPerDollar;
}
