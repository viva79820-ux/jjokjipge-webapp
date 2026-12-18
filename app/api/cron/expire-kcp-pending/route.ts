import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;
type ExpiryFunction =
  | "expire_saju_kcp_pending_orders"
  | "expire_saju_chat_kcp_pending_orders"
  | "expire_shop_kcp_pending_orders";
type ExpiryResult =
  { count: number } | { code: "rpc_failed" | "invalid_count" };

const headers = { "Cache-Control": "no-store" };

async function expireOrders(
  admin: AdminClient,
  name: ExpiryFunction,
  now: string,
): Promise<ExpiryResult> {
  try {
    const { data, error } = await admin.rpc(name, { p_now: now });
    if (error) return { code: "rpc_failed" };
    if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
      return { code: "invalid_count" };
    }
    return { count: data };
  } catch {
    return { code: "rpc_failed" };
  }
}

export async function GET(request: Request) {
  if (
    !authorizationMatches(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return new Response(null, { status: 401, headers });
  }

  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch {
    return Response.json(
      { code: "admin_client_failed" },
      { status: 500, headers },
    );
  }

  const now = new Date().toISOString();
  const [saju, chat, shop] = await Promise.all([
    expireOrders(admin, "expire_saju_kcp_pending_orders", now),
    expireOrders(admin, "expire_saju_chat_kcp_pending_orders", now),
    expireOrders(admin, "expire_shop_kcp_pending_orders", now),
  ]);

  return Response.json(
    { saju, chat, shop },
    {
      status: [saju, chat, shop].some((result) => "code" in result) ? 500 : 200,
      headers,
    },
  );
}
