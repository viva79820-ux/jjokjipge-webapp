import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { SupportDetail } from "@/components/admin/support-detail";
import type { Search } from "@/lib/admin/support-rules";

export default function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="FAQ 등록" heading="xl" rows={5} />}
    >
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <SupportDetail kind="faqs" searchParams={searchParams} />;
}
