import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import { readSajuChatBankPassOrder } from "@/lib/ai-saju/chat/bank-pass-order";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `상담권 주문 안내 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  dateStyle: "long",
  timeStyle: "short",
});

async function BankPassOrder({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  await connection();
  const { orderId } = await params;
  const order = await readSajuChatBankPassOrder(orderId);
  if (!order) notFound();

  if (order.payment_status === "cancelled") {
    return (
      <section className="space-y-2 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle font-bold">주문 취소</h2>
        <p className="text-body">이 상담권 주문은 취소됐어요.</p>
      </section>
    );
  }

  if (order.payment_status === "paid") {
    return (
      <section className="space-y-3 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle font-bold">상담권 발급 완료</h2>
        <p className="text-body">
          입금이 확인됐어요. 대화방에서 상담권을 쓸 수 있어요.
        </p>
        <Link
          href={`/ai-saju/chat/${order.character_key}`}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-brand px-4 text-label font-bold text-on-brand"
        >
          대화방으로 가기
        </Link>
      </section>
    );
  }

  if (order.depositExpired) {
    return (
      <section className="space-y-2 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle font-bold">입금 대기</h2>
        <p className="text-body">
          입금 기한이 지났어요. 이미 입금하셨다면 확인 후 발급해 드려요
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-subtitle font-bold">입금 대기</h2>
      <div className="rounded-input bg-brand-soft p-3 text-body">
        <h3 className="text-label font-bold">입금 계좌</h3>
        <BankTransferAccount account={readBankTransferAccount()} />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
        <dt className="text-muted">입금 금액</dt>
        <dd className="text-price text-pink">
          {order.amount.toLocaleString("ko-KR")}원
        </dd>
        <dt className="text-muted">입금자명</dt>
        <dd className="wrap-anywhere">{order.depositor_name}</dd>
        <dt className="text-muted">입금 기한</dt>
        <dd>
          <time dateTime={order.deposit_due_at}>
            {seoulTime.format(new Date(order.deposit_due_at))}
          </time>
          <span className="text-caption text-muted"> (한국 시간)</span>
        </dd>
      </dl>
      <p className="text-caption text-muted">입금 확인 후 상담권이 발급돼요.</p>
    </section>
  );
}

export default function Page({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  return (
    <div className="flex flex-col gap-4 px-4 py-5 @3xl/app:px-6">
      <h1 className="text-title font-bold">상담권 주문 안내</h1>
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            주문 정보를 확인하고 있어요.
          </p>
        }
      >
        <BankPassOrder params={params} />
      </Suspense>
    </div>
  );
}
