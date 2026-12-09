import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ProductEditorPage } from "@/components/products/editor-page";
import type { ProductQuery } from "@/lib/products/rules";

export default function Page(props: { searchParams: Promise<ProductQuery> }) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="상품 등록" heading="display" rows={5} />
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<ProductQuery> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ProductEditorPage searchParams={searchParams} />;
}
