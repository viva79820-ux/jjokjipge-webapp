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
    <div className="space-y-7">
      <ContentPageIntro />
      <ContentOfficialChannels />
      <Suspense fallback={<ContentChannelNav channel="" />}>
        <ContentChannelFromQuery searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<ContentListSkeleton />}>
        <ContentListPage searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
