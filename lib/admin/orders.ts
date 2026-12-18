import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  hidesCancelled,
  isOrderUuid,
  ORDER_PAGE_SIZE,
  type AdminOrderStatus,
  type OrderFilters,
  type OrderPaymentMethod,
} from "./order-rules";

export type AdminOrderSummary = {
  id: string;
  order_no: string;
  customer_name: string;
  status: AdminOrderStatus;
  payment_method: OrderPaymentMethod;
  total: number;
  tracking_number: string | null;
  requires_shipping: boolean;
  created_at: string;
};

const summaryColumns =
  "id,order_no,customer_name,status,payment_method,total,tracking_number,requires_shipping,created_at";

export type AdminOrderDetail = AdminOrderSummary & {
  updated_at: string;
  customer_phone: string;
  customer_email: string;
  postal_code: string | null;
  address_line1: string | null;
  address_line2: string | null;
  subtotal: number;
  shipping_fee: number;
  payment_confirmed_at: string | null;
  shipped_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  kcp_tno: string | null;
  kcp_refunded_amount: number;
  order_items: {
    line_no: number;
    product_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
};

type OrderConsultRequest = {
  // Keep the database text as-is, including dates in the lunar calendar.
  birth_date: string;
  calendar: "solar" | "lunar" | "lunar_leap";
  birth_time: string | null;
  gender: "female" | "male";
  question: string;
};

export type OrderConsultResult =
  { status: "success"; data: OrderConsultRequest | null } | { status: "error" };

async function readOrderConsultRequest(
  db: Awaited<ReturnType<typeof createClient>>,
  orderId: string,
): Promise<OrderConsultResult> {
  try {
    const { data, error } = await db
      .from("order_consult_requests")
      .select("birth_date,calendar,birth_time,gender,question")
      .eq("order_id", orderId)
      .returns<OrderConsultRequest[]>()
      .maybeSingle();
    if (error) return { status: "error" };
    return { status: "success", data };
  } catch {
    return { status: "error" };
  }
}

export async function getOrderList(filters: OrderFilters) {
  if (!(await requireAdmin())) return null;
  const db = await createClient();
  let query = db.from("orders").select(summaryColumns, { count: "exact" });
  if (filters.status) query = query.eq("status", filters.status);
  else if (hidesCancelled(filters)) query = query.neq("status", "cancelled");
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(
      (filters.page - 1) * ORDER_PAGE_SIZE,
      filters.page * ORDER_PAGE_SIZE - 1,
    )
    .returns<AdminOrderSummary[]>();
  if (error || !data || count === null)
    throw new Error("주문 목록을 불러오지 못했습니다.");
  let hiddenCancelled = 0;
  if (hidesCancelled(filters)) {
    const hidden = await db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "cancelled");
    if (hidden.error || hidden.count === null)
      throw new Error("주문 목록을 불러오지 못했습니다.");
    hiddenCancelled = hidden.count;
  }
  return { data, count, hiddenCancelled };
}

export async function getOrderDetail(id: string) {
  if (!(await requireAdmin())) return null;
  if (!isOrderUuid(id)) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("orders")
    .select(
      `${summaryColumns},updated_at,customer_phone,customer_email,postal_code,address_line1,address_line2,subtotal,shipping_fee,payment_confirmed_at,shipped_at,completed_at,cancelled_at,kcp_tno,kcp_refunded_amount,order_items(line_no,product_name,unit_price,quantity,line_total)`,
    )
    .eq("id", id)
    .order("line_no", { referencedTable: "order_items" })
    .returns<AdminOrderDetail[]>()
    .maybeSingle();
  if (error) throw new Error("주문 상세를 불러오지 못했습니다.");
  if (!data) return null;
  const consultRequest =
    data.requires_shipping === false
      ? await readOrderConsultRequest(db, data.id)
      : null;
  return { ...data, consultRequest };
}
