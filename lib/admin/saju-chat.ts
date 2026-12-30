import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isSajuKcpPaymentMethod,
  isSajuOrderId,
  SAJU_ORDER_PAGE_SIZE,
  type SajuPaymentMethod,
} from "./saju-order-rules";

export const SAJU_CHAT_PAGE_SIZE = SAJU_ORDER_PAGE_SIZE;
export const SAJU_CHAT_RECENT_DAYS = 7;

export const sajuChatCharacters = ["mago", "seonnyeo", "todak"] as const;

export type SajuChatCharacter = (typeof sajuChatCharacters)[number];

export const sajuChatPaymentStatusLabels = {
  pending: "결제 대기",
  paid: "결제 완료",
  cancelled: "취소",
  refunded: "환불",
  refund_pending: "환불 처리 중",
  partially_refunded: "부분 환불",
} as const;

export const sajuChatStatusFilters = [
  "paid",
  "pending",
  "cancelled",
  "refunded",
  "refund_pending",
  "partially_refunded",
] as const;

export const sajuChatAvailabilityLabels = {
  usable: "사용 가능",
  used_up: "소진",
  expired: "기한 지남",
  unavailable: "사용 불가",
} as const;

export type SajuChatPaymentStatus = keyof typeof sajuChatPaymentStatusLabels;
export type SajuChatAvailability = keyof typeof sajuChatAvailabilityLabels;

export type SajuChatSearch = Record<string, string | string[] | undefined>;

export type SajuChatFilters = {
  status: SajuChatPaymentStatus | "";
  page: number;
};

export type SajuChatMember = {
  name: string | null;
  email: string | null;
};

export type SajuChatPassSummary = {
  id: string;
  orderId: string | null;
  passNo: string;
  memberLabel: string;
  amount: number;
  paymentMethod: SajuPaymentMethod | "points" | null;
  paymentStatus: string;
  questionsUsed: number;
  questionsTotal: number;
  paidAt: string | null;
  expiresAt: string | null;
  availability: SajuChatAvailability;
};

export type SajuChatThreadCharacterSummary = {
  characterKey: SajuChatCharacter;
  threads: number;
  members: number;
  guests: number;
  freeUsed: number;
  recent: number;
};

export type SajuChatThreadSummary = {
  characters: SajuChatThreadCharacterSummary[];
};

type PassRow = {
  id: string;
  order_id: string | null;
  user_id: string | null;
  amount: number;
  questions_total: number;
  questions_used: number;
  payment_status: string;
  paid_at: string | null;
  expires_at: string | null;
  created_at: string;
};

type ProfileName = {
  id: string;
  name: string | null;
};

type ChatOrderPaymentRow = {
  id: string;
  payment_method: SajuPaymentMethod | "points";
};

type ChatOrderRow = {
  id: string;
  payment_id: string | null;
  kcp_tno: string | null;
  payment_method: SajuPaymentMethod | "points";
  payment_status: string;
  depositor_name: string | null;
  deposit_due_at: string | null;
  amount: number;
  currency: string;
  paid_at: string | null;
  saju_chat_passes: {
    id: string;
    payment_status: string;
    questions_used: number;
    questions_total: number;
  } | null;
};

export type SajuChatOrderLookup =
  | { status: "invalid" }
  | { status: "not_found"; query: string }
  | {
      status: "found";
      query: string;
      order: ChatOrderRow;
      partialRefund: SajuChatPartialRefundDetails | null;
    };

type PartialRefundRow = {
  id: string;
  refund_kind: "full" | "partial";
  received_at: string;
  eligibility_basis: string;
  questions_to_revoke: number | null;
  expected_amount: number | null;
  portone_cancellation_id: string | null;
  bank_refund_reference: string | null;
  applied_at: string | null;
};

export type SajuChatPartialRefundDetails = {
  refund: PartialRefundRow | null;
  answered: number;
  inProgress: number;
  toRevoke: number;
};

const passColumns =
  "id,order_id,user_id,amount,questions_total,questions_used,payment_status,paid_at,expires_at,created_at";

// order_id의 고유 외래 키로 상담권을 연결한다. 미발급 주문의 상담권은 null이다.
const chatOrderColumns =
  "id,payment_id,kcp_tno,payment_method,payment_status,depositor_name,deposit_due_at,amount,currency,paid_at,saju_chat_passes(id,payment_status,questions_used,questions_total)";

