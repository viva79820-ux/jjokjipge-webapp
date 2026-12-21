import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ShopKcpPayReturn } from "@/components/orders/order-complete";
import { readShopKcpPayReturn } from "@/lib/orders/kcp-checkout";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `결제 확인 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

function one(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

type Search = {
  order?: string | string[];
  result?: string | string[];
  code?: string | string[];
};

async function PayReturn({ searchParams }: { searchParams: Promise<Search> }) {
  await connection();
  const query = await searchParams;
  const view = await readShopKcpPayReturn({
    order: one(query.order),
    result: one(query.result),
    code: one(query.code),
  });
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-6 desk:pb-16">
        <ShopKcpPayReturn view={view} />
      </div>
    </div>
  );
}

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-body text-muted">
          결제 결과를 확인하고 있어요.
        </p>
      }
    >
      <PayReturn searchParams={searchParams} />
    </Suspense>
  );
}
