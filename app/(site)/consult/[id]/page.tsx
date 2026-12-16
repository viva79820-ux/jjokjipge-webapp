import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Phone, Store } from "lucide-react";
import { Suspense } from "react";
import { ReviewCard } from "@/components/reviews/card";
import { getCounselor } from "@/lib/data/counselors";
import { counselorPublicReviewPreview } from "@/lib/reviews/data";
import { isUuid, reviewListUrl } from "@/lib/reviews/rules";
import { counselorHeading, displayChips } from "@/lib/counselors/rules";
import { CounselorName } from "@/components/counselor/name";
import { RepresentativeBadge } from "@/components/counselor/representative-badge";
import { CounselorPhoto } from "@/components/counselor/photo";
import { CounselorDetailFrame } from "@/components/counselor/counselor-detail-frame";
import { CounselorDirectCall } from "@/components/counselor/direct-call";
import { CounselorIntroText } from "@/components/counselor/counselor-intro-text";
import { CounselorMenu } from "@/components/counselor/counselor-menu";
import {
  CounselorDetailHeader,
  CounselorDetailPending,
} from "@/components/counselor/detail-header";
import { Chip } from "@/components/ui/chip";

// Match the tablet photo's height limit and aim for a 2x file on 3x phones.
const counselorDetailPhotoSizes = [
  "(hover: hover) and (pointer: fine) and (min-width: 1024px) 280px",
  "(hover: hover) and (pointer: fine) min(100vw, 560px)",
  "(min-width: 768px) min(100vw, 1024px, calc((100dvh - 128px) * 20 / 19))",
  "(min-resolution: 3dppx) calc(100vw * 2 / 3)",
  "min(100vw, 1024px)",
].join(", ");

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const counselor = await getCounselor((await params).id);
  if (!counselor) notFound();
  const name =
    counselor.id === siteConfig.representativeCounselorId
      ? "청남 선생님"
      : counselorHeading(counselor.name);
  const shortName = name.length > 36 ? `${name.slice(0, 35)}…` : name;
  return {
    title: `${name} | ${siteConfig.name}`,
    description: `${shortName}의 상담 분야와 소개를 확인하세요. 선생님이 안내하는 전화상담 메뉴와 요금을 살펴보고, 상담을 신청하기 전에 이용 후기도 확인할 수 있습니다.`,
    alternates: { canonical: `/consult/${counselor.id}` },
  };
}

export default function CounselorPage({ params }: Props) {
  return (
    <Suspense fallback={<CounselorDetailPending />}>
      <CounselorContent params={params} />
    </Suspense>
  );
}

