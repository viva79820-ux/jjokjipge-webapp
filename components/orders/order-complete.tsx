"use client";

import { useState } from "react";
import Link from "next/link";
import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import { Button } from "@/components/ui/button";
import type { ShopKcpPayReturnView } from "@/lib/orders/kcp-checkout";
import { formatWon } from "@/lib/products/rules";
import { noShippingOrderLabel } from "@/lib/orders/rules";
import type { OrderSuccess } from "@/lib/orders/types";

const statusLabels = {
  pending_payment: "입금 대기",
  payment_confirmed: "입금 확인",
  shipping: "배송 중",
  completed: "완료",
  cancelled: "취소",
} as const;

export function OrderComplete({ order }: { order: OrderSuccess }) {
  const [copyMessage, setCopyMessage] = useState("");

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(order.orderNo);
      setCopyMessage("주문번호를 복사했어요.");
    } catch {
      setCopyMessage("복사하지 못했어요. 주문번호를 직접 기록해 주세요.");
    }
  }

  return (
    <section aria-label="주문 완료" className="wrap-anywhere">
      <nav
        aria-label="현재 위치"
        className="mb-5 hidden text-label text-muted desk:flex! desk:items-center desk:gap-2"
      >
        <Link
          href="/shop"
          className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          천사샵
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-foreground">주문 완료</span>
      </nav>
      <div className="space-y-7 desk:space-y-5!">
        <header className="space-y-2">
          <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
            주문이 접수되었어요
          </h1>
          <p className="text-body text-muted">
            {order.status === "pending_payment"
              ? "입금 확인 전까지 주문 상태는 입금 대기예요."
              : `현재 주문 상태는 ${statusLabels[order.status]}예요.`}
          </p>
          {!order.requiresShipping && (
            <p className="text-body text-muted">상담 정보가 접수되었어요.</p>
          )}
          {!order.requiresShipping && (
            <p className="text-body text-muted">
              입금이 확인된 날부터 2영업일 안에 주문하신 휴대폰 번호로 결과를
              보내 드려요.
            </p>
          )}
        </header>

        <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:p-6!">
          <p className="text-caption text-muted">주문번호</p>
          <p className="mt-1 break-all text-title font-bold text-brand">
            {order.orderNo}
          </p>
          <Button
            type="button"
            variant="secondary"
            className="mt-3"
            onClick={copyNumber}
          >
            주문번호 복사
          </Button>
          <p role="status" className="mt-1 text-caption text-muted">
            {copyMessage}
          </p>
          <dl className="mt-4 space-y-2 text-body">
            <div>
              <dt className="text-caption text-muted">주문 상태</dt>
              <dd>{statusLabels[order.status]}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted">상품 금액</dt>
              <dd>{formatWon(order.subtotal)}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted">
                {order.requiresShipping ? "배송비" : "배송 정보"}
              </dt>
              <dd>
                {order.requiresShipping
                  ? formatWon(order.shippingFee)
                  : noShippingOrderLabel}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">총 입금액</dt>
              <dd className="text-price font-extrabold text-pink desk:text-[24px] desk:leading-8">
                {formatWon(order.total)}
              </dd>
            </div>
          </dl>
        </div>

        {order.status === "pending_payment" && (
          <div className="rounded-card bg-brand-soft p-3 @3xl/app:p-4 desk:p-6!">
            <h2 className="text-subtitle font-bold desk:text-[24px] desk:leading-8">
              입금 안내
            </h2>
            <BankTransferAccount account={order.bank} />
            <p className="mt-3 text-caption text-muted">총 입금액</p>
            <p className="text-price font-extrabold text-pink desk:text-[24px] desk:leading-8">
              {formatWon(order.total)}
            </p>
            <p className="mt-2 text-body">
              주문 후 24시간 안에 주문자 이름으로 입금해 주세요.
              {order.requiresShipping && " 입금 확인 후 배송을 준비해요."}
            </p>
          </div>
        )}

        <p className="text-caption text-muted">
          주문번호와 주문할 때 입력한 이메일로{" "}
          {order.requiresShipping ? "배송 상태" : "주문 상태"}를 확인할 수
          있어요. 로그인한 계정으로 주문했다면 마이페이지의 주문·배송 내역에서도
          볼 수 있어요.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button href="/shop/order/lookup">주문 조회</Button>
          <Button href="/mypage" variant="secondary">
            마이페이지
          </Button>
          <Button href="/shop" variant="secondary">
            상품 목록으로
          </Button>
        </div>
      </div>
    </section>
  );
}

export function ShopKcpPayReturn({ view }: { view: ShopKcpPayReturnView }) {
  const [copyMessage, setCopyMessage] = useState("");
  const receipt = view.receipt;

  async function copyNumber() {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.orderNo);
      setCopyMessage("주문번호를 복사했어요.");
    } catch {
      setCopyMessage("복사하지 못했어요. 주문번호를 직접 기록해 주세요.");
    }
  }

  return (
    <section aria-label="결제 확인" className="wrap-anywhere">
      <nav
        aria-label="현재 위치"
        className="mb-5 hidden text-label text-muted desk:flex! desk:items-center desk:gap-2"
      >
        <Link
          href="/shop"
          className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          천사샵
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-foreground">결제 확인</span>
      </nav>
      <div className="space-y-7 desk:space-y-5!">
        <header className="space-y-2">
          <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
            {view.title}
          </h1>
          <p
            role={view.result === "failed" ? "alert" : "status"}
            className="text-body"
          >
            {view.message}
          </p>
          {receipt?.testPayment ? (
            <p className="text-body text-muted">테스트 결제 · 실제 청구 없음</p>
          ) : null}
        </header>
        {receipt ? (
          <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:p-6!">
            <p className="text-caption text-muted">주문번호</p>
            <p className="mt-1 break-all text-title font-bold text-brand">
              {receipt.orderNo}
            </p>
            <Button
              type="button"
              variant="secondary"
              className="mt-3"
              onClick={copyNumber}
            >
              주문번호 복사
            </Button>
            <p role="status" className="mt-1 text-caption text-muted">
              {copyMessage}
            </p>
            <dl className="mt-4 space-y-2 text-body">
              <div>
                <dt className="text-caption text-muted">상품 금액</dt>
                <dd>{formatWon(receipt.subtotal)}</dd>
              </div>
              <div>
                <dt className="text-caption text-muted">
                  {receipt.requiresShipping ? "배송비" : "배송 정보"}
                </dt>
                <dd>
                  {receipt.requiresShipping
                    ? formatWon(receipt.shippingFee)
                    : noShippingOrderLabel}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-muted">
                  {view.result === "paid" ? "결제 금액" : "주문 금액"}
                </dt>
                <dd className="text-price font-extrabold text-pink desk:text-[24px] desk:leading-8">
                  {formatWon(receipt.total)}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button href="/shop/order/lookup">주문 조회</Button>
          <Button href="/shop" variant="secondary">
            상품 목록으로
          </Button>
        </div>
      </div>
    </section>
  );
}
