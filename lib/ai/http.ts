export type HttpJsonResult<T> =
  | { ok: true; payload: unknown }
  | { ok: false; message: string; httpError?: T };

export function tokenCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

export async function postJson<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
  readHttpError?: (response: Response) => Promise<T>,
): Promise<HttpJsonResult<T>> {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  if (!response.ok) {
    const message = `AI 제공자가 오류 상태(HTTP ${response.status})를 반환했습니다.`;
    if (readHttpError) {
      return { ok: false, message, httpError: await readHttpError(response) };
    }
    try {
      await response.body?.cancel();
    } catch {
      // 오류 본문은 읽지 않는다.
    }
    return { ok: false, message };
  }
  try {
    return { ok: true, payload: await response.json() };
  } catch {
    return { ok: false, message: "AI 제공자 응답을 읽지 못했습니다." };
  }
}
