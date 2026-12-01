import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ProductListPage } from "@/components/products/pages";
import type { ProductQuery } from "@/lib/products/rules";

export default function Page(props: { searchParams: Promise<ProductQuery> }) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="천사샵"
          heading="display"
          description="타로카드 상품의 공개와 품절을 관리합니다. 상담 상품과는 따로 저장됩니다."
          filter
        />
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<ProductQuery> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ProductListPage searchParams={searchParams} admin />;
}
