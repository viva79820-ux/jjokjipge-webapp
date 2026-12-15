"use client";

import { usePathname } from "next/navigation";
import { PcHeader } from "@/components/pc-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { BottomTabs } from "@/components/bottom-tabs";
import {
  hidesMemberAuthSiteHeader,
  hidesPcSiteHeader,
  hidesSharedSiteChrome,
  hidesSiteBottomBar,
  isAiSajuChatRoomPath,
  isAiSajuPayReturnPath,
} from "@/lib/site-path";

export function SiteHeaderGate({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const hideMobile =
    hidesSharedSiteChrome(pathname) ||
    hidesMemberAuthSiteHeader(pathname) ||
    isAiSajuPayReturnPath(pathname);
  if (hideMobile && hidesPcSiteHeader(pathname)) return null;
  return (
    <>
      {hideMobile ? null : <SiteHeader />}
      {hidesPcSiteHeader(pathname) ? null : <PcHeader signedIn={signedIn} />}
    </>
  );
}

export function BottomTabsGate({
  signedIn,
  aiSajuEnabled,
}: {
  signedIn: boolean;
  aiSajuEnabled: boolean;
}) {
  const pathname = usePathname();
  if (
    hidesSharedSiteChrome(pathname) ||
    hidesSiteBottomBar(pathname, aiSajuEnabled)
  ) {
    return null;
  }
  return <BottomTabs signedIn={signedIn} />;
}

export function SiteFooterGate() {
  const pathname = usePathname();
  if (hidesPcSiteHeader(pathname) || isAiSajuChatRoomPath(pathname)) {
    return null;
  }
  return <SiteFooter />;
}
