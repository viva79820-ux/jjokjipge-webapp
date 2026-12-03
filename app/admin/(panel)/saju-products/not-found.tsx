import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="space-y-3">
      <p>상품을 찾을 수 없습니다.</p>
      <Button href="/admin/saju-products" variant="secondary">
        상품 목록
      </Button>
    </div>
  );
}
