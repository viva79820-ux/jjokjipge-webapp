import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { AdminContentEditorPage } from "@/components/contents/editor-page";
import type { Query } from "@/lib/contents/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
};

export default function Page(props: Props) {
  return (
    <Suspense fallback={<AdminPageSkeleton title="콘텐츠 편집" rows={5} />}>
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <AdminContentEditorPage {...props} />;
}
