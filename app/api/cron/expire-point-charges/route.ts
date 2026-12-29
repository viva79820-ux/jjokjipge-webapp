import { isPointsEnabled } from "@/lib/points/feature";
import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;
type CleanupRpc = "expire_point_charge_orders" | "purge_point_charge_orders";

const headers = { "Cache-Control": "no-store" };

async function runCleanup(admin: AdminClient, name: CleanupRpc, now: string) {
  try {
    const { data, error } = await admin.rpc(name, { p_now: now });
    if (
      error ||
      typeof data !== "number" ||
      !Number.isSafeInteger(data) ||
      data < 0
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function failed(code: string) {
  return Response.json({ code }, { status: 500, headers });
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

  if (!isPointsEnabled()) {
    return Response.json({ cancelled: 0, deleted: 0 }, { headers });
  }

  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch {
    return failed("admin_client_failed");
  }

  const now = new Date().toISOString();
  const cancelled = await runCleanup(admin, "expire_point_charge_orders", now);
  const deleted = await runCleanup(admin, "purge_point_charge_orders", now);
  if (cancelled === null) return failed("expire_failed");
  if (deleted === null) return failed("purge_failed");

  return Response.json({ cancelled, deleted }, { headers });
}
