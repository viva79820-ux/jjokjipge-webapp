import { KeyboardFocus } from "@/components/keyboard-focus";
import { publicAbsoluteOrigin } from "@/lib/site-origin";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import "./fonts/pretendard.css";
import "./globals.css";

const absoluteOrigin = publicAbsoluteOrigin();
export const metadata: Metadata = {
  ...(absoluteOrigin ? { metadataBase: new URL(absoluteOrigin) } : {}),
  title: siteConfig.name,
  description: `${siteConfig.name} 상담 안내`,
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body className="bg-background font-sans text-body text-foreground">
        <KeyboardFocus />
        {children}
      </body>
    </html>
  );
}
