import Link from "next/link";
import { ReportHeader } from "@/components/ai-saju/report/report-header";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const copy = {
  no_access: {
    message:
      "회원은 로그인 후 내 정보에서 확인해 주세요. 비회원은 주문할 때 입력한 이름과 휴대폰 번호로 조회해 주세요.",
    href: "/ai-saju/me",
    link: "내 정보에서 결과지 열기",
  },
  not_paid: {
    message: "결제가 확인되면 결과지가 열려요",
    href: "/ai-saju/me",
    link: "내 정보에서 결과지 열기",
  },
  refunded: {
    message: "환불이 끝난 주문이에요. 결과지는 열리지 않아요.",
    href: "/ai-saju",
    link: "AI 사주로 돌아가기",
  },
  expired: {
    message: "다시 보기 기간(1년)이 끝난 결과지예요",
    href: "/consult",
    link: "전화상담 예약하기",
  },
} as const;

export function ReportAccessMessage({ error }: { error: keyof typeof copy }) {
  const item = copy[error];
  return (
    <div data-ai-saju-report={error}>
      <ReportHeader />
      <div className="flex flex-col items-start gap-4 px-4 py-6 pc:px-6">
        <p className="text-body wrap-anywhere">{item.message}</p>
        <Link
          href={item.href}
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-label font-bold text-on-brand ${focus}`}
        >
          {item.link}
        </Link>
      </div>
    </div>
  );
}
