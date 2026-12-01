import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { CounselorEditorPage } from "@/components/admin/counselors/pages";
import type { Query } from "@/lib/counselors/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="상담사 편집" heading="xl" rows={5} />}
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <CounselorEditorPage {...props} />;
}
