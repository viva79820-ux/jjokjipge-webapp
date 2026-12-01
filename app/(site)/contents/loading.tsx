import {
  ContentChannelNav,
  ContentOfficialChannels,
  ContentPageIntro,
} from "@/components/contents/pages";
import { ContentListSkeleton } from "@/components/contents/list-skeleton";

export default function Loading() {
  return (
    <div className="space-y-7">
      <ContentPageIntro />
      <ContentOfficialChannels />
      <ContentChannelNav channel="" />
      <ContentListSkeleton />
    </div>
  );
}
