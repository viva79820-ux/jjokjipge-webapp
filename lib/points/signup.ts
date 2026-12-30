import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isPointsEnabled } from "./feature";

export async function grantSignupPoints(userId: string): Promise<void> {
  if (!isPointsEnabled()) return;

  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("grant_signup_points", {
      p_user_id: userId,
    });
    if (!error) return;
  } catch {
    // 가입 인증은 끝났으므로 못 받은 포인트는 크론에서 다시 처리한다.
  }
  console.error("signup_points_grant_failed");
}
