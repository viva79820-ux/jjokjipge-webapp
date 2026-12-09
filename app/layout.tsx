import { KeyboardFocus } from "@/components/keyboard-focus";
import { productionOrigin } from "@/lib/site-origin";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import "./fonts/pretendard.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(productionOrigin),
  title: siteConfig.name,
  description: `${siteConfig.name} 상담 안내`,
  openGraph: {
    siteName: siteConfig.name,
    locale: "ko_KR",
    type: "website",
    images: [
      {
        url: "/images/brand/interior.jpg",
        width: 1000,
        height: 563,
        alt: "쪽집게천사 매장 내부",
      },
    ],
  },
  twitter: { card: "summary_large_image" },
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
