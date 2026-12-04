import { formatPhone } from "@/lib/reservations/rules";

// 화면 입력만 다룬다. 서버로 가는 값의 검사와 저장 형식은 바꾸지 않는다.
export function formatMobileInput(value: string) {
  const trimmed = value.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+82")) digits = digits.replace(/^82/, "0");
  return formatPhone(digits.slice(0, 11));
}

export function nextMobileDigits(
  currentDigits: string,
  raw: string,
  caret: number,
  inputType: string,
) {
  const currentView = formatMobileInput(currentDigits);
  const nextDigits = formatMobileInput(raw).replace(/\D/g, "");
  const shorter = raw.length < currentView.length;
  const sameDigits = nextDigits === currentDigits;
  const deleting =
    inputType.startsWith("deleteContent") ||
    (inputType === "" && sameDigits && shorter);
  if (!sameDigits || !shorter || !deleting) return nextDigits;
  const digitsBefore = raw
    .slice(0, Math.max(0, caret))
    .replace(/\D/g, "").length;
  const index =
    inputType === "deleteContentForward"
      ? digitsBefore
      : Math.max(0, digitsBefore - 1);
  if (index < 0 || index >= currentDigits.length) {
    return currentDigits.slice(0, -1);
  }
  return currentDigits.slice(0, index) + currentDigits.slice(index + 1);
}
