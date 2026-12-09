import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PassIssueRetryForm } from "@/components/ai-saju/chat/pass-issue-retry-form";
import { Button } from "@/components/ui/button";
import { loadChatPassHistory } from "@/lib/ai-saju/chat/pass-history";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { formatSajuWon } from "@/lib/ai-saju/products";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `내 상담권 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  dateStyle: "long",
  timeStyle: "short",
});

function PassTime({ value }: { value: string | null }) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return <time dateTime={value}>{seoulTime.format(new Date(value))}</time>;
}

export default function ChatPassHistoryPage() {
  return (
    <div className="flex flex-col gap-3 px-4 py-5 @3xl/app:px-6">
      <h1 className="text-display font-extrabold">내 상담권</h1>
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            상담권을 불러오고 있어요.
          </p>
        }
      >
        <PassHistory />
      </Suspense>
      <div>
        <Button href="/ai-saju/chat/history" variant="secondary">
          대화 목록
        </Button>
      </div>
    </div>
  );
}

async function PassHistory() {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  const result = await loadChatPassHistory();

  if (result.kind === "login") {
    return (
      <div className="space-y-3 rounded-card border border-border bg-surface p-3">
        <p className="text-body">로그인하면 내 상담권을 확인할 수 있어요.</p>
        <Button href="/login">로그인</Button>
      </div>
    );
  }
  if (result.kind === "error") {
    return (
      <p role="alert" className="text-body text-error">
        상담권을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.
      </p>
    );
  }
  if (
    result.items.length === 0 &&
    result.unissuedOrderIds.length === 0 &&
    result.bankOrders.length === 0
  ) {
    return <p className="text-body text-muted">보유한 상담권이 없어요.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {result.unissuedOrderIds.map((orderId) => (
        <li
          key={orderId}
          className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <p className="text-body font-bold text-brand-deep">
            결제 완료 · 상담권 미발급
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-body">
            <dt className="text-muted">문의용 주문 번호</dt>
            <dd className="wrap-anywhere">{orderId}</dd>
          </dl>
          <PassIssueRetryForm orderId={orderId} />
        </li>
      ))}
      {result.bankOrders.map((order) => (
        <li
          key={order.id}
          className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-body">
            <dt className="text-muted">상태</dt>
            <dd className="font-bold text-brand-deep">{order.status}</dd>
            <dt className="text-muted">주문 금액</dt>
            <dd>{formatSajuWon(order.amount)}</dd>
            <dt className="text-muted">주문 시각</dt>
            <dd>
              <PassTime value={order.createdAt} />
            </dd>
            <dt className="text-muted">입금자명</dt>
            <dd className="wrap-anywhere">{order.depositorName}</dd>
            <dt className="text-muted">입금 기한</dt>
            <dd>
              <PassTime value={order.depositDueAt} />
            </dd>
          </dl>
          {order.isOverdue && (
            <p className="text-body text-muted">
              이미 입금하셨다면 확인 후 발급해 드려요.
            </p>
          )}
          {order.canViewDepositGuide && (
            <Button
              href={`/ai-saju/chat/orders/${order.id}`}
              variant="secondary"
            >
              주문 상태 보기
            </Button>
          )}
        </li>
      ))}
      {result.items.map((item) => (
        <li
          key={item.id}
          className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-body">
            <dt className="text-muted">상태</dt>
            <dd className="font-bold text-brand-deep">{item.status}</dd>
            <dt className="text-muted">결제일</dt>
            <dd>
              <PassTime value={item.paidAt} />
            </dd>
            <dt className="text-muted">만료일</dt>
            <dd>
              <PassTime value={item.expiresAt} />
            </dd>
            <dt className="text-muted">남은 질문</dt>
            <dd>{item.remaining}개</dd>
            <dt className="text-muted">문의용 주문 번호</dt>
            <dd className="wrap-anywhere">
              {item.orderId ?? "연결된 주문 없음"}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}
