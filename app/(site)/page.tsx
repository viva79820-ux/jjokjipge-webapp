import { siteConfig } from "@/lib/site-config";
import { Suspense } from "react";
import { HomeBanner } from "@/components/home/banner";
import { HomeCategories } from "@/components/home/categories";
import { HomeDirectory } from "@/components/home/directory";
import { HomeFooter } from "@/components/home/footer";
import { HomeNoticeLine } from "@/components/home/notice-line";
import {
  HomeRecommend,
  HomeRecommendHeading,
} from "@/components/home/recommend";
import {
  HomeBannerSkeleton,
  HomeNoticeSkeleton,
  HomeRecommendSkeleton,
} from "@/components/home/skeleton";
import { HomeStoreBand } from "@/components/home/store-band";
import { HomeStoreMenu } from "@/components/home/store-menu";
import { HomeNoticePopup } from "@/components/notices/home-popup";
import { getCounselors } from "@/lib/data/counselors";
import { homeBannerCounselors } from "@/lib/home/counselors";
import { loadHomeNoticeLine } from "@/lib/notices/data";

export default function Home() {
  return (
    <>
      <h1 id="home-start" tabIndex={-1} className="sr-only">
        {siteConfig.name} 홈
      </h1>
      <HomeNoticePopup />
      <div data-home-root className="min-w-0 px-4 pt-4 @3xl/app:px-6">
        <Suspense fallback={<HomeBannerSkeleton />}>
          <HomeBannerBlock />
        </Suspense>
        <div className="mt-4">
          <HomeCategories />
        </div>
        <div className="mt-4">
          <HomeStoreBand />
        </div>
        <div className="mt-7">
          <section aria-labelledby="home-recommend-title">
            <HomeRecommendHeading />
            <Suspense fallback={<HomeRecommendSkeleton />}>
              <HomeRecommendBlock />
            </Suspense>
          </section>
        </div>
        <div className="mt-7">
          <HomeStoreMenu />
        </div>
        <div className="mt-7">
          <HomeDirectory counselors={getCounselors()} />
        </div>
        <div className="mt-6">
          <Suspense fallback={<HomeNoticeSkeleton />}>
            <HomeNoticeBlock />
          </Suspense>
        </div>
        <div className="mt-6 pb-6">
          <HomeFooter />
        </div>
      </div>
    </>
  );
}

async function HomeBannerBlock() {
  const counselors = await getCounselors();
  const recommended = counselors.filter((counselor) => counselor.isRecommended);
  return <HomeBanner counselors={homeBannerCounselors(recommended)} />;
}

async function HomeRecommendBlock() {
  const counselors = await getCounselors();
  return (
    <HomeRecommend
      counselors={counselors.filter((counselor) => counselor.isRecommended)}
      showHeading={false}
    />
  );
}

async function HomeNoticeBlock() {
  return <HomeNoticeLine notice={await loadHomeNoticeLine()} />;
}
