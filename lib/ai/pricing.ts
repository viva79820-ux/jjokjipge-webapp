// 100만 토큰당 미국 달러. 표준 텍스트 입력·출력 단가만 담는다.
// 확인: 2026-12-03
// OpenAI Standard: https://developers.openai.com/api/docs/pricing
// Gemini 유료 표준(텍스트·이미지·영상 입력): https://ai.google.dev/gemini-api/docs/pricing
// 캐시 할인, 배치 단가, 긴 문맥 가산은 적용하지 않는다.
// 단가가 둘로 나뉜 모델(예: gemini-2.5-pro)은 넣지 않는다.
// Gemini 무료 등급은 실제 청구가 없어도 이 유료 단가로 계산한다.

const microPerDollar = 1_000_000;

export type TokenPrice = {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
};

export const tokenPrices: Record<string, TokenPrice> = {
  "gpt-4.1": { inputPerMillionUsd: 2, outputPerMillionUsd: 8 },
  "gpt-4.1-mini": { inputPerMillionUsd: 0.4, outputPerMillionUsd: 1.6 },
  "gpt-4o": { inputPerMillionUsd: 2.5, outputPerMillionUsd: 10 },
  "gpt-4o-mini": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "gpt-5": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10 },
  "gpt-5-mini": { inputPerMillionUsd: 0.25, outputPerMillionUsd: 2 },
  "gpt-5-nano": { inputPerMillionUsd: 0.05, outputPerMillionUsd: 0.4 },
  "gemini-2.5-flash": { inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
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