type PendingDepositRow = Pick<
  ChatOrderRow,
  "id" | "depositor_name" | "deposit_due_at" | "amount"
> & { user_id: string | null };

const passReadError = "AI 대화 상담권 목록을 불러오지 못했습니다.";
const summaryReadError = "AI 대화 요약을 불러오지 못했습니다.";

const recentMs = SAJU_CHAT_RECENT_DAYS * 24 * 60 * 60 * 1000;

export function sajuChatPaymentStatusLabel(value: string) {
  return Object.hasOwn(sajuChatPaymentStatusLabels, value)
    ? sajuChatPaymentStatusLabels[value as SajuChatPaymentStatus]
    : "알 수 없음";
}

export function sajuChatPassNo(id: string) {
  return id.slice(0, 8);
}

// 이름이 있으면 이름을, 없으면 이메일을 보여 준다. 탈퇴로 user_id가 비면 상담권만 남는다.
export function sajuChatMemberLabel(
  userId: string | null,
  member: SajuChatMember | null,
) {
  if (userId === null) return "탈퇴 회원";
  const name = member?.name?.trim() ?? "";
  if (name) return name;
  const email = member?.email?.trim() ?? "";
  if (email) return email;
  return "등록된 이름이 없어요.";
}

// 상담권 사용 조건은 만료 시각이 지금보다 이후인 것이다. 같은 시각이면 기한이 지난 것이다.
export function sajuChatAvailability(
  row: {
    questions_used: number;
    questions_total: number;
    expires_at: string | null;
    payment_status?: string;
  },
  now: Date,
): SajuChatAvailability {
  if (
    isSajuChatPartialRefundStatus(row.payment_status) ||
    row.payment_status === "refunded"
  )
    return "unavailable";
  if (row.questions_used >= row.questions_total) return "used_up";
  const expires = row.expires_at ? Date.parse(row.expires_at) : Number.NaN;
  if (!Number.isNaN(expires) && expires <= now.getTime()) return "expired";
  return "usable";
}

function isSajuChatPartialRefundStatus(status: string | undefined) {
  return status === "refund_pending" || status === "partially_refunded";
}

export function canReflectSajuChatFullRefund(order: ChatOrderRow) {
  return (
    isSajuKcpPaymentMethod(order.payment_method) &&
    order.payment_status === "paid" &&
    !isSajuChatPartialRefundStatus(order.saju_chat_passes?.payment_status)
  );
}

export function sajuChatRecentSince(now: Date) {
  return new Date(now.getTime() - recentMs).toISOString();
}

export function parseSajuChatFilters(
  search: SajuChatSearch,
): SajuChatFilters | null {
  if (
    Object.keys(search).some((key) => key !== "status" && key !== "page") ||
    Array.isArray(search.status) ||
    Array.isArray(search.page)
  )
    return null;
  const status = typeof search.status === "string" ? search.status : "";
  const page =
    typeof search.page === "string" && search.page ? search.page : "1";
  if (status && !Object.hasOwn(sajuChatPaymentStatusLabels, status))
    return null;
  if (!/^[1-9]\d{0,6}$/.test(page)) return null;
  return {
    status: status as SajuChatFilters["status"],
    page: Number(page),
  };
}

export function sajuChatListUrl(
  filters: SajuChatFilters,
  page = filters.page,
  orderId?: string,
) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (page > 1) params.set("page", String(page));
  if (orderId) params.set("order", orderId);
  const query = params.toString();
  return query ? `/admin/saju-chat?${query}` : "/admin/saju-chat";
}

export async function getSajuChatOrder(
  value: SajuChatSearch[string],
): Promise<SajuChatOrderLookup | null> {
  if (!(await requireAdmin())) return null;
  const query = typeof value === "string" ? value.trim() : "";
  const paymentIdPrefix = "saju-chat-";
  let column: "id" | "payment_id" | "kcp_tno";
  if (isSajuOrderId(query)) column = "id";
  else if (
    (query.startsWith(paymentIdPrefix) &&
      isSajuOrderId(query.slice(paymentIdPrefix.length))) ||
    /^c[0-9a-f]{32}$/.test(query)
  )
    column = "payment_id";
  else if (/^[A-Za-z0-9]{14}$/.test(query)) column = "kcp_tno";
  else return { status: "invalid" };

  // 상담권 주문은 기존 DB 권한상 서비스 역할로만 읽을 수 있다.
  const db = createAdminClient();
  const { data: order, error } = await db
    .from("saju_chat_orders")
    .select(chatOrderColumns)
    .eq(column, query)
    .maybeSingle<ChatOrderRow>();
  if (error) throw new Error("AI 대화 상담권 주문을 불러오지 못했습니다.");
  if (!order) return { status: "not_found", query };
  return {
    status: "found",
    query,
    order,
    partialRefund: await readPartialRefundDetails(db, order),
  };
}

