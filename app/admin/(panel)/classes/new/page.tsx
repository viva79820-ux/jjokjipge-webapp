import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ClassEditorPage } from "@/components/classes/editor-page";
import type { ClassQuery } from "@/lib/classes/rules";

export default function Page(props: { searchParams: Promise<ClassQuery> }) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="클래스 등록" heading="display" rows={5} />
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<ClassQuery> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ClassEditorPage searchParams={searchParams} />;
}
