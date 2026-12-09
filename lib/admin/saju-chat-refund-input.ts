export function readSajuChatRefundReceivedAt(value: FormDataEntryValue | null) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  ) {
    return null;
  }
  // 접수 입력란은 브라우저의 시간대와 관계없이 한국 시각이다.
  const seoulOffsetMs = 9 * 60 * 60 * 1000;
  const time = Date.parse(`${value}:00+09:00`);
  if (!Number.isFinite(time) || time > Date.now()) return null;
  if (new Date(time + seoulOffsetMs).toISOString().slice(0, 16) !== value)
    return null;
  return new Date(time).toISOString();
}
