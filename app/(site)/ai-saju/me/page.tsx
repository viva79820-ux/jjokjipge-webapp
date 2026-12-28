import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LookupForm } from "@/components/ai-saju/me/lookup-form";
import {
  chatRoomPaymentMethod,
  defaultChatPassCharacter,
  usablePassLabel,
} from "@/components/ai-saju/me/me-text";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import {
  CHAT_CHARACTER_KEYS,
  isSajuChatCharacterKey,
  type SajuChatCharacterKey,
} from "@/lib/ai-saju/chat/character-key";
import { loadChatPassHistory } from "@/lib/ai-saju/chat/pass-history";
import { loadChatHistory } from "@/lib/ai-saju/chat/service";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { loadLatestMemberBirth } from "@/lib/ai-saju/latest-member-birth";
import {
  isMemberSajuProfileEnabled,
  loadMemberSajuProfile,
} from "@/lib/ai-saju/member-saju-profile";
import { getSajuMemberOrders } from "@/lib/ai-saju/lookup-actions";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `AI 사주 내 정보 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function AiSajuMePage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <div
      data-ai-saju-panel="me"
      data-pc-wide
      className="flex flex-col px-4 py-5 @3xl/app:px-6 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-10 desk:pb-16"
    >
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            주문을 불러오는 중이에요.
          </p>
        }
      >
        <OrderLookup />
      </Suspense>
    </div>
  );
}

async function recentMemberCharacter() {
  const history = await loadChatHistory(1);
  if (!history.ok || history.reader !== "member") return null;
  return history.items[0]?.characterKey ?? null;
}

function pickedCharacter(recent: string | null): SajuChatCharacterKey {
  const picked = defaultChatPassCharacter(recent, CHAT_CHARACTER_KEYS);
  if (isSajuChatCharacterKey(picked)) return picked;
  return CHAT_CHARACTER_KEYS[0];
}

async function OrderLookup() {
  await connection();
  const initialState = await getSajuMemberOrders();
  const member = initialState !== null;
  const chatEnabled = isAiSajuChatEnabled();
  const profileEnabled = member && isMemberSajuProfileEnabled();
  const [savedBirth, savedProfile, passLabel] = member
    ? await Promise.all([
        profileEnabled ? Promise.resolve(null) : loadLatestMemberBirth(),
        profileEnabled ? loadMemberSajuProfile() : Promise.resolve(null),
        loadChatPassHistory().then((history) =>
          history.kind === "list" ? usablePassLabel(history.items) : null,
        ),
      ])
    : [null, null, null];
  const purchase =
    member && chatEnabled
      ? await Promise.all([getSajuCharacterNames(), recentMemberCharacter()])
      : null;
  return (
    <LookupForm
      phone={siteConfig.phone}
      initialState={initialState}
      savedBirth={savedBirth}
      savedProfile={savedProfile}
      profileEnabled={profileEnabled}
      passLabel={passLabel}
      chatEnabled={chatEnabled}
      passPurchase={
        purchase
          ? {
              isMember: true,
              paymentMethod: chatRoomPaymentMethod,
              chatEnabled: true,
              characterKey: pickedCharacter(purchase[1]),
              characterOptions: CHAT_CHARACTER_KEYS.map((key) => ({
                key,
                name: purchase[0][key],
              })),
            }
          : null
      }
    />
  );
}