async function CounselorContent({ params }: Props) {
  const counselor = await getCounselor((await params).id);
  if (!counselor) notFound();
  const heading = counselorHeading(counselor.name);
  const chips = displayChips(counselor);
  const careers = counselor.careers.filter((career) => career.trim());
  const intro = counselor.intro.trim() ? counselor.intro : "";
  const description =
    counselor.description.trim() &&
    counselor.description.trim() !== counselor.intro.trim()
      ? counselor.description
      : "";
  const storeName = counselor.storeName.trim() ? counselor.storeName : "";
  const preview = isUuid(counselor.recordId)
    ? await counselorPublicReviewPreview(counselor.recordId)
    : { reviews: [], hasMore: false };
  return (
    <CounselorDetailFrame>
      <CounselorDetailHeader />
      <nav
        aria-label="현재 위치"
        className="hidden text-label text-muted desk:mb-5 desk:flex! desk:items-center desk:gap-2"
      >
        <Link
          href="/consult"
          className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          전화상담
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-foreground">{heading}</span>
      </nav>
      <div className="contents desk:grid! desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-x-6 desk:gap-y-0">
        <div className="contents desk:col-span-8 desk:mb-6 desk:flex! desk:min-w-0 desk:items-start desk:gap-6 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6">
          {/* Width-based 20/19 keeps the chin above the card at 360, 390, and PC 560.
              Wide touch frames would push the name card past the first screen, so
              those widths keep the same crop and only shorten the frame. */}
          <CounselorPhoto
            src={counselor.imageUrl}
            alt={`${heading} 사진`}
            sizes={counselorDetailPhotoSizes}
            eager
            imageClassName="object-cover object-[center_12%]"
            className="mx-auto aspect-[20/19] w-full @3xl/app:w-[min(100%,calc((100dvh-128px)*20/19))] desk:mx-0 desk:aspect-auto! desk:h-[340px]! desk:w-[280px]! desk:max-w-none! desk:shrink-0 desk:rounded-input"
          />
          <section className="relative z-10 -mt-4 mx-4 flex flex-col gap-2 rounded-card border border-border bg-surface px-4.5 pt-8 pb-4.5 @3xl/app:mx-6 desk:static desk:z-auto desk:m-0! desk:min-w-0 desk:flex-1 desk:gap-3 desk:rounded-none desk:border-0! desk:bg-transparent! desk:p-0!">
            <div className="contents desk:flex desk:w-full desk:flex-wrap desk:items-center desk:gap-x-2 desk:gap-y-3">
              <h1 className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-display font-extrabold wrap-anywhere desk:w-auto desk:max-w-full desk:gap-2 desk:text-[32px] desk:leading-10">
                <CounselorName
                  name={counselor.name}
                  honorificClassName="text-subtitle font-semibold text-muted desk:text-base desk:leading-5 desk:font-normal"
                />
                <RepresentativeBadge
                  counselorId={counselor.id}
                  tone="brand"
                  className="desk:h-auto desk:px-2.5 desk:py-0.5 desk:text-caption desk:font-bold"
                />
              </h1>
              <CounselorDirectCall
                counselorId={counselor.id}
                name={counselor.name}
              />
            </div>
            {chips.length > 0 && (
              <div className="flex min-w-0 max-w-full flex-wrap gap-1 desk:gap-1.5 desk:[&>span]:px-2.5 desk:[&>span]:py-1 desk:[&>span]:text-caption">
                {chips.map((tag, index) => (
                  <Chip key={tag} primary={index === 0}>
                    {tag}
                  </Chip>
                ))}
              </div>
            )}
            {storeName ? (
              <p className="flex items-start gap-1.5 text-label text-muted">
                <Store
                  size={16}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <span className="min-w-0 wrap-anywhere">{storeName}</span>
              </p>
            ) : null}
            {intro ? (
              <p className="text-body wrap-anywhere whitespace-pre-wrap desk:text-base desk:leading-[26px]">
                {intro}
              </p>
            ) : null}
          </section>
        </div>
        {description ? (
          <section className="min-w-0 px-4 pt-7 @3xl/app:px-6 desk:col-span-8 desk:mb-6 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6!">
            <h2 className="mb-3 text-title font-bold">소개</h2>
            <CounselorIntroText description={description} />
          </section>
        ) : null}
        {careers.length > 0 && (
          <section className="min-w-0 px-4 pt-7 @3xl/app:px-6 desk:col-span-8 desk:mb-6 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6! desk:[&>ul]:grid desk:[&>ul]:grid-cols-2 desk:[&>ul]:gap-x-6 desk:[&>ul]:gap-y-2.5">
            <h2 className="mb-3 text-title font-bold">경력</h2>
            <ul className="flex list-none flex-col gap-2.5 p-0">
              {careers.map((career, index) => (
                <li
                  key={`${index}-${career}`}
                  className="flex min-w-0 items-start gap-2 text-body"
                >
                  <Check
                    size={18}
                    aria-hidden="true"
                    className="mt-0.5 shrink-0 text-brand desk:hidden"
                  />
                  <span
                    aria-hidden="true"
                    className="mt-2 hidden size-1.5 shrink-0 rounded-full bg-brand desk:block"
                  />
                  <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                    {career}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div
          data-pc-booking-card
          className="contents desk:sticky desk:top-24 desk:flex! desk:h-fit desk:min-w-0 desk:flex-col desk:gap-4 desk:self-start desk:[grid-column:9_/_span_4] desk:[grid-row:1_/_5]"
        >
          <CounselorMenu
            counselorId={counselor.id}
            products={counselor.products}
          />
          <section className="px-4 pt-7 @3xl/app:px-6 desk:p-0!">
            <div className="flex flex-col gap-2 rounded-card bg-brand-soft p-4 text-brand-deep desk:gap-1.5 desk:px-6 desk:py-5">
              <p className="flex items-center gap-1.5 text-body font-extrabold desk:font-bold">
                <Phone size={18} aria-hidden="true" className="desk:hidden" />
                전화상담은 이렇게 해요
              </p>
              {/* prettier-ignore */}
              <p className="text-label desk:leading-[21px]">
                예약한 시간에 선생님이 쪽집게천사 매장 전화로 먼저 연락드려요. 개인
                번호는 쓰지 않아요.
              </p>
            </div>
          </section>
        </div>
        <section
          aria-labelledby="counselor-reviews-title"
          className="min-w-0 px-4 pt-7 @3xl/app:px-6 desk:col-span-8 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6!"
        >
          <h2
            id="counselor-reviews-title"
            className="mb-3 text-title font-bold"
          >
            상담 후기
          </h2>
          {preview.reviews.length ? (
            <div className="space-y-3">
              {preview.reviews.map((review) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          ) : (
            <div
              role="status"
              className="rounded-card border border-border bg-surface px-5 py-5 text-center text-label text-muted desk:border-0 desk:bg-transparent desk:px-0 desk:py-0 desk:text-left desk:text-body"
            >
              아직 후기가 없어요. 상담이 끝나면 후기를 남길 수 있어요.
            </div>
          )}
          {preview.hasMore ? (
            <div className="mt-3 flex justify-center">
              <Link
                href={reviewListUrl(false, 1, "", counselor.recordId)}
                className="inline-flex min-h-11 cursor-pointer items-center text-label font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                후기 모두 보기
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </CounselorDetailFrame>
  );
}
