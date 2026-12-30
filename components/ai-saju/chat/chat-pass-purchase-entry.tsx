"use client";

import { useRef, useState } from "react";
import { BankPassOrderForm } from "@/components/ai-saju/chat/bank-pass-order-form";
import {
  chatPassTestPaymentNote,
  readChatPassKcpMethod,
  startChatPassKcpCheckout,
  type ChatPassKcpMethod,
} from "@/components/ai-saju/chat/kcp-pass-checkout";
import {
  showsGuestChatPassPrompt,
  showsMemberChatPassPurchase,
} from "@/components/ai-saju/me/me-text";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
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
  const [directOrder, setDirectOrder] = useState<"bank" | "points" | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [pointOption, setPointOption] = useState<ChatPassPointOption | null>(
    null,
  );
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [kcpMethod, setKcpMethod] = useState<ChatPassKcpMethod | null>(null);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const openFlight = useRef(false);
  const checkoutInFlight = useRef(false);
  const checkoutRequestKey = useRef<string | null>(null);
  const canBuy = showsMemberChatPassPurchase({
    isMember,
    paymentMethod,
    chatEnabled,
  });
  const showGuest =
    placement === "banner" &&
    showsGuestChatPassPrompt({ isMember, paymentMethod, chatEnabled });

  async function openPurchase() {
    if (openFlight.current || checkoutInFlight.current) return;
    openFlight.current = true;
    setLoading(true);
    setCheckoutMessage(null);
    try {
      const [card, points] = await Promise.all([
        readChatPassKcpMethod(),
        getChatPassPointOption().catch(() => null),
      ]);
      setKcpMethod(card);
      setPointOption(points);
      if (card) {
        setDirectOrder(null);
        setChoiceOpen(true);
        return;
      }
      openDirectPurchase("bank");
    } finally {
      openFlight.current = false;
      setLoading(false);
    }
  }

  function openDirectPurchase(method: "bank" | "points") {
    setChoiceOpen(false);
    setDirectOrder(method);
  }

  async function purchaseWithKcp() {
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setChoiceOpen(false);
    setDirectOrder(null);
    setCheckoutPending(true);
    setCheckoutMessage(null);
    try {
      const requestKey = (checkoutRequestKey.current ??= crypto.randomUUID());
      const result = await startChatPassKcpCheckout(requestKey);
      if (!result.ok) setCheckoutMessage(result.message);
    } finally {
      checkoutInFlight.current = false;
      setCheckoutPending(false);
    }
  }

  const order = canBuy ? (
    <>
      <BankPassOrderForm
        characterKey={characterKey}
        characterOptions={characterOptions}
        pointOption={pointOption}
        initialMethod={directOrder ?? "bank"}
        open={directOrder !== null}
        onClose={() => setDirectOrder(null)}
      />
      {choiceOpen ? (
        <Modal
          title="상담권 결제"
          busy={checkoutPending}
          onClose={() => setChoiceOpen(false)}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => openDirectPurchase("bank")}
              >
                무통장입금
              </Button>
              {pointOption ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => openDirectPurchase("points")}
                >
                  포인트
                </Button>
              ) : null}
              <Button type="button" onClick={() => void purchaseWithKcp()}>
                카드 결제
              </Button>
            </>
          }
        >
          <p className="text-body">결제 방법을 골라 주세요.</p>
          {kcpMethod === "kcp_test" ? (
            <p className="text-caption text-muted">{chatPassTestPaymentNote}</p>
          ) : null}
        </Modal>
      ) : null}
      {checkoutMessage ? (
        <p role="status" className="text-caption text-error">
          {checkoutMessage}
        </p>
      ) : null}
    </>
  ) : null;
  const buyButton = (
    <Button
      type="button"
      className="self-start"
      disabled={loading || checkoutPending}
      onClick={() => void openPurchase()}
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
