import { Suspense } from "react";
import { connection } from "next/server";
import { BookingKcpReturn } from "@/components/booking/booking-complete";
import { readBookingKcpReturn } from "@/lib/reservations/kcp-checkout";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `예약 결제 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Query = {
  order?: string | string[];
  result?: string | string[];
  code?: string | string[];
};

function only(value: string | string[] | undefined) {
  return typeof value === "string" ? value : null;
}

async function BookingPayReturnContent({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  await connection();
  const query = await searchParams;
  const view = await readBookingKcpReturn({
    orderId: only(query.order),
    result: only(query.result),
    code: only(query.code),
  });
  return <BookingKcpReturn view={view} />;
}

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  return (
    <div
      data-pc-wide
      className="min-w-0 px-4 pt-6 @3xl/app:px-6 @3xl/app:pt-8 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10! desk:pt-10 desk:pb-16"
    >
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            결제 결과를 확인하고 있어요.
          </p>
        }
      >
        <BookingPayReturnContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
