import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export const POINT_HISTORY_PAGE_SIZE = 20;

export type PointSummary = {
  paidBalance: number;
  freeBalance: number;
  totalBalance: number;
  expiringAmount: number;
  nextExpiresAt: string | null;
};

export type PointHistoryItem = {
  id: string;
  type: PointTransactionType;
  typeLabel: string;
  amount: number;
  amountLabel: string;
  refLabel: string | null;
  reason: string | null;
  createdAt: string;
  createdAtLabel: string;
};

export type PointHistoryPage = {
  items: PointHistoryItem[];
  page: number;
  hasNext: boolean;
};

export type PointReadResult<T> = { ok: true; data: T } | { ok: false };

type PointTransactionType =
  | "grant"
  | "spend"
  | "restore"
  | "revoke"
  | "expire"
  | "refund"
  | "refund_cancel";

const userIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidPattern = userIdPattern;
const historyColumns =
  "id,account_id,type,paid_amount,free_amount,reason,ref_type,created_at";
const typeLabels: Record<PointTransactionType, string> = {
  grant: "받음",
  spend: "사용",
  restore: "돌려받음",
  revoke: "회수",
  expire: "기간 만료",
  refund: "환불",
  refund_cancel: "환불 취소",
};
const refLabels: Record<string, string> = {
  reservation: "전화상담",
  saju_order: "AI 사주 결과지",
  saju_chat_order: "AI 대화 상담권",
  point_charge: "포인트 충전",
  signup: "회원가입",
  review: "후기 작성",
};
const hiddenReasonTypes = new Set<PointTransactionType>([
  "spend",
  "expire",
  "refund",
  "refund_cancel",
]);
const plusTypes = new Set<PointTransactionType>([
  "grant",
  "restore",
  "refund_cancel",
]);
const seoulPointDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const pointAmount = new Intl.NumberFormat("ko-KR");

function normalizeUserId(value: string) {
  const id = value.toLowerCase();
  return userIdPattern.test(id) ? id : null;
}

function asInteger(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value)) {
    return Number(value);
  }
  return null;
}

function asUuid(value: unknown) {
  return typeof value === "string" && uuidPattern.test(value)
    ? value.toLowerCase()
    : null;
}

function firstSummaryRow(data: unknown) {
  if (Array.isArray(data)) return data[0] ?? null;
  if (data && typeof data === "object") return data;
  return null;
}

function emptySummary(): PointSummary {
  return {
    paidBalance: 0,
    freeBalance: 0,
    totalBalance: 0,
    expiringAmount: 0,
    nextExpiresAt: null,
  };
}

function parseSummary(data: unknown): PointSummary | null {
  const row = firstSummaryRow(data);
  if (!row) return emptySummary();
  if (typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const paidBalance = asInteger(record.paid_balance);
  const freeBalance = asInteger(record.free_balance);
  const expiringAmount = asInteger(record.expiring_amount);
  if (paidBalance === null || freeBalance === null || expiringAmount === null) {
    return null;
  }
  const nextExpiresAt =
    record.next_expires_at == null
      ? null
      : typeof record.next_expires_at === "string" &&
          Number.isFinite(Date.parse(record.next_expires_at))
        ? record.next_expires_at
        : null;
  if (record.next_expires_at != null && nextExpiresAt === null) return null;
  return {
    paidBalance,
    freeBalance,
    totalBalance: paidBalance + freeBalance,
    expiringAmount,
    nextExpiresAt,
  };
}

function isTransactionType(value: unknown): value is PointTransactionType {
  return (
    value === "grant" ||
    value === "spend" ||
    value === "restore" ||
    value === "revoke" ||
    value === "expire" ||
    value === "refund" ||
    value === "refund_cancel"
  );
}

function formatPointAmount(amount: number, plus: boolean) {
  return `${plus ? "+" : "-"}${pointAmount.format(amount)}포인트`;
}

export function formatPointBalance(amount: number) {
  return `${pointAmount.format(amount)}포인트`;
}

function formatSeoulDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return seoulPointDate.format(date);
}

