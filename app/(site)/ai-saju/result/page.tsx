import { redirect } from "next/navigation";

// 옛 예시 결과는 스위치와 상관없이 풀이 첫 화면으로 보낸다.
export default function LegacyResultRedirect() {
  redirect("/ai-saju");
}
