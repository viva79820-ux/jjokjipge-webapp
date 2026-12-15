import { Suspense } from "react";
import type { Metadata } from "next";
import {
  ClassBrowseNav,
  ClassBrowseNavView,
  ClassListBoundary,
} from "@/components/classes/class-tabs";
import {
  ClassListSkeleton,
  ClassPageIntro,
} from "@/components/classes/list-skeleton";
import { PublicClassCatalog } from "@/components/classes/pages";
import type { ClassQuery } from "@/lib/classes/rules";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `클래스 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통의 사주·타로 클래스를 살펴보세요. 분야를 선택해 관심 있는 강의를 찾고, 강의별 상세 화면에서 과정 소개와 수강 안내를 확인할 수 있습니다.",
  alternates: { canonical: "/class" },
};

export default function Page(props: { searchParams: Promise<ClassQuery> }) {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:grid desk:max-w-[1200px] desk:grid-cols-[minmax(0,1fr)_auto] desk:items-end desk:gap-x-6 desk:gap-y-6 desk:space-y-0! desk:px-10 desk:pt-10 desk:pb-16">
        <ClassPageIntro />
        <Suspense fallback={<ClassBrowseNavView type="" field="" />}>
          <ClassBrowseNav />
        </Suspense>
        <Suspense fallback={<ClassListSkeleton />}>
          <ClassListBoundary>
            <PublicClassCatalog searchParams={props.searchParams} />
          </ClassListBoundary>
        </Suspense>
      </div>
    </div>
  );
}
