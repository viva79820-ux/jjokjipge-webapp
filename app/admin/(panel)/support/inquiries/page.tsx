import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { SupportList } from "@/components/admin/support-list";
import type { Search } from "@/lib/admin/support-rules";

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="문의 관리" heading="xl" filter />}
    >
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <SupportList kind="inquiries" searchParams={searchParams} />;
}
