"use client";

import { useState, useTransition } from "react";
import { BankPassOrderForm } from "@/components/ai-saju/chat/bank-pass-order-form";
import {
  showsGuestChatPassPrompt,
  showsMemberChatPassPurchase,
} from "@/components/ai-saju/me/me-text";
import { Button } from "@/components/ui/button";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import {
  getChatPassPointOption,
  type ChatPassPointOption,
} from "@/lib/ai-saju/chat/point-pass-actions";

const loginHref = "/login?next=/ai-saju/chat";
const guestCopy = "로그인하면 상담권으로 이어서 물어볼 수 있어요";

export function ChatPassPurchaseEntry({
  placement,
  isMember,
  paymentMethod,
  chatEnabled,
  passLabel = null,
  characterKey,
  characterOptions,
}: {
  placement: "banner" | "button";
  isMember: boolean;
  paymentMethod: string;
  chatEnabled: boolean;
  passLabel?: { headline: string; hint: string } | null;
  characterKey: SajuChatCharacterKey;
  characterOptions: { key: SajuChatCharacterKey; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [loading, startTransition] = useTransition();
  const [pointOption, setPointOption] = useState<ChatPassPointOption | null>(
    null,
  );
  const canBuy = showsMemberChatPassPurchase({
    isMember,
    paymentMethod,
    chatEnabled,
  });
  const showGuest =
    placement === "banner" &&
    showsGuestChatPassPrompt({ isMember, paymentMethod, chatEnabled });
  const order = canBuy ? (
    <BankPassOrderForm
      characterKey={characterKey}
      characterOptions={characterOptions}
      pointOption={pointOption}
      open={open}
      onClose={() => setOpen(false)}
    />
  ) : null;
  const buyButton = (
    <Button
      type="button"
      className="self-start"
      disabled={loading}
      onClick={() =>
        startTransition(async () => {
          setPointOption(await getChatPassPointOption().catch(() => null));
          setOpen(true);
        })
      }
    >
      상담권 구매
    </Button>
  );

  if (placement === "button") {
    if (!canBuy) return null;
    return (
      <>
        {buyButton}
        {order}
      </>
    );
  }
  if (!canBuy && !showGuest) return null;
  return (
    <section
      data-chat-pass-entry=""
      data-ai-chat-slot="login"
      className="flex min-w-0 flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3.5"
    >
      {canBuy ? (
        <>
          {passLabel ? (
            <>
              <p className="text-caption font-bold text-brand-deep">
                {passLabel.headline}
              </p>
              <p className="text-caption text-muted">{passLabel.hint}</p>
            </>
          ) : null}
          {buyButton}
          {order}
        </>
      ) : (
        <>
          <p className="text-label">{guestCopy}</p>
          <Button
            href={loginHref}
            className="self-start desk:h-11 desk:w-full desk:self-stretch"
          >
            로그인
          </Button>
        </>
      )}
    </section>
  );
}
