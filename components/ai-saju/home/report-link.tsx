import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function ReportLink() {
  return (
    <Link
      href="/ai-saju/me"
      className={`flex cursor-pointer items-center gap-3 rounded-card border border-border bg-surface px-4 py-3.5 text-foreground pc:px-5 pc:py-4 ${focus}`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
        <FileText size={20} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className="text-body font-bold">이미 결제하셨나요?</b>
        <span className="text-caption text-muted">
          이름과 휴대폰 번호로 결과지를 다시 열어요
        </span>
      </span>
      <ChevronRight
        size={20}
        aria-hidden="true"
        className="shrink-0 text-muted"
      />
    </Link>
  );
}
