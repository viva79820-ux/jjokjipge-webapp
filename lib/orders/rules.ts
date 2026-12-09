import { koreanDate } from "@/lib/booking-time";
import { orderConfig } from "@/lib/order-config";
import { formatPhone, isValidEmail } from "@/lib/reservations/rules";
import type { OrderField, OrderLineInput, OrderState } from "./types";

export const staleOrderMessage =
  "주문서가 갱신됐어요. 새로고침 후 다시 주문해 주세요.";
export const orderInputMessage = "입력한 주문 정보를 확인해 주세요.";
export const noShippingOrderLabel = "배송 없음";
export const withdrawalAcknowledgmentField = "withdrawalAcknowledgment";
export const withdrawalAcknowledgmentMessage =
  "청약철회 제한 안내를 확인해 주세요.";
export const consultQuestionMaxLength = 500;

export function unrecognizedOrderState(error: unknown): OrderState | null {
  if (!error || typeof error !== "object") return null;
  const name = "name" in error ? error.name : undefined;
  const message = "message" in error ? error.message : undefined;
  if (
    name === "UnrecognizedActionError" ||
    (typeof message === "string" &&
      (message.includes("Failed to find Server Action") ||
        message.includes("was not found on the server")))
  )
    return { message: staleOrderMessage };
  return null;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const controlPattern = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
const maxItemsLength = 5000;
const firstBirthYear = 1900;
const lastLunarBirthYear = 2099;
const lunarBirthYearMessage =
  "음력 생년월일은 양력으로 바꿨을 때 1900~2099년인 날짜를 입력해 주세요.";
const pastBirthDateMessage = "생년월일은 어제까지의 날짜로 입력해 주세요.";
const underageOrderMessage =
  "만 14세 미만은 법정대리인 동의가 필요해 온라인으로 주문할 수 없어요. 매장으로 문의해 주세요.";
const solarMonthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function scalar(form: FormData, key: string) {
  const values = form.getAll(key);
  return values.length === 1 && typeof values[0] === "string"
    ? values[0]
    : null;
}

function numberPart(
  value: string | null,
  pattern: RegExp,
  min: number,
  max: number,
) {
  if (value === null || !pattern.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

function birthDateText(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

async function parseBirthDate(
  form: FormData,
  calendar: "solar" | "lunar" | "lunar_leap" | null,
  today: string,
  errors: NonNullable<OrderState["errors"]>,
) {
  const lunar = calendar === "lunar" || calendar === "lunar_leap";
  const maxDay = lunar ? 30 : 31;
  const year = numberPart(
    scalar(form, "birthYear"),
    /^\d{4}$/,
    firstBirthYear,
    lunar ? lastLunarBirthYear : 9999,
  );
  const month = numberPart(scalar(form, "birthMonth"), /^\d{1,2}$/, 1, 12);
  const day = numberPart(scalar(form, "birthDay"), /^\d{1,2}$/, 1, maxDay);
  if (year === null)
    errors.birthYear = lunar
      ? lunarBirthYearMessage
      : "1900년부터의 출생 연도를 네 자리로 입력해 주세요.";
  if (month === null)
    errors.birthMonth = "태어난 월을 1~12 사이로 입력해 주세요.";
  if (day === null)
    errors.birthDay = `태어난 일을 1~${maxDay} 사이로 입력해 주세요.`;

  if (year === null || month === null || day === null || calendar === null)
    return null;

  const birthDate = birthDateText(year, month, day);
  let solarDate = birthDate;
  if (lunar) {
    const { birthInstant } = await import("@/lib/saju/calculate");
    const result = birthInstant({
      calendar: "lunar",
      year,
      month,
      day,
      isLeapMonth: calendar === "lunar_leap",
      hour: null,
      minute: null,
    });
    if (!result.ok) {
      if (result.error === "invalid_leap_month")
        errors.calendar = "그해에는 그 달의 윤달이 없어요.";
      else if (result.error === "out_of_range")
        errors.birthYear = lunarBirthYearMessage;
      else errors.birthDay = "그해에 실제로 있는 음력 날짜를 입력해 주세요.";
      return null;
    }
    const solar = result.solar;
    solarDate = birthDateText(solar.year, solar.month, solar.day);
  } else {
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth =
      month === 2 && leapYear ? 29 : solarMonthDays[month - 1];
    if (day > daysInMonth) {
      errors.birthDay = "실제로 있는 날짜를 입력해 주세요.";
      return null;
    }
  }

  if (birthDate >= today || solarDate >= today) {
    errors.birthDay = pastBirthDateMessage;
    return null;
  }
  const ageCutoff = `${Number(today.slice(0, 4)) - 14}${today.slice(4)}`;
  if (solarDate > ageCutoff) {
    errors.birthDay = underageOrderMessage;
    return null;
  }
  return birthDate;
}

export async function parseOrderConsult(form: FormData, now = new Date()) {
  const errors: NonNullable<OrderState["errors"]> = {};
  const calendar = scalar(form, "calendar");
  const validCalendar =
    calendar === "solar" || calendar === "lunar" || calendar === "lunar_leap";
  const birthDate = await parseBirthDate(
    form,
    validCalendar ? calendar : null,
    koreanDate(now),
    errors,
  );
  if (!validCalendar)
    errors.calendar = "양력, 음력, 음력 윤달 중에서 골라 주세요.";

  let birthTime: string | null = null;
  const timeUnknown = scalar(form, "birthTimeUnknown");
  if (!form.has("birthTimeUnknown")) {
    const hour = numberPart(scalar(form, "birthHour"), /^\d{1,2}$/, 0, 23);
    const minute = numberPart(scalar(form, "birthMinute"), /^\d{1,2}$/, 0, 59);
    if (hour === null)
      errors.birthHour = "시를 0~23 사이로 입력하거나 모름을 선택해 주세요.";
    if (minute === null) errors.birthMinute = "분을 0~59 사이로 입력해 주세요.";
    if (hour !== null && minute !== null)
      birthTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
  } else if (
    timeUnknown !== "on" ||
    form.has("birthHour") ||
    form.has("birthMinute")
  ) {
    errors.birthTimeUnknown = "태어난 시각을 입력하거나 모름을 선택해 주세요.";
  }

  const gender = scalar(form, "gender");
  const validGender = gender === "female" || gender === "male";
  if (!validGender) errors.gender = "성별을 선택해 주세요.";

  const question =
    scalar(form, "question")?.replace(/\r\n/g, "\n").trim() ?? "";
  if (
    !question ||
    Array.from(question).length > consultQuestionMaxLength ||
    /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/.test(question)
  )
    errors.question = "궁금한 점을 1~500자로 입력해 주세요.";

  if (scalar(form, "consultConsent") !== "on")
    errors.consultConsent = "상담 정보 수집·이용에 동의해 주세요.";
  if (scalar(form, withdrawalAcknowledgmentField) !== "true")
    errors.withdrawalAcknowledgment = withdrawalAcknowledgmentMessage;

  return {
    errors,
    values:
      !Object.keys(errors).length && birthDate && validCalendar && validGender
        ? { birthDate, calendar, birthTime, gender, question }
        : null,
  };
}

function cleanSingleLine(
  value: string | null,
  field: OrderField,
  label: string,
  maxLength: number,
  errors: NonNullable<OrderState["errors"]>,
) {
  if (value === null || controlPattern.test(value)) {
    errors[field] = `${label}을(를) 한 칸의 글자로 입력해 주세요.`;
    return "";
  }
  const cleaned = value.trim();
  if (!cleaned || Array.from(cleaned).length > maxLength) {
    errors[field] = `${label}은(는) 1~${maxLength}자로 입력해 주세요.`;
    return "";
  }
  return cleaned;
}

function parseLines(
  raw: string | null,
  errors: NonNullable<OrderState["errors"]>,
): OrderLineInput[] {
  if (raw === null || raw.length > maxItemsLength) {
    errors.items = "주문할 상품을 장바구니에서 다시 확인해 주세요.";
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    errors.items = "주문할 상품을 장바구니에서 다시 확인해 주세요.";
    return [];
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length < 1 ||
    parsed.length > orderConfig.maxLines
  ) {
    errors.items = "주문할 상품을 장바구니에서 다시 확인해 주세요.";
    return [];
  }
  const lines: OrderLineInput[] = [];
  const seen = new Set<string>();
  for (const value of parsed) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      errors.items = "주문할 상품을 장바구니에서 다시 확인해 주세요.";
      return [];
    }
    const row = value as Record<string, unknown>;
    if (
      Object.keys(row).length !== 2 ||
      !Object.hasOwn(row, "id") ||
      !Object.hasOwn(row, "quantity") ||
      typeof row.id !== "string"
    ) {
      errors.items = "상품 정보에는 상품과 수량만 보내 주세요.";
      return [];
    }
    const id = row.id.toLowerCase();
    if (
      !uuidPattern.test(id) ||
      seen.has(id) ||
      typeof row.quantity !== "number" ||
      !Number.isInteger(row.quantity) ||
      row.quantity < 1 ||
      row.quantity > orderConfig.maxQuantity
    ) {
      errors.items = "주문할 상품과 수량을 장바구니에서 다시 확인해 주세요.";
      return [];
    }
    seen.add(id);
    lines.push({ productId: id, quantity: row.quantity });
  }
  return lines;
}

export function parseOrderAddress(
  input: FormData,
  errors: NonNullable<OrderState["errors"]>,
) {
  const postalCode = scalar(input, "postalCode")?.trim() ?? "";
  if (!/^\d{5}$/.test(postalCode))
    errors.postalCode = "우편번호 5자리를 입력해 주세요.";

  const addressLine1 = cleanSingleLine(
    scalar(input, "addressLine1"),
    "addressLine1",
    "기본 주소",
    200,
    errors,
  );
  const addressLine2Text = scalar(input, "addressLine2");
  let addressLine2: string | null = null;
  if (addressLine2Text === null || controlPattern.test(addressLine2Text))
    errors.addressLine2 = "상세 주소를 한 칸의 글자로 입력해 주세요.";
  else {
    const cleaned = addressLine2Text.trim();
    if (Array.from(cleaned).length > 200)
      errors.addressLine2 = "상세 주소는 200자 이하로 입력해 주세요.";
    else addressLine2 = cleaned || null;
  }
  return { postalCode, addressLine1, addressLine2 };
}

export function parseOrderForm(input: unknown, requiresShipping = true) {
  const errors: NonNullable<OrderState["errors"]> = {};
  if (!(input instanceof FormData)) {
    errors.items = "주문 내용을 다시 확인해 주세요.";
    return { errors, values: null, stale: false };
  }

  const requestKey = scalar(input, "requestKey")?.toLowerCase() ?? "";
  if (!uuidPattern.test(requestKey))
    return { errors: {}, values: null, stale: true };

  const name = cleanSingleLine(
    scalar(input, "name"),
    "name",
    "주문자 이름",
    30,
    errors,
  );
  const phoneText = scalar(input, "phone");
  const phoneDigits = phoneText?.replace(/\D/g, "") ?? "";
  const phone = formatPhone(phoneDigits);
  if (
    phoneText === null ||
    controlPattern.test(phoneText) ||
    !/^010\d{8}$/.test(phoneDigits)
  )
    errors.phone = "010으로 시작하는 휴대폰 번호 11자리를 입력해 주세요.";

  const emailText = scalar(input, "email");
  const email = emailText?.trim().toLowerCase() ?? "";
  if (
    emailText === null ||
    controlPattern.test(emailText) ||
    !isValidEmail(email)
  )
    errors.email = "올바른 이메일 주소를 입력해 주세요.";

  const address = requiresShipping
    ? parseOrderAddress(input, errors)
    : { postalCode: null, addressLine1: null, addressLine2: null };

  const lines = parseLines(scalar(input, "items"), errors);

  if (scalar(input, "privacyConsent") !== "on")
    errors.privacyConsent =
      "주문 처리를 위한 개인정보 수집·이용에 동의해 주세요.";

  return {
    errors,
    stale: false,
    values: Object.keys(errors).length
      ? null
      : {
          requestKey,
          name,
          phone,
          email,
          ...address,
          lines,
        },
  };
}

export function isOrderNumber(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^O-\d{8}-(?:\d{3}[1-9]|\d{2}[1-9]\d|\d[1-9]\d{2}|[1-9]\d{3,9})$/.test(
      value,
    )
  );
}
