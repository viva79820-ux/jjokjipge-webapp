import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { SupportDetail } from "@/components/admin/support-detail";
import type { Search } from "@/lib/admin/support-rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="문의 상세" heading="xl" rows={5} />}
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body(props: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <SupportDetail kind="inquiries" {...props} />;
}
