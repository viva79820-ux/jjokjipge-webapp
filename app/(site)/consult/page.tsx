import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsultFieldFilter } from "@/components/counselor/consult-field-filter";
import { ConsultSteps } from "@/components/counselor/consult-steps";
import { consultFieldParam } from "@/lib/counselors/rules";
import { getCounselors } from "@/lib/data/counselors";

export const metadata: Metadata = {
  title: `전화상담 | ${siteConfig.name}`,
  description:
    "사주·타로 전화상담을 맡는 선생님을 분야별로 살펴보세요. 마음에 드는 선생님의 상세 화면에서 소개와 상담 메뉴를 확인하고, 전화상담 이용 방법도 알아볼 수 있습니다.",
  alternates: { canonical: "/consult" },
};
type SearchParams = Promise<{ type?: string | string[] }>;

async function FilteredCounselors({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { type } = await searchParams;
  const counselors = await getCounselors();
  return (
    <ConsultFieldFilter
      counselors={counselors}
      initialSelected={consultFieldParam(type)}
    />
  );
}

export default function ConsultPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div
      data-pc-wide
      className="flex min-w-0 flex-col gap-4 px-4 pt-6 @3xl/app:px-6 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:gap-6 desk:px-10! desk:pt-10 desk:pb-16"
    >
      <div>
        <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
          전화상담
        </h1>
        <p className="mt-1 text-body text-muted desk:mt-2 desk:text-base desk:leading-6">
          예약한 시간에 선생님이 매장 전화로 연락드려요.
        </p>
      </div>
      <ConsultSteps />
      <Suspense
        fallback={
          <p className="text-muted">상담사 목록을 불러오는 중이에요.</p>
        }
      >
        <FilteredCounselors searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
