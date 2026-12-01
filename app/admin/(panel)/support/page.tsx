import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";

export default function AdminSupportPage() {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="고객센터" heading="xl" rows={3} />}
    >
      <Entry />
    </Suspense>
  );
}
async function Entry() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  redirect("/admin/support/inquiries");
}
