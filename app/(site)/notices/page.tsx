import { Suspense } from "react";
import { NoticeListPage } from "@/components/notices/pages";
import type { Query } from "@/lib/notices/rules";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `공지사항 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통에서 게시한 공지사항을 모아 볼 수 있습니다. 목록에서 확인할 공지를 골라 게시일과 자세한 안내를 보고, 서비스 이용에 참고하세요.",
  alternates: { canonical: "/notices" },
};
export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<p role="status">공지사항을 불러오고 있습니다.</p>}>
      <NoticeListPage {...props} />
    </Suspense>
  );
}
