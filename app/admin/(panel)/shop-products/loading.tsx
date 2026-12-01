import { AdminPageSkeleton } from "@/components/admin/admin-skeleton";

export default function Loading() {
  return (
    <AdminPageSkeleton
      title="천사샵"
      heading="display"
      description="타로카드 상품의 공개와 품절을 관리합니다. 상담 상품과는 따로 저장됩니다."
      filter
    />
  );
}
