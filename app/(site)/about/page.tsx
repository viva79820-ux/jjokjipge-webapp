import type { Metadata } from "next";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `쪽집게천사 소개 | ${siteConfig.name}`,
};

export default function Page() {
  return (
    <div className="min-w-0 px-4 pt-6 @3xl/app:px-6 @3xl/app:pt-8">
      <section id="intro">
        <h1 className="text-display font-extrabold">쪽집게천사 소개</h1>
        <div className="mt-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
          <p data-about-slot="body" className="text-body text-muted">
            [소개 본문]
          </p>
        </div>
        <div className="mt-3 flex min-h-40 items-center justify-center rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
          <p data-about-slot="photo" className="text-caption text-muted">
            [소개 사진]
          </p>
        </div>
      </section>
      <section
        id="history"
        className="mt-7 flex min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))] flex-col"
      >
        <h2 className="text-title font-bold">연혁</h2>
        <div className="mt-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
          <p data-about-slot="history" className="text-body text-muted">
            [연혁]
          </p>
        </div>
      </section>
    </div>
  );
}
