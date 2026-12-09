import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ClassEditorPage } from "@/components/classes/editor-page";
import type { ClassQuery } from "@/lib/classes/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<ClassQuery>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="클래스 편집" heading="display" rows={5} />
      }
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <ClassEditorPage {...props} />;
}
