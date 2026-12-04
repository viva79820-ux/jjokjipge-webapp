import Link from "next/link";
import { Phone } from "lucide-react";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function AiSajuComingSoon() {
  return (
    <section className="flex flex-col items-start gap-4 px-4 py-8 @3xl/app:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-display font-extrabold">AI 사주는 준비 중이에요</h1>
        <p className="text-body text-muted">
          더 정확한 사주 풀이를 준비하고 있어요. 지금은 쪽집게천사 선생님과
          전화상담으로 사주를 볼 수 있어요.
        </p>
      </div>
      <Link
        href="/consult"
        className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-brand px-5 text-label font-bold text-on-brand ${focus}`}
      >
        <Phone size={18} aria-hidden="true" />
        전화상담 예약하기
      </Link>
    </section>
  );
}
