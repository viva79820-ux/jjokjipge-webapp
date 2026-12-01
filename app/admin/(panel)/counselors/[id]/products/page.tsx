import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ProductListPage } from "@/components/admin/counselor-products/pages";
import type { ProductQuery } from "@/lib/counselor-products/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<ProductQuery>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="상담 상품" heading="xl" filter />}
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ProductListPage {...props} />;
}
