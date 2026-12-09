"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import { createSajuChatBankPassOrder } from "@/lib/ai-saju/chat/pass-order-actions";

const fallbackError = "주문을 접수하지 못했어요. 다시 시도해 주세요.";
const orderErrors = {
  disabled: "지금은 상담권을 주문할 수 없어요.",
  invalid_request: fallbackError,
  invalid_depositor: "입금자명을 보이는 글자로 1~20자 적어 주세요.",
  login_required: "로그인 상태를 확인한 뒤 다시 시도해 주세요.",
  account_unavailable:
    "입금 계좌를 준비하고 있어요. 잠시 후 다시 시도해 주세요.",
  order_failed: fallbackError,
};

export function BankPassOrderForm({
  characterKey,
  open,
  onClose,
}: {
  characterKey: SajuChatCharacterKey;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const formId = useId();
  const nameId = useId();
  const requestKey = useRef<string>(null);
  const submitting = useRef(false);
  const [depositorName, setDepositorName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);

    try {
      const key = (requestKey.current ??= crypto.randomUUID());
      const result = await createSajuChatBankPassOrder(
        key,
        depositorName,
        characterKey,
      );
      if (result.ok) {
        router.push(`/ai-saju/chat/orders/${result.orderId}`);
        return;
      }
      setError(orderErrors[result.error]);
    } catch {
      setError(fallbackError);
    }
    submitting.current = false;
    setPending(false);
  }

  if (!open) return null;

  return (
    <Modal
      title="상담권 무통장입금 주문"
      busy={pending}
      onClose={onClose}
      initialFocusId={nameId}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="min-h-11 cursor-pointer rounded-full border border-brand bg-surface px-4 text-label font-bold text-brand disabled:cursor-not-allowed"
          >
            닫기
          </button>
          <button
            type="submit"
            form={formId}
            disabled={pending}
            className="min-h-11 cursor-pointer rounded-full bg-brand px-4 text-label font-bold text-on-brand disabled:cursor-not-allowed disabled:bg-border disabled:text-muted"
          >
            {pending ? "접수 중…" : "무통장입금 주문하기"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body">
          <dt className="text-muted">입금 금액</dt>
          <dd className="font-bold text-pink">9,900원</dd>
          <dt className="text-muted">입금 기한</dt>
          <dd>주문 후 24시간</dd>
        </dl>
        <label
          htmlFor={nameId}
          className="flex flex-col gap-1 text-label font-bold"
        >
          입금자명
          <input
            id={nameId}
            name="depositorName"
            autoComplete="off"
            required
            disabled={pending}
            value={depositorName}
            aria-invalid={error === orderErrors.invalid_depositor || undefined}
            onChange={(event) => {
              setDepositorName(event.target.value);
              setError(null);
            }}
            className="min-h-11 min-w-0 rounded-input border border-border bg-surface px-3 text-body font-normal focus-visible:outline-2 focus-visible:outline-brand"
          />
        </label>
        <p className="text-caption text-muted">
          입금 확인 후 발급되며, 발급일부터 14일 동안 질문 10개를 쓸 수 있어요.
        </p>
        <p className="text-caption text-muted">
          14일 안에 사용한 질문이 없으면 전액, 일부 사용했다면 청약철회 기간
          안에 답변을 받지 않은 질문 수에 비례해 환불해 드려요.
        </p>
        {error ? (
          <p role="alert" className="text-label text-error">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
