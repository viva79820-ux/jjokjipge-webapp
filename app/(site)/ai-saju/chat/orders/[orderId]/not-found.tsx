import Link from "next/link";

export default function BankPassOrderNotFound() {
  return (
    <section className="space-y-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-subtitle font-bold">주문을 찾을 수 없어요.</h2>
      <Link
        href="/ai-saju/chat"
        className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-brand bg-surface px-4 text-label font-bold text-brand"
      >
        대화 목록으로 가기
      </Link>
    </section>
  );
}
