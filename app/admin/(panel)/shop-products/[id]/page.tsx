import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ProductEditorPage } from "@/components/products/editor-page";
import type { ProductQuery } from "@/lib/products/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<ProductQuery>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="상품 편집" heading="display" rows={5} />
      }
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ProductEditorPage {...props} />;
}
