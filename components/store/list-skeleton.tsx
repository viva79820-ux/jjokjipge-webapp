import Link from "next/link";
import { ChevronRight, Phone } from "lucide-react";
import type { ReactNode } from "react";

export function StorePageFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-store-page
      data-pc-wide
      className="flex min-w-0 flex-col gap-4 px-4 pt-6 @3xl/app:px-6 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:gap-6 desk:px-10! desk:pt-10 desk:pb-16"
    >
      <header>
        <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
          매장상담
        </h1>
        <p className="mt-1 text-body text-muted desk:mt-2 desk:text-base desk:leading-6">
          전국에 소문난 사주·타로 잘 보는 집, 동성로에서 직접 만나요.
        </p>
      </header>
      {children}
      <StoreConsultLink />
    </div>
  );
}

export function StoreListSkeleton() {
  return (
    <div
      role="status"
      data-store-list-skeleton=""
      className="flex flex-col gap-4"
    >
      <p className="sr-only">매장 정보를 불러오는 중이에요.</p>
      <div aria-hidden="true" className="grid grid-cols-1 gap-4">
        {["1", "2"].map((key) => (
          <div
            key={key}
            className="overflow-hidden rounded-card border border-border bg-surface"
          >
            <div className="aspect-video bg-surface-muted" />
            <div className="space-y-2 p-4">
              <div className="h-6 w-2/5 rounded-full bg-surface-muted" />
              <div className="h-4 w-4/5 rounded-full bg-surface-muted" />
              <div className="h-4 w-3/5 rounded-full bg-surface-muted" />
            </div>
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="h-40 rounded-card border border-border bg-surface-muted"
      />
    </div>
  );
}

function StoreConsultLink() {
  return (
    <Link
      href="/consult"
      data-consult-cta
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-card bg-brand p-4 text-on-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:justify-between desk:bg-brand-soft desk:px-7 desk:py-5 desk:text-brand-deep"
    >
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-halo text-foreground desk:hidden"
      >
        <Phone size={22} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-subtitle font-extrabold">멀리 계신가요?</span>
        <span className="text-caption text-brand-soft desk:text-brand-deep">
          전화상담으로 매장 선생님께 상담받아요
        </span>
      </span>
      <ChevronRight size={20} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}
