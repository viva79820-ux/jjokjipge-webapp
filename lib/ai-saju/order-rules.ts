import { formatPhone } from "@/lib/reservations/rules";
import { calculateSaju } from "@/lib/saju";
import type { SajuChart, SajuError, SajuInput } from "@/lib/saju";

export const SAJU_CONSENT_VERSION = "2026-12-saju-v2";

const NAME_REQUIRED = "이름을 입력해 주세요.";
const NAME_TOO_LONG = "이름은 30자까지 쓸 수 있어요.";
const PHONE_INVALID = "휴대폰 번호 11자리를 입력해 주세요.";
const GENDER_REQUIRED = "성별을 골라 주세요.";
const CONSENT_REQUIRED = "개인정보 수집·이용에 동의해 주세요.";
const PRODUCT_INVALID = "상품을 다시 골라 주세요.";
const LOOKUP_INVALID = "이름과 휴대폰 번호를 확인해 주세요.";

const PRODUCT_SLUG_PATTERN = /^[a-z0-9-]{1,50}$/;
const STORED_PHONE_PATTERN = /^010-[0-9]{4}-[0-9]{4}$/;

export type SajuOrderValue = {
  productSlug: string;
  customerName: string;
  customerPhone: string;
  gender: "female" | "male";
  birthInput: SajuInput;
  chart: SajuChart;
  consentVersion: typeof SAJU_CONSENT_VERSION;
};

export type SajuOrderErrors = Partial<
  Record<
    | "productSlug"
    | "name"
    | "phone"
    | "gender"
    | "birth"
    | "consent"
    | "depositorName",
    string
  >
>;

export type SajuOrderFormResult =
  { ok: true; value: SajuOrderValue } | { ok: false; errors: SajuOrderErrors };

export type SajuLookupValue = {
  customerName: string;
  customerPhone: string;
};

export type SajuLookupResult =
  { ok: true; value: SajuLookupValue } | { ok: false; error: string };

function checked(value: unknown) {
  return value === true || value === "true" || value === "on";
}

function wholeNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function readCustomerName(value: unknown) {
  if (typeof value !== "string") {
    return { ok: false as const, message: NAME_REQUIRED };
  }
  const name = value.trim();
  if (!name) return { ok: false as const, message: NAME_REQUIRED };
  if (Array.from(name).length > 30) {
    return { ok: false as const, message: NAME_TOO_LONG };
  }
  return { ok: true as const, value: name };
}

function readGender(value: unknown) {
  if (value === "female" || value === "male") return value;
  return null;
}

export function normalizeKoreanMobile(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const digits = String(raw).replace(/\D/g, "");
  if (!/^010\d{8}$/.test(digits)) return null;
  const phone = formatPhone(digits);
  if (!STORED_PHONE_PATTERN.test(phone)) return null;
  return phone;
}

export function sajuErrorMessage(error: SajuError): string {
  switch (error) {
    case "invalid_date":
      return "없는 날짜예요. 생년월일을 다시 확인해 주세요.";
    case "invalid_time":
      return "태어난 시각을 다시 확인해 주세요.";
    case "invalid_leap_month":
      return "그해에는 그 달의 윤달이 없어요.";
    case "nonexistent_time":
      return "서머타임 때문에 그 시각은 없었어요. 30분~1시간 뒤로 넣어 주세요.";
    case "out_of_range":
      return "1900년부터 2099년 사이만 볼 수 있어요.";
    default: {
      const unreachable: never = error;
      return unreachable;
    }
  }
}

function parseBirth(raw: Record<string, unknown>) {
  const calendar =
    typeof raw.calendar === "string" ? raw.calendar.trim() : raw.calendar;
  const timeUnknown = checked(raw.timeUnknown);
  const year = wholeNumber(raw.year);
  const month = wholeNumber(raw.month);
  const day = wholeNumber(raw.day);
  const hour = wholeNumber(raw.hour);
  const minute = wholeNumber(raw.minute);
  const isLeapMonth = calendar === "lunar" && checked(raw.leapMonth);
  const result = calculateSaju({
    calendar: calendar as SajuInput["calendar"],
    year: year === null ? Number.NaN : year,
    month: month === null ? Number.NaN : month,
    day: day === null ? Number.NaN : day,
    isLeapMonth,
    hour: timeUnknown ? null : hour === null ? Number.NaN : hour,
    minute: timeUnknown ? null : minute === null ? Number.NaN : minute,
  });
  if (!result.ok) {
    return { ok: false as const, message: sajuErrorMessage(result.error) };
  }
  const birthInput: SajuInput = {
    calendar: calendar as SajuInput["calendar"],
    year: year as number,
    month: month as number,
    day: day as number,
    isLeapMonth,
    hour: timeUnknown ? null : (hour as number),
    minute: timeUnknown ? null : (minute as number),
  };
  return { ok: true as const, birthInput, chart: result.chart };
}

export function parseSajuOrderForm(
  raw: Record<string, unknown>,
): SajuOrderFormResult {
  const errors: SajuOrderErrors = {};
  const productSlug =
    typeof raw.productSlug === "string" ? raw.productSlug : "";
  if (!PRODUCT_SLUG_PATTERN.test(productSlug)) {
    errors.productSlug = PRODUCT_INVALID;
  }
  const name = readCustomerName(raw.name);
  if (!name.ok) errors.name = name.message;
  const phone = normalizeKoreanMobile(raw.phone);
  if (!phone) errors.phone = PHONE_INVALID;
  const gender = readGender(raw.gender);
  if (!gender) errors.gender = GENDER_REQUIRED;
  const birth = parseBirth(raw);
  if (!birth.ok) errors.birth = birth.message;
  if (!checked(raw.consent)) errors.consent = CONSENT_REQUIRED;

  if (
    !name.ok ||
    !phone ||
    !gender ||
    !birth.ok ||
    errors.productSlug ||
    errors.consent
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      productSlug,
      customerName: name.value,
      customerPhone: phone,
      gender,
      birthInput: birth.birthInput,
      chart: birth.chart,
      consentVersion: SAJU_CONSENT_VERSION,
    },
  };
}

export function parseLookupForm(
  raw: Record<string, unknown>,
): SajuLookupResult {
  const name = readCustomerName(raw.name);
  const phone = normalizeKoreanMobile(raw.phone);
  if (!name.ok || !phone) return { ok: false, error: LOOKUP_INVALID };
  return {
    ok: true,
    value: { customerName: name.value, customerPhone: phone },
  };
}

export function parseSajuDepositorName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (
    /\p{Cc}/u.test(name) ||
    !/(?![\p{Default_Ignorable_Code_Point}\u2800])[\p{L}\p{N}\p{S}\p{P}]/u.test(
      name,
    )
  ) {
    return {
      ok: false as const,
      message: "입금자명에 보이는 글자를 넣어 주세요.",
    };
  }
  if (Array.from(name).length > 20) {
    return { ok: false as const, message: "입금자명은 20자까지 쓸 수 있어요." };
  }
  return { ok: true as const, value: name };
}
