import type { ReactNode } from "react";
import Link from "next/link";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function LectureDetailFrame({ children }: { children: ReactNode }) {
  return (
    <article className="wrap-anywhere">
      <div className="space-y-2">
        <Link
          href="/class"
          className={`inline-flex min-h-11 cursor-pointer items-center text-label font-bold text-brand ${focus}`}
        >
          클래스 목록
        </Link>
        {children}
      </div>
    </article>
  );
}
