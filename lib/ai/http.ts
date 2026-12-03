// 오류 응답 본문은 읽지 않는다. 키와 요청 본문이 메시지에 섞이지 않게 한다.

export type HttpJsonResult =
  { ok: true; payload: unknown } | { ok: false; message: string };

export function tokenCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<HttpJsonResult> {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // 오류 본문은 읽지 않는다.
    }
    return {
      ok: false,
      message: `AI 제공자가 오류 상태(HTTP ${response.status})를 반환했습니다.`,
    };
  }
  try {
    return { ok: true, payload: await response.json() };
  } catch {
    return { ok: false, message: "AI 제공자 응답을 읽지 못했습니다." };
  }
}