async function readPartialRefundDetails(
  db: ReturnType<typeof createAdminClient>,
  order: ChatOrderRow,
): Promise<SajuChatPartialRefundDetails | null> {
  const pass = order.saju_chat_passes;
  if (!pass) return null;
  const inRefund =
    isSajuChatPartialRefundStatus(order.payment_status) ||
    isSajuChatPartialRefundStatus(pass.payment_status) ||
    ((order.payment_method === "bank_transfer" ||
      order.payment_method === "points") &&
      order.payment_status === "refunded");
  if (
    !inRefund &&
    (order.payment_status !== "paid" || pass.payment_status !== "paid")
  ) {
    return null;
  }

  const [refundResult, pendingResult] = await Promise.all([
    inRefund
      ? db
          .from("saju_chat_partial_refunds")
          .select(
            "id,refund_kind,received_at,eligibility_basis,questions_to_revoke,expected_amount,portone_cancellation_id,bank_refund_reference,applied_at",
          )
          .eq("order_id", order.id)
          .is("voided_at", null)
          .maybeSingle<PartialRefundRow>()
      : null,
    db
      .from("saju_chat_pass_uses")
      .select("request_id", { count: "exact", head: true })
      .eq("pass_id", pass.id)
      .eq("status", "consumed"),
  ]);
  if (
    refundResult?.error ||
    (inRefund && !refundResult?.data) ||
    pendingResult.error ||
    pendingResult.count === null
  ) {
    throw new Error("부분 환불 정보를 불러오지 못했습니다.");
  }
  const refund = refundResult?.data ?? null;
  const inProgress = pendingResult.count;
  const toRevoke =
    refund?.questions_to_revoke ?? pass.questions_total - pass.questions_used;
  const answered =
    refund?.expected_amount != null
      ? pass.questions_total - toRevoke
      : Math.max(0, pass.questions_used - inProgress);
  return { refund, answered, inProgress, toRevoke };
}

export async function getSajuChatPendingDeposits(page: number) {
  if (!(await requireAdmin())) return null;
  const from = (page - 1) * SAJU_CHAT_PAGE_SIZE;
  const db = createAdminClient();
  const { data, error, count } = await db
    .from("saju_chat_orders")
    .select("id,user_id,depositor_name,deposit_due_at,amount", {
      count: "exact",
    })
    .eq("payment_method", "bank_transfer")
    .eq("payment_status", "pending")
    .order("deposit_due_at")
    .order("id")
    .range(from, from + SAJU_CHAT_PAGE_SIZE - 1)
    .returns<PendingDepositRow[]>();
  const readError = "무통장 입금 대기 주문을 불러오지 못했습니다.";
  if (error || !data || count === null) throw new Error(readError);

  const ids = [
    ...new Set(data.flatMap((row) => (row.user_id ? [row.user_id] : []))),
  ];
  const profiles = ids.length
    ? await db
        .from("profiles")
        .select("id,name")
        .in("id", ids)
        .returns<ProfileName[]>()
    : null;
  if (profiles?.error) throw new Error(readError);
  const names = new Map(
    profiles?.data?.map((profile) => [profile.id, profile.name]),
  );
  const now = Date.now();
  return {
    count,
    data: data.map(({ user_id, ...row }) => ({
      ...row,
      memberLabel: user_id
        ? names.get(user_id)?.trim() || "등록된 이름 없음"
        : "탈퇴 회원",
      overdue:
        row.deposit_due_at !== null && Date.parse(row.deposit_due_at) <= now,
    })),
  };
}

