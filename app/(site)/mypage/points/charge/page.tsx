import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { gateMemberPage } from "@/components/member-auth/mypage-skeleton";
import { PointChargeForm } from "@/components/member-auth/point-charge-form";
import { PointChargeOrders } from "@/components/member-auth/point-charge-orders";
import { Button } from "@/components/ui/button";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import {
  getPointChargeOptions,
  getPointChargeOrders,
  isPointChargeEnabled,
} from "@/lib/points/charge";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `포인트 충전 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isPointChargeEnabled()) notFound();

  return (
    <div className="min-w-0 px-4 py-6 @3xl/app:px-6">
      <section className="mx-auto w-full max-w-md min-w-0">
        <h1 className="text-display font-extrabold">포인트 충전</h1>
        <Suspense
          fallback={
            <p role="status" className="mt-5 text-body text-muted">
              충전 화면을 불러오고 있어요.
            </p>
          }
        >
          <ChargeContent />
        </Suspense>
      </section>
    </div>
  );
}

async function ChargeContent() {
  // 미리 만든 화면 틀을 쓰는 경우에도 주문 정보는 요청 시 스위치를 확인한다.
  await connection();
  if (!isPointChargeEnabled()) notFound();
  const member = await gateMemberPage();
  if (!member) redirect("/login");

  const [options, orders] = await Promise.all([
    getPointChargeOptions(),
    getPointChargeOrders(member.id),
  ]);
  const account = readBankTransferAccount();

  return (
    <div className="mt-5 space-y-7">
      <PointChargeForm
        options={options}
        canDeposit={account.status === "confirmed"}
      />
      <section
        aria-labelledby="point-charge-guide"
        className="space-y-2 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <h2 id="point-charge-guide" className="text-title font-bold">
          포인트 이용 안내
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-body text-muted">
          <li>충전 포인트는 5년, 보너스 포인트는 1년 동안 쓸 수 있어요.</li>
          <li>
            쪽집게천사의 전화상담·AI 사주·AI 대화 상담권에만 쓸 수 있어요.
            천사샵에서는 쓸 수 없어요.
          </li>
          <li>다른 사람에게 줄 수 없어요.</li>
        </ul>
        <p className="text-body">
          환불 문의:{" "}
          <a
            href={`tel:${siteConfig.phone.replace(/\D/g, "")}`}
            className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
          >
            {siteConfig.phone}
          </a>
        </p>
      </section>
      <PointChargeOrders orders={orders} account={account} />
      <Button href="/mypage/points" variant="secondary" className="w-full">
        내 포인트로 돌아가기
      </Button>
    </div>
  );
}
