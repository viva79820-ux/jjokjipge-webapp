import { Suspense } from "react";
import {
  ContentChannelFromQuery,
  ContentChannelNav,
  ContentListPage,
  ContentOfficialChannels,
  ContentPageIntro,
} from "@/components/contents/pages";
import { ContentListSkeleton } from "@/components/contents/list-skeleton";
import { siteConfig } from "@/lib/site-config";
import type { Query } from "@/lib/contents/rules";

export const metadata = { title: `콘텐츠 | ${siteConfig.name}` };

export default function Page(props: { searchParams: Promise<Query> }) {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="space-y-7 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-6 desk:px-10 desk:pt-10 desk:pb-16">
        <div className="space-y-7 desk:flex desk:flex-nowrap desk:items-end desk:justify-between desk:gap-6 desk:space-y-0!">
          <ContentPageIntro />
          <ContentOfficialChannels />
        </div>
        <div className="space-y-7 desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:items-center desk:gap-x-6 desk:gap-y-4 desk:space-y-0">
          <div className="desk:col-start-1 desk:row-start-1">
            <Suspense fallback={<ContentChannelNav channel="" />}>
              <ContentChannelFromQuery searchParams={props.searchParams} />
            </Suspense>
          </div>
          <Suspense fallback={<ContentListSkeleton />}>
            <ContentListPage searchParams={props.searchParams} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
