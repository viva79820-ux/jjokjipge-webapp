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

export const metadata: Metadata = { title: `클래스 | ${siteConfig.name}` };

export default function Page(props: { searchParams: Promise<ClassQuery> }) {
  return (
    <div className="space-y-7 wrap-anywhere">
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
  );
}
