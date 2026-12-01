import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { NoticeListPage } from "@/components/notices/pages";
import type { Query } from "@/lib/notices/rules";

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="공지사항" heading="xl" filter />}
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <NoticeListPage searchParams={searchParams} admin />;
}
