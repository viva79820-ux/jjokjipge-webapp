import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ClassListPage } from "@/components/classes/pages";
import type { ClassQuery } from "@/lib/classes/rules";

export default function Page(props: { searchParams: Promise<ClassQuery> }) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="클래스"
          heading="display"
          description="강의를 등록하고 공개 여부를 관리합니다."
          filter
        />
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<ClassQuery> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ClassListPage searchParams={searchParams} admin />;
}
