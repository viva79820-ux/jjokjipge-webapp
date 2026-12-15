import { Suspense } from "react";
import { SiteFooterGate } from "@/components/site-chrome";
import {
  SiteBottomNav,
  SiteHeaderSlot,
} from "@/components/member-auth/site-bottom-nav";
import { siteMainClass, siteShellClass } from "@/lib/app-frame";

export default function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-app-shell data-site-shell className={siteShellClass}>
      <Suspense fallback={null}>
        <SiteHeaderSlot />
      </Suspense>
      <main className={siteMainClass}>{children}</main>
      <Suspense fallback={null}>
        <SiteFooterGate />
      </Suspense>
      <Suspense fallback={null}>
        <SiteBottomNav />
      </Suspense>
    </div>
  );
}
