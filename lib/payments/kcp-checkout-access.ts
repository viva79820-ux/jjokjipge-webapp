import "server-only";

import { cookies } from "next/headers";
import { signTimedToken, verifyTimedToken } from "@/lib/notify-link/token";
import { createClient } from "@/lib/supabase/server";

type CheckoutKind = "shop" | "booking";

const checkoutCookies = {
  shop: { name: "shop_kcp_checkout", path: "/shop", maxAge: 15 * 60 },
  booking: { name: "booking_kcp_checkout", path: "/", maxAge: 20 * 60 },
};

function signingKey() {
  const key = process.env.SAJU_ACCESS_SECRET;
  return key && key.length >= 32 ? key : null;
}

export async function setKcpCheckoutCookie(kind: CheckoutKind, id: string) {
  const { name, path, maxAge } = checkoutCookies[kind];
  const key = signingKey();
  const token = key && signTimedToken({ kind, id, ttlMs: maxAge * 1000 }, key);
  if (!token) throw new Error("Cannot sign KCP checkout cookie");

  (await cookies()).set(name, token, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      process.env.NODE_ENV === "production" &&
      (kind === "booking" || Boolean(process.env.VERCEL)),
    path,
    maxAge,
  });
}

export async function hasKcpCheckoutCookie(kind: CheckoutKind, id: string) {
  const key = signingKey();
  const token = (await cookies()).get(checkoutCookies[kind].name)?.value;
  return Boolean(
    key && token && verifyTimedToken(token, kind, key, Date.now())?.id === id,
  );
}

export async function kcpCheckoutSessionUserId() {
  try {
    const auth = await createClient();
    const { data, error } = await auth.auth.getClaims();
    const subject = data?.claims?.sub;
    return !error && typeof subject === "string" && subject
      ? subject.toLowerCase()
      : null;
  } catch {
    return null;
  }
}
