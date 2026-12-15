import Link from "next/link";
import { ChevronLeft } from "lucide-react";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function ReportHeader() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-border bg-surface px-2 pc:h-[60px] desk:hidden">
      <Link
        href="/ai-saju/me"
        aria-label="뒤로"
        className={`flex size-11 cursor-pointer items-center justify-center text-foreground ${focus}`}
      >
        <ChevronLeft size={24} aria-hidden="true" />
      </Link>
      <h1 className="text-subtitle font-bold">결과지</h1>
    </header>
  );
}
