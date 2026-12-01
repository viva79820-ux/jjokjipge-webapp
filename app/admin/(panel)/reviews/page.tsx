import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { AdminReviewsPage } from "@/components/admin/reviews-page";
import type { ReviewQuery } from "@/lib/reviews/rules";

export default function Page(props: { searchParams: Promise<ReviewQuery> }) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="후기 관리"
          description="후기 내용은 바꾸지 않고 공개 여부만 관리합니다."
          filter
        />
      }
    >
      <Body searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Promise<ReviewQuery> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  return <AdminReviewsPage searchParams={searchParams} />;
}
