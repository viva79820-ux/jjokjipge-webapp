import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { CounselorEditorPage } from "@/components/admin/counselors/pages";
import type { Query } from "@/lib/counselors/rules";

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="상담사 등록" heading="xl" rows={5} />}
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <CounselorEditorPage searchParams={searchParams} />;
}
