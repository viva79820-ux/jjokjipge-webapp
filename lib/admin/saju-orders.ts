import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import { formatTime } from "./reservation-rules";
import {
  isSajuOrderId,
  SAJU_ORDER_PAGE_SIZE,
  sajuOrderLookup,
  sajuPaymentStatusLabel,
  type SajuGender,
  type SajuOrderFilters,
  type SajuPaymentMethod,
  type SajuPaymentStatus,
  type SajuReportStatus,
} from "./saju-order-rules";

export type AdminSajuOrderSummary = {
  id: string;
  order_no: string;
  created_at: string;
  product_name: string;
  customer_name: string;
  customer_phone: string;
  amount: number;
  payment_method: SajuPaymentMethod;
  payment_status: SajuPaymentStatus;
  depositor_name: string | null;
  deposit_due_at: string | null;
  deposit_confirmed_by: string | null;
  paid_at: string | null;
  report_status: SajuReportStatus;
  personal_purged_at: string | null;
};

export type AdminSajuOrderDetail = AdminSajuOrderSummary & {
  product_id: string;
  target_year: number | null;
  user_id: string | null;
  gender: SajuGender | null;
  birth_input: unknown;
  chart: unknown;
  chart_version: string | null;
  payment_id: string | null;
  kcp_tno: string | null;
  kcp_approval_started_at: string | null;
  expires_at: string | null;
  consent_at: string;
  consent_version: string;
  updated_at: string;
};

const summaryColumns =
  "id,order_no,created_at,product_name,customer_name,customer_phone,amount,payment_method,payment_status,depositor_name,deposit_due_at,deposit_confirmed_by,paid_at,report_status,personal_purged_at";

const detailColumns =
  "id,order_no,product_id,product_name,amount,target_year,user_id,customer_name,customer_phone,gender,birth_input,chart,chart_version,personal_purged_at,payment_status,payment_method,payment_id,kcp_tno,kcp_approval_started_at,depositor_name,deposit_due_at,deposit_confirmed_by,paid_at,report_status,expires_at,consent_at,consent_version,created_at,updated_at";

const reportColumns =
  "created_at,provider,model,input_tokens,output_tokens,cost_usd,prompt_version,content";

export function sajuBankTransferFields(row: AdminSajuOrderSummary) {
  if (row.payment_method !== "bank_transfer") return [];
  return [
    ["입금자명", row.depositor_name ?? "기록 없음"],
    ["입금 기한", formatTime(row.deposit_due_at)],
    ["확인 담당 ID", row.deposit_confirmed_by ?? "기록 없음"],
    ["입금 확인 시각", formatTime(row.paid_at)],
  ] as const;
}

export async function getSajuOrderList(filters: SajuOrderFilters) {
  if (!(await requireAdmin())) return null;
  const lookup = filters.q ? sajuOrderLookup(filters.q) : null;
  if (filters.q && !lookup) return { data: [], count: 0, now: Date.now() };
  const db = await createClient();
  let query = db.from("saju_orders").select(summaryColumns, { count: "exact" });
  if (filters.status) query = query.eq("payment_status", filters.status);
  if (lookup?.kind === "phone")
    query = query.eq("customer_phone", lookup.phone);
  if (lookup?.kind === "orderNo") query = query.eq("order_no", lookup.orderNo);
  const from = (filters.page - 1) * SAJU_ORDER_PAGE_SIZE;
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + SAJU_ORDER_PAGE_SIZE - 1)
    .returns<AdminSajuOrderSummary[]>();
  if (error || !data || count === null)
    throw new Error("AI 사주 주문 목록을 불러오지 못했습니다.");
  return { data, count, now: Date.now() };
}

export async function getSajuOrderDetail(id: string) {
  if (!(await requireAdmin())) return null;
  if (!isSajuOrderId(id)) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("saju_orders")
    .select(detailColumns)
    .eq("id", id)
    .returns<AdminSajuOrderDetail[]>()
    .maybeSingle();
  if (error) throw new Error("AI 사주 주문 상세를 불러오지 못했습니다.");
  return (
    data && {
      ...data,
      paymentStatusLabel: sajuPaymentStatusLabel(data, Date.now()),
    }
  );
}

export async function getSajuReport(orderId: string) {
  if (!(await requireAdmin())) return null;
  if (!isSajuOrderId(orderId)) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("saju_reports")
    .select(reportColumns)
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) throw new Error("AI 사주 결과지를 불러오지 못했습니다.");
  return data;
}
