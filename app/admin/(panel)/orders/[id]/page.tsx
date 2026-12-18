import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { OrderConsultInfo } from "@/components/admin/order-consult-info";
import { OrderControls } from "@/components/admin/order-controls";
import { OrderStatusBadge } from "@/components/order-lookup/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  isKcpOrder,
  isRefundableOrderStatus,
  orderPaymentLabels,
  safeOrderReturn,
  type OrderSearch,
} from "@/lib/admin/order-rules";
import { getOrderDetail } from "@/lib/admin/orders";
import { formatTime } from "@/lib/admin/reservation-rules";
import { noShippingOrderLabel } from "@/lib/orders/rules";
import { formatWon } from "@/lib/products/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<OrderSearch>;
};

export default function Page(props: Props) {
  return (
    <Suspense fallback={<AdminPageSkeleton title="주문 상세" rows={5} />}>
      <Detail {...props} />
    </Suspense>
  );
}

async function Detail({ params, searchParams }: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { id } = await params;
  const row = await getOrderDetail(id);
  if (!row) notFound();
  const back = safeOrderReturn((await searchParams).returnTo);
  const requiresShipping = row.requires_shipping !== false;
  const isCard = isKcpOrder(row.payment_method);
  const refundAmount =
    isCard &&
    isRefundableOrderStatus(row.status) &&
    row.kcp_tno &&
    row.kcp_refunded_amount < row.total
      ? row.total - row.kcp_refunded_amount
      : null;
  const groups = [
    {
      title: "고객 정보",
      fields: [
        ["주문자명", row.customer_name],
        ["전화번호", row.customer_phone],
        ["이메일", row.customer_email],
      ],
    },
    {
      title: "배송 정보",
      fields: requiresShipping
        ? [
            ["우편번호", row.postal_code ?? "입력 없음"],
            ["기본 주소", row.address_line1 ?? "입력 없음"],
            ["상세 주소", row.address_line2 ?? "입력 없음"],
            ["송장번호", row.tracking_number ?? "입력 전"],
          ]
        : [["배송 여부", noShippingOrderLabel]],
    },
    {
      title: "금액 정보",
      fields: [
        ["결제수단", orderPaymentLabels[row.payment_method]],
        ["상품 금액", formatWon(row.subtotal)],
        ...(requiresShipping ? [["배송비", formatWon(row.shipping_fee)]] : []),
        [isCard ? "총 결제 금액" : "총 입금액", formatWon(row.total)],
        ...(isCard
          ? [
              ["KCP 거래번호", row.kcp_tno ?? "결제 전"],
              ["환불된 금액", formatWon(row.kcp_refunded_amount)],
            ]
          : []),
      ],
    },
    {
      title: "처리 기록",
      fields: [
        ["주문 접수", formatTime(row.created_at)],
        [
          isCard ? "결제 완료" : "입금 확인",
          formatTime(row.payment_confirmed_at),
        ],
        ...(requiresShipping
          ? [["배송 시작", formatTime(row.shipped_at)]]
          : []),
        ["완료", formatTime(row.completed_at)],
        ["취소", formatTime(row.cancelled_at)],
      ],
    },
  ];
  return (
    <div className="space-y-4 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!">
      <div
        data-admin-desk-main
        className="space-y-4 desk:col-span-8 desk:col-start-1 desk:row-start-1 desk:flex desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0!"
      >
        <Button href={back} variant="secondary" className="desk:self-start">
          주문 목록으로
        </Button>
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          주문 상세
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <p className="break-all text-subtitle font-bold">{row.order_no}</p>
          {isCard && row.status === "pending_payment" ? (
            <Badge tone="wait">카드 결제 대기</Badge>
          ) : isCard && row.status === "payment_confirmed" ? (
            <Badge tone="confirmed">카드 결제 완료</Badge>
          ) : (
            <OrderStatusBadge status={row.status} />
          )}
        </div>
        <p className="text-sm text-muted">
          모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다.
        </p>
        <section
          aria-label="주문 상품"
          className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <h2 className="mb-3 text-subtitle font-bold">주문 상품</h2>
          <ul className="space-y-3">
            {row.order_items.map((item) => (
              <li
                key={item.line_no}
                className="min-w-0 border-b border-border pb-3 last:border-0 last:pb-0"
              >
                <p className="font-semibold whitespace-pre-wrap wrap-anywhere">
                  {item.product_name}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {formatWon(item.unit_price)} × {item.quantity}개
                </p>
                <p className="mt-1 font-bold">{formatWon(item.line_total)}</p>
              </li>
            ))}
          </ul>
        </section>
        {row.consultRequest ? (
          <OrderConsultInfo result={row.consultRequest} />
        ) : null}
        <div className="grid gap-3 @3xl/app:grid-cols-2">
          {groups.map((group) => (
            <section
              key={group.title}
              aria-label={group.title}
              className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
            >
              <h2 className="mb-3 text-subtitle font-bold">{group.title}</h2>
              <dl className="space-y-3">
                {group.fields.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="mt-1 break-all whitespace-pre-wrap">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
      <div
        data-admin-desk-aside
        className="desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9 desk:row-start-1 desk:min-w-0 desk:self-start"
      >
        <OrderControls
          id={row.id}
          version={row.updated_at}
          status={row.status}
          paymentMethod={row.payment_method}
          refundAmount={refundAmount}
          requiresShipping={requiresShipping}
          orderNo={row.order_no}
          total={row.total}
          customerName={row.customer_name}
        />
      </div>
    </div>
  );
}