function parseHistoryRow(
  row: unknown,
  accountId: string,
): PointHistoryItem | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const id = asUuid(record.id);
  const rowAccountId = asUuid(record.account_id);
  const paidAmount = asInteger(record.paid_amount);
  const freeAmount = asInteger(record.free_amount);
  if (
    !id ||
    rowAccountId !== accountId ||
    !isTransactionType(record.type) ||
    paidAmount === null ||
    freeAmount === null
  ) {
    return null;
  }
  const amount = paidAmount + freeAmount;
  if (amount < 1) return null;
  if (typeof record.created_at !== "string") return null;
  const createdAtLabel = formatSeoulDate(record.created_at);
  if (!createdAtLabel) return null;
  const refType = typeof record.ref_type === "string" ? record.ref_type : null;
  const reasonText =
    typeof record.reason === "string" ? record.reason.trim() : "";
  return {
    id,
    type: record.type,
    typeLabel: typeLabels[record.type],
    amount,
    amountLabel: formatPointAmount(amount, plusTypes.has(record.type)),
    refLabel: refType ? (refLabels[refType] ?? null) : null,
    reason: hiddenReasonTypes.has(record.type) ? null : reasonText || null,
    createdAt: record.created_at,
    createdAtLabel,
  };
}

export function parsePointHistoryPage(value: unknown) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !/^[1-9]\d*$/.test(raw)) return 1;
  const page = Number(raw);
  return Number.isSafeInteger(page) ? page : 1;
}

export async function getMemberPointSummary(
  userId: string,
): Promise<PointReadResult<PointSummary>> {
  const memberId = normalizeUserId(userId);
  if (!memberId) return { ok: false };
  try {
    const { data, error } = await createAdminClient().rpc("get_point_summary", {
      p_user_id: memberId,
    });
    if (error) return { ok: false };
    const summary = parseSummary(data);
    if (!summary) return { ok: false };
    return { ok: true, data: summary };
  } catch {
    return { ok: false };
  }
}

async function readMemberPointAccountId(memberId: string) {
  const { data, error } = await createAdminClient()
    .from("point_accounts")
    .select("id,user_id")
    .eq("user_id", memberId)
    .maybeSingle();
  if (error) return { ok: false as const };
  if (!data) return { ok: true as const, accountId: null };
  const accountId = asUuid(data.id);
  const accountUserId = asUuid(data.user_id);
  if (!accountId || accountUserId !== memberId) return { ok: false as const };
  return { ok: true as const, accountId };
}

export async function getMemberPointHistory(
  userId: string,
  pageValue: unknown,
): Promise<PointReadResult<PointHistoryPage>> {
  const memberId = normalizeUserId(userId);
  if (!memberId) return { ok: false };
  const page = parsePointHistoryPage(pageValue);
  try {
    const account = await readMemberPointAccountId(memberId);
    if (!account.ok) return { ok: false };
    if (!account.accountId) {
      return {
        ok: true,
        data: { items: [], page, hasNext: false },
      };
    }
    const from = (page - 1) * POINT_HISTORY_PAGE_SIZE;
    const to = from + POINT_HISTORY_PAGE_SIZE;
    const { data, error } = await createAdminClient()
      .from("point_transactions")
      .select(historyColumns)
      .eq("account_id", account.accountId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    if (error || !Array.isArray(data)) return { ok: false };
    const items: PointHistoryItem[] = [];
    for (const row of data.slice(0, POINT_HISTORY_PAGE_SIZE)) {
      const item = parseHistoryRow(row, account.accountId);
      if (!item) return { ok: false };
      items.push(item);
    }
    return {
      ok: true,
      data: {
        items,
        page,
        hasNext: data.length > POINT_HISTORY_PAGE_SIZE,
      },
    };
  } catch {
    return { ok: false };
  }
}

export async function getMemberPointOverview(userId: string) {
  const summary = await getMemberPointSummary(userId);
  if (!summary.ok) return { ok: false as const };
  return { ok: true as const, summary: summary.data };
}
