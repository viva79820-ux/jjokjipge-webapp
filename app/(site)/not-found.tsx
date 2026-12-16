import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="space-y-3 px-4 py-5">
      <h1 className="text-title">페이지를 찾을 수 없습니다</h1>
      <p className="text-body">찾으시는 페이지가 없습니다.</p>
      <Button href="/">홈으로 가기</Button>
    </div>
  );
}
