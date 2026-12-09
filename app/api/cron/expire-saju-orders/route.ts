import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;
type ExpiryFunction =
  "expire_saju_order_deposits" | "expire_saju_chat_unpaid_orders";

const headers = { "Cache-Control": "no-store" };

async function expireOrders(
  admin: AdminClient,
  name: ExpiryFunction,
  now: string,
) {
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
  const [report, chat] = await Promise.all([
    expireOrders(admin, "expire_saju_order_deposits", now),
    expireOrders(admin, "expire_saju_chat_unpaid_orders", now),
  ]);

  return Response.json(
    { report, chat },
    { status: report.code || chat.code ? 500 : 200, headers },
  );
}
