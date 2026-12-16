import { notFound } from "next/navigation";

// 어느 화면에도 안 걸리는 주소가 사이트 틀로 들어오게 한다.
// 기다리기 전에 바로 끊어야 응답 코드가 404로 남는다.
export default function MissingSitePage() {
  notFound();
}
