import { AdminPageSkeleton } from "@/components/admin/admin-skeleton";

export default function Loading() {
  return (
    <AdminPageSkeleton
      title="클래스"
      heading="display"
      description="강의를 등록하고 공개 여부를 관리합니다."
      filter
    />
  );
}
