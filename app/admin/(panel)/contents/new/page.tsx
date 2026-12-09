import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { AdminContentEditorPage } from "@/components/contents/editor-page";
import type { Query } from "@/lib/contents/rules";

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<AdminPageSkeleton title="콘텐츠 등록" rows={5} />}>
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <AdminContentEditorPage searchParams={searchParams} creating />;
}
