import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { StoreAdminListPage } from "@/components/admin/stores/pages";
import type { Query } from "@/lib/stores/rules";

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="매장 관리" heading="xl" filter />}
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <StoreAdminListPage searchParams={searchParams} />;
}
