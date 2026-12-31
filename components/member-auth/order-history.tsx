import Link from "next/link";
import {
  OrderStatusBadge,
  orderTotalLabels,
} from "@/components/order-lookup/status-badge";
import { Button } from "@/components/ui/button";
import type { MemberOrderSummary } from "@/lib/member-auth/orders";
import { formatWon } from "@/lib/products/rules";
import { noShippingOrderLabel } from "@/lib/orders/rules";

export function OrderHistory({ orders }: { orders: MemberOrderSummary[] }) {
  return (
    <section
      id="member-orders"
      aria-labelledby="member-orders-title"
      className="mt-7 scroll-mt-site-header desk:order-2 desk:col-span-2 desk:mt-0 desk:min-w-0 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6"
    >
      <h2 id="member-orders-title" className="text-title font-bold">
        주문·배송 내역
      </h2>
      {orders.length === 0 ? (
        <p className="mt-3 rounded-card border border-border bg-surface p-3 text-body text-muted @3xl/app:p-4 desk:border-0 desk:bg-transparent desk:p-0">
          회원 계정으로 주문한 내역이 없어요.
        </p>
      ) : (
        <>
          <ol className="mt-3 space-y-3 desk:hidden">
            {orders.map((order) => (
              <li
                key={order.id}
                className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
              >
                <article>
                  <OrderStatusBadge
                    status={order.status}
                    paymentMethod={order.paymentMethod}
                  />
                  <dl className="mt-4 space-y-3 text-body">
                    <div className="min-w-0">
                      <dt className="text-caption text-muted">주문번호</dt>
                      <dd className="mt-1 font-semibold break-all">
                        {order.orderNo}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-caption text-muted">주문일</dt>
                      <dd className="mt-1">
                        <time dateTime={order.orderedAt}>
                          {order.orderedAtLabel}
                        </time>
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-caption text-muted">상품</dt>
                      <dd>
                        <ul className="mt-1 space-y-1">
                          {order.items.map((item, index) => (
                            <li
                              key={`${order.id}-${index}`}
                              className="wrap-anywhere"
                            >
                              {item.name} × {item.quantity}개
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <dt className="text-muted">상품 금액</dt>
                      <dd>{formatWon(order.subtotal)}</dd>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <dt className="text-muted">
                        {order.requiresShipping ? "배송비" : "배송 정보"}
                      </dt>
                      <dd>
                        {order.requiresShipping
                          ? formatWon(order.shippingFee)
                          : noShippingOrderLabel}
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <dt className="font-bold">
                        {orderTotalLabels[order.paymentMethod]}
                      </dt>
                      <dd className="text-price font-extrabold text-pink">
                        {formatWon(order.total)}
                      </dd>
                    </div>
                  </dl>
                  <Button
                    href={`/mypage/orders/${order.orderNo}`}
                    variant="secondary"
                    className="mt-4 w-full"
                  >
                    주문 상세
                  </Button>
                </article>
              </li>
            ))}
          </ol>
          <div className="mt-3 hidden overflow-x-auto desk:block">
            <table className="w-full border-collapse text-left text-body">
              <thead>
                <tr className="border-b border-border text-label text-muted">
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    주문번호
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    상태
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    주문일
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    상품
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    주문 금액
                  </th>
                  <th scope="col" className="pb-2 font-medium">
                    <span className="sr-only">주문 상세</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-b border-border">
                    <td className="py-3 pr-3 font-semibold whitespace-nowrap">
                      {order.orderNo}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <OrderStatusBadge
                        status={order.status}
                        paymentMethod={order.paymentMethod}
                      />
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <time dateTime={order.orderedAt}>
                        {order.orderedAtLabel}
                      </time>
                    </td>
                    <td className="py-3 pr-3 break-keep">
                      <ul>
                        {order.items.map((item, index) => (
                          <li key={`${order.id}-desk-${index}`}>
                            {item.name} × {item.quantity}개
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-3 pr-3 font-bold whitespace-nowrap">
                      {formatWon(order.total)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <Link
                        href={`/mypage/orders/${order.orderNo}`}
                        className="inline-flex min-h-11 cursor-pointer items-center text-label font-bold whitespace-nowrap text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      >
                        주문 상세
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