export async function getSajuChatPassList(filters: SajuChatFilters) {
  if (!(await requireAdmin())) return null;
  const db = await createClient();
  let query = db
    .from("saju_chat_passes")
    .select(passColumns, { count: "exact" });
  if (filters.status) query = query.eq("payment_status", filters.status);
  const from = (filters.page - 1) * SAJU_CHAT_PAGE_SIZE;
  const { data, error, count } = await query
    .order("paid_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + SAJU_CHAT_PAGE_SIZE - 1)
    .returns<PassRow[]>();
  if (error || !data || count === null) throw new Error(passReadError);
  const members = await readMembers(
    db,
    data.flatMap((row) => (row.user_id ? [row.user_id] : [])),
  );
  const paymentMethods = await readPassOrderPaymentMethods(
    data.flatMap((row) => (row.order_id ? [row.order_id] : [])),
  );
  const now = new Date();
  return {
    data: data.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      passNo: sajuChatPassNo(row.id),
      memberLabel: sajuChatMemberLabel(
        row.user_id,
        row.user_id ? (members.get(row.user_id) ?? null) : null,
      ),
      amount: row.amount,
      paymentMethod: row.order_id
        ? (paymentMethods.get(row.order_id) ?? null)
        : null,
      paymentStatus: row.payment_status,
      questionsUsed: row.questions_used,
      questionsTotal: row.questions_total,
      paidAt: row.paid_at,
      expiresAt: row.expires_at,
      availability: sajuChatAvailability(row, now),
    })),
    count,
  };
}

export async function getSajuChatThreadSummary(now = new Date()) {
  if (!(await requireAdmin())) return null;
  const db = await createClient();
  const since = sajuChatRecentSince(now);
  const characters = await Promise.all(
    sajuChatCharacters.map((characterKey) =>
      characterSummary(db, characterKey, since),
    ),
  );
  return { characters };
}

async function characterSummary(
  db: Awaited<ReturnType<typeof createClient>>,
  characterKey: SajuChatCharacter,
  since: string,
): Promise<SajuChatThreadCharacterSummary> {
  const base = () =>
    db
      .from("saju_chat_threads")
      .select("id", { count: "exact", head: true })
      .eq("character_key", characterKey);
  const [threads, members, guests, freeUsed, recent] = await Promise.all([
    readCount(base()),
    readCount(base().not("user_id", "is", null)),
    readCount(base().is("user_id", null)),
    readCount(base().eq("free_question_used", true)),
    readCount(base().gte("last_used_at", since)),
  ]);
  return { characterKey, threads, members, guests, freeUsed, recent };
}

async function readCount(query: PromiseLike<unknown>) {
  const result = (await query) as {
    count: number | null;
    error: unknown;
  };
  if (result.error || result.count === null) throw new Error(summaryReadError);
  return result.count;
}

async function readPassOrderPaymentMethods(orderIds: string[]) {
  const methods = new Map<string, SajuPaymentMethod | "points">();
  const ids = [...new Set(orderIds)];
  if (!ids.length) return methods;
  // 상담권 주문은 기존 DB 권한상 서비스 역할로만 읽을 수 있다.
  const db = createAdminClient();
  const { data, error } = await db
    .from("saju_chat_orders")
    .select("id,payment_method")
    .in("id", ids)
    .returns<ChatOrderPaymentRow[]>();
  if (error || !data) throw new Error(passReadError);
  for (const row of data) {
    if (typeof row.id !== "string" || typeof row.payment_method !== "string")
      throw new Error(passReadError);
    methods.set(row.id, row.payment_method);
  }
  if (ids.some((id) => !methods.has(id))) throw new Error(passReadError);
  return methods;
}

async function readMembers(
  db: Awaited<ReturnType<typeof createClient>>,
  userIds: string[],
) {
  const ids = [...new Set(userIds)];
  const members = new Map<string, SajuChatMember>();
  if (!ids.length) return members;
  const profiles = await db
    .from("profiles")
    .select("id,name")
    .in("id", ids)
    .returns<ProfileName[]>();
  if (profiles.error || !profiles.data) throw new Error(passReadError);
  for (const row of profiles.data) {
    members.set(row.id, {
      name: typeof row.name === "string" ? row.name : null,
      email: null,
    });
  }
  const nameless = ids.filter((id) => !members.get(id)?.name?.trim());
  await Promise.all(
    nameless.map(async (id) => {
      const current = members.get(id) ?? { name: null, email: null };
      members.set(id, { ...current, email: await readAuthEmail(id) });
    }),
  );
  return members;
}

async function readAuthEmail(id: string) {
  try {
    const result = await createAdminClient().auth.admin.getUserById(id);
    const email = result.data.user?.email;
    return typeof email === "string" && email.trim() ? email.trim() : null;
  } catch {
    return null;
  }
}
