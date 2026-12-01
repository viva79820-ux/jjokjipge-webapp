import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ContentFilterPending } from "@/components/contents/admin-filter";
import { AdminContentListPage } from "@/components/contents/pages";
import type { Query } from "@/lib/contents/rules";

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <>
      <ContentFilterPending />
      <Suspense fallback={<AdminPageSkeleton title="콘텐츠" filter />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <AdminContentListPage searchParams={searchParams} />;
}
