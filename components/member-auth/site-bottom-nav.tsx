import "server-only";

import { connection } from "next/server";
import { BottomTabsGate, SiteHeaderGate } from "@/components/site-chrome";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { getConfirmedUser } from "@/lib/member-auth/session";

export async function SiteHeaderSlot() {
  await connection();
  const confirmed = await getConfirmedUser();
  return <SiteHeaderGate signedIn={confirmed.status === "ok"} />;
}

export async function SiteBottomNav() {
  await connection();
  const confirmed = await getConfirmedUser();
  return (
    <BottomTabsGate
      signedIn={confirmed.status === "ok"}
      aiSajuEnabled={isAiSajuEnabled()}
    />
  );
}
