export const sajuPaymentStatusLabels = {
  pending: "대기",
  paid: "완료",
  cancelled: "취소",
  refunded: "환불",
} as const;

export const sajuPaymentMethodLabels = {
  kcp_test: "KCP 테스트",
  kcp_live: "KCP 카드",
  portone_test: "포트원 테스트",
  portone_live: "포트원 실결제",
  bank_transfer: "무통장",
  points: "포인트",
} as const;

export const sajuReportStatusLabels = {
  none: "대기",
  generating: "생성 중",
  ready: "완료",
  failed: "실패",
} as const;

export const sajuGenderLabels = {
  female: "여성",
  male: "남성",
} as const;

export type SajuPaymentStatus = keyof typeof sajuPaymentStatusLabels;
export type SajuPaymentMethod = keyof typeof sajuPaymentMethodLabels;
export type SajuReportStatus = keyof typeof sajuReportStatusLabels;
export type SajuGender = keyof typeof sajuGenderLabels;

export type SajuOrderSearch = Record<string, string | string[] | undefined>;
export type SajuOrderFilters = {
  status: SajuPaymentStatus | "";
  q: string;
  page: number;
};

export const SAJU_ORDER_PAGE_SIZE = 50;
export const sajuOrderConflictMessage =
  "다른 작업으로 주문이 변경됐습니다. 새로고침 후 다시 확인해 주세요.";
export const sajuKcpApprovalStartedMessage =
  "결제 승인 처리 중이거나 확인이 필요한 주문입니다. 카드 결제 확인 메뉴에서 확인해 주세요.";
export const sajuPointRefundReplayedMessage =
  "이미 환불하고 포인트를 돌려준 주문입니다.";
export const sajuPointRefundRetryMessage =
  "포인트 환불 결과를 확인하지 못했습니다. 같은 버튼을 다시 눌러 확인해 주세요.";

const SAJU_ORDER_NO =
  /^A-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$/;

const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const BRANCHES = [
  "子",
  "丑",
  "寅",
  "卯",
  "辰",
  "巳",
  "午",
  "未",
  "申",
  "酉",
  "戌",
  "亥",
];

const ELEMENT_LABELS = [
  ["wood", "목"],
  ["fire", "화"],
  ["earth", "토"],
  ["metal", "금"],
  ["water", "수"],
] as const;

export function isSajuOrderId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function isSajuKcpPaymentMethod(
  value: unknown,
): value is "kcp_test" | "kcp_live" {
  return value === "kcp_test" || value === "kcp_live";
}

export function sajuLabel<T extends string>(
  labels: Record<T, string>,
  value: string,
) {
  return Object.hasOwn(labels, value) ? labels[value as T] : "알 수 없음";
}

export function sajuPaymentStatusLabel(
  row: SajuTransitionRow & { deposit_due_at: string | null },
  now: number,
) {
  if (row.payment_method === "bank_transfer") {
    if (row.payment_status === "pending") {
      return row.deposit_due_at && Date.parse(row.deposit_due_at) <= now
        ? "입금 기한 지남"
        : "입금 대기";
    }
    if (row.payment_status === "paid") return "입금 확인";
  }
  return sajuLabel(sajuPaymentStatusLabels, row.payment_status);
}

export function sajuStatusBadgeTone(label: string) {
  if (label === "입금 대기" || label === "대기") return "wait" as const;
  if (label === "입금 확인") return "confirmed" as const;
  if (label === "입금 기한 지남" || label === "취소") return "quiet" as const;
  if (label === "완료") return "done" as const;
  return "soft" as const;
}

export function sajuOrderLookup(value: string) {
  const compact = value.trim().replaceAll(" ", "");
  if (!compact) return null;
  const digits = compact.replaceAll("-", "");
  if (/^010\d{8}$/.test(digits) && /^[0-9-]+$/.test(compact)) {
    return {
      kind: "phone" as const,
      phone: `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`,
    };
  }
  const orderNo = compact.toUpperCase();
  if (SAJU_ORDER_NO.test(orderNo)) return { kind: "orderNo" as const, orderNo };
  return null;
}

export function parseSajuOrderFilters(
  search: SajuOrderSearch,
): SajuOrderFilters | null {
  if (
    Object.keys(search).some(
      (key) => key !== "status" && key !== "q" && key !== "page",
    ) ||
    Array.isArray(search.status) ||
    Array.isArray(search.q) ||
    Array.isArray(search.page)
  )
    return null;
  const status = typeof search.status === "string" ? search.status : "";
  const q = typeof search.q === "string" ? search.q.trim() : "";
  const page =
    typeof search.page === "string" && search.page ? search.page : "1";
  if (status && !Object.hasOwn(sajuPaymentStatusLabels, status)) return null;
  if (q.length > 30 || (q && !sajuOrderLookup(q))) return null;
  if (!/^[1-9]\d{0,6}$/.test(page)) return null;
  return {
    status: status as SajuOrderFilters["status"],
    q,
    page: Number(page),
  };
}

