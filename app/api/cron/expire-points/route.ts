import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

const headers = { "Cache-Control": "no-store" };
const expireLimit = 500;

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

  try {
    const { data, error } = await admin.rpc("expire_points", {
      p_limit: expireLimit,
    });
    if (error) {
      return Response.json({ code: "rpc_failed" }, { status: 500, headers });
    }
    if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
      return Response.json({ code: "invalid_count" }, { status: 500, headers });
    }
    return Response.json({ count: data }, { headers });
  } catch {
    return Response.json({ code: "rpc_failed" }, { status: 500, headers });
  }
}
