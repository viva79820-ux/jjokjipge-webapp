import type { ReactNode } from "react";
import { reportPaymentNote } from "@/components/ai-saju/report/report-status-text";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import type { AiSajuCharacterKey } from "@/components/ai-saju/shell/characters";
import { Button } from "@/components/ui/button";
import type { SajuPaymentMethod } from "@/lib/ai-saju/report-view";

const actionClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 px-4 pb-3 pc:max-w-pc @3xl/app:px-6";

export function PaymentWaiting({
  paymentMethod,
  productName,
  orderNo,
  character,
  reportHref,
  children,
}: {
  paymentMethod: SajuPaymentMethod;
  productName?: string;
  orderNo?: string;
  character?: { key: AiSajuCharacterKey; name: string };
  reportHref?: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <header className="flex h-14 items-center justify-center border-b border-border bg-surface">
        <h1 className="text-subtitle">결과지</h1>
      </header>
      <div className="px-4 pt-6 pb-36 @3xl/app:px-6">
        <div className="flex flex-col items-center gap-3 rounded-card bg-brand-soft px-5 py-7 text-center">
          {character ? (
            <span className="rounded-full border-[3px] border-surface">
              <CharacterAvatar
                characterKey={character.key}
                characterName={character.name}
                size={96}
              />
            </span>
          ) : null}
          <div aria-label="만드는 중" className="flex gap-2">
            <span className="size-2.5 rounded-full bg-brand" />
            <span className="size-2.5 rounded-full bg-brand/50" />
            <span className="size-2.5 rounded-full bg-border" />
          </div>
          <span className="inline-flex h-6 items-center rounded-full bg-surface px-2 text-fine font-semibold text-brand-deep">
            준비 중
          </span>
          <h2 className="text-display font-extrabold">
            결과지를
            <br />
            만들고 있어요
          </h2>
          <p className="text-body">
            이 화면을 닫아도
            <br />내 정보에서 확인할 수 있어요.
          </p>
        </div>
        <section className="mt-6 flex flex-col gap-1.5 rounded-card border border-border bg-surface p-4">
          {productName ? (
            <p className="text-body font-extrabold">{productName}</p>
          ) : null}
          <p className="text-label text-muted">
            {reportPaymentNote(paymentMethod)}
          </p>
          {orderNo ? (
            <p className="text-label text-muted">주문번호 {orderNo}</p>
          ) : null}
        </section>
        {reportHref ? (
          <Button href={reportHref} className="mt-4 h-12 w-full">
            결과지 보기
          </Button>
        ) : null}
        {children}
      </div>
      <div className={actionClass}>
        <Button href="/ai-saju/me" variant="secondary" className="h-12 w-full">
          나중에 내 정보에서 보기
        </Button>
      </div>
    </div>
  );
}