export function sajuOrderListUrl(
  filters: SajuOrderFilters,
  page = filters.page,
) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.q) params.set("q", filters.q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/saju-orders?${query}` : "/admin/saju-orders";
}

export function safeSajuOrderReturn(value: string | string[] | undefined) {
  if (typeof value !== "string" || value.length > 1000)
    return "/admin/saju-orders";
  try {
    const url = new URL(value, "https://internal.invalid");
    if (
      url.origin !== "https://internal.invalid" ||
      url.pathname !== "/admin/saju-orders" ||
      url.hash
    )
      return "/admin/saju-orders";
    const search: SajuOrderSearch = {};
    for (const [key] of url.searchParams) {
      const values = url.searchParams.getAll(key);
      search[key] = values.length === 1 ? values[0] : values;
    }
    const filters = parseSajuOrderFilters(search);
    return filters ? sajuOrderListUrl(filters) : "/admin/saju-orders";
  } catch {
    return "/admin/saju-orders";
  }
}

export type SajuTransitionRow = {
  payment_status: SajuPaymentStatus;
  payment_method: SajuPaymentMethod;
};

export type SajuOrderUpdate =
  { payment_status: "cancelled" } | { payment_status: "refunded" };

export type SajuOrderTransition =
  | {
      ok: true;
      patch: SajuOrderUpdate;
      expectStatus: "pending" | "paid";
    }
  | { ok: false; error: string };

export function sajuOrderTransition(
  row: SajuTransitionRow,
  action: string,
): SajuOrderTransition {
  if (action === "cancel") {
    if (row.payment_status !== "pending")
      return {
        ok: false,
        error: "결제 대기 중인 주문만 취소할 수 있습니다.",
      };
    return {
      ok: true,
      expectStatus: "pending",
      patch: { payment_status: "cancelled" },
    };
  }
  if (action === "refund") {
    if (isSajuKcpPaymentMethod(row.payment_method))
      return {
        ok: false,
        error: "KCP 카드 주문은 카드 결제 전액 취소로 처리해 주세요.",
      };
    if (row.payment_status !== "paid")
      return {
        ok: false,
        error: "결제 완료된 주문만 환불 완료로 표시할 수 있습니다.",
      };
    return {
      ok: true,
      expectStatus: "paid",
      patch: { payment_status: "refunded" },
    };
  }
  return { ok: false, error: "올바른 처리 동작을 선택해 주세요." };
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  return value as Record<string, unknown>;
}

function whole(value: unknown, min: number, max: number) {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export type SajuBirthView = {
  calendar: "양력" | "음력";
  date: string;
  leapMonth: "예" | "아니오";
  time: string;
};

export function readBirthInput(value: unknown): SajuBirthView | null {
  const input = record(value);
  if (!input) return null;
  const calendar =
    input.calendar === "solar"
      ? "양력"
      : input.calendar === "lunar"
        ? "음력"
        : null;
  if (
    !calendar ||
    !whole(input.year, 1890, 2101) ||
    !whole(input.month, 1, 12) ||
    !whole(input.day, 1, 31)
  )
    return null;
  if (input.isLeapMonth !== undefined && typeof input.isLeapMonth !== "boolean")
    return null;
  const unknownTime = input.hour === null && input.minute === null;
  const knownTime = whole(input.hour, 0, 23) && whole(input.minute, 0, 59);
  if (!unknownTime && !knownTime) return null;
  return {
    calendar,
    date: `${input.year}-${pad(input.month as number)}-${pad(input.day as number)}`,
    leapMonth: input.isLeapMonth === true ? "예" : "아니오",
    time: unknownTime
      ? "시간 모름"
      : `${pad(input.hour as number)}:${pad(input.minute as number)}`,
  };
}

function pillarText(value: unknown) {
  const pillar = record(value);
  if (
    !pillar ||
    typeof pillar.stem !== "string" ||
    typeof pillar.branch !== "string" ||
    !STEMS.includes(pillar.stem) ||
    !BRANCHES.includes(pillar.branch)
  )
    return null;
  return `${pillar.stem}${pillar.branch}`;
}

export type SajuChartView = {
  year: string;
  month: string;
  day: string;
  hour: string;
  elements: string;
};

export function readChart(value: unknown): SajuChartView | null {
  const chart = record(value);
  if (!chart) return null;
  const year = pillarText(chart.year);
  const month = pillarText(chart.month);
  const day = pillarText(chart.day);
  const hour = chart.hour === null ? "시간 모름" : pillarText(chart.hour);
  const elements = record(chart.elements);
  if (!year || !month || !day || !hour || !elements) return null;
  const counts = ELEMENT_LABELS.map(([key, label]) => {
    const count = elements[key];
    if (!whole(count, 0, 8)) return null;
    return `${label} ${count}`;
  });
  if (counts.some((count) => count === null)) return null;
  return {
    year,
    month,
    day,
    hour,
    elements: counts.join(", "),
  };
}

export function sajuReportButton(
  paymentStatus: string,
  reportStatus: string,
  paymentMethod?: SajuPaymentMethod,
) {
  if (paymentStatus !== "paid") return null;
  if (
    (paymentMethod === "bank_transfer" || paymentMethod === "points") &&
    (reportStatus === "none" || reportStatus === "generating")
  )
    return { label: "결과지 다시 만들기", again: true };
  if (reportStatus === "none") return { label: "결과지 만들기", again: false };
  if (reportStatus === "failed")
    return { label: "결과지 다시 만들기", again: true };
  return null;
}

export function sajuReportRetryMessage(result: {
  ok: boolean;
  status?: string;
  error?: string;
}) {
  if (
    result.ok &&
    (result.status === "ready" || result.status === "already_ready")
  )
    return "결과지가 준비됐어요.";
  if (!result.ok && result.error === "in_progress")
    return "지금 만드는 중이에요. 잠시 뒤 새로 고침해 주세요.";
  if (!result.ok && result.error === "limit_reached")
    return "이번 달 AI 사용 한도에 닿았어요. 한도를 확인해 주세요.";
  if (!result.ok && result.error === "not_paid")
    return "결제 완료된 주문만 만들 수 있어요.";
  return "결과지를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.";
}

const REPORT_PROVIDERS = ["gemini", "openai", "mock"];

export type SajuReportView = {
  createdAt: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost: string;
  promptVersion: string;
  title: string;
  summary: string;
};

function codePoints(value: string) {
  return Array.from(value);
}

function clippedText(value: unknown, max: number) {
  if (typeof value !== "string") return "없음";
  const trimmed = value.trim();
  if (!trimmed) return "없음";
  const chars = codePoints(trimmed);
  return chars.length <= max ? trimmed : chars.slice(0, max).join("");
}

function countOf(value: unknown) {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 2_000_000_000
  )
    return value;
  return null;
}

// 저장된 달러 금액을 소수 넷째 자리에서 반올림한다.
function reportCost(value: unknown) {
  if (value === null) return "없음";
  const text =
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value < 1_000_000
      ? value.toFixed(6)
      : typeof value === "string"
        ? value.trim()
        : "";
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const digits = `${fraction}000000`.slice(0, 6).split("").map(Number);
  let carry = digits[4] >= 5 ? 1 : 0;
  const kept = digits.slice(0, 4);
  for (let index = kept.length - 1; index >= 0 && carry; index -= 1) {
    const sum = kept[index] + carry;
    kept[index] = sum % 10;
    carry = sum >= 10 ? 1 : 0;
  }
  const roundedWhole = carry
    ? String(Number(whole) + 1)
    : String(Number(whole));
  return `${roundedWhole}.${kept.join("")}달러`;
}

export function readSajuReport(value: unknown): SajuReportView | null {
  const row = record(value);
  if (!row || !Object.hasOwn(row, "cost_usd")) return null;
  if (
    typeof row.created_at !== "string" ||
    !Number.isFinite(Date.parse(row.created_at))
  )
    return null;
  if (
    typeof row.provider !== "string" ||
    !REPORT_PROVIDERS.includes(row.provider)
  )
    return null;
  if (
    typeof row.model !== "string" ||
    codePoints(row.model.trim()).length < 1 ||
    codePoints(row.model.trim()).length > 100
  )
    return null;
  const inputTokens = countOf(row.input_tokens);
  const outputTokens = countOf(row.output_tokens);
  const cost = reportCost(row.cost_usd);
  if (
    inputTokens === null ||
    outputTokens === null ||
    cost === null ||
    typeof row.prompt_version !== "string"
  )
    return null;
  const promptVersion = row.prompt_version.trim();
  if (
    codePoints(promptVersion).length < 1 ||
    codePoints(promptVersion).length > 40
  )
    return null;
  const content = record(row.content);
  return {
    createdAt: row.created_at,
    provider: row.provider,
    model: row.model.trim(),
    inputTokens,
    outputTokens,
    cost,
    promptVersion,
    title: clippedText(content?.title, 40),
    summary: clippedText(content?.summary, 100),
  };
}
