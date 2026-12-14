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
      {/* Width-based 20/19 keeps the chin above the card at 360, 390, and PC 560.
          Wide touch frames would push the name card past the first screen, so
          those widths keep the same crop and only shorten the frame. */}
      <CounselorPhoto
        src={counselor.imageUrl}
        alt={`${heading} 사진`}
        sizes={counselorDetailPhotoSizes}
        eager
        imageClassName="object-cover object-[center_12%]"
        className="mx-auto aspect-[20/19] w-full @3xl/app:w-[min(100%,calc((100dvh-128px)*20/19))]"
      />
      <section className="relative z-10 -mt-4 mx-4 flex flex-col gap-2 rounded-card border border-border bg-surface px-4.5 pt-8 pb-4.5 @3xl/app:mx-6">
        <h1 className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-display font-extrabold wrap-anywhere">
          <CounselorName
            name={counselor.name}
            honorificClassName="text-subtitle font-semibold text-muted"
          />
          <RepresentativeBadge counselorId={counselor.id} tone="brand" />
        </h1>
        <CounselorDirectCall counselorId={counselor.id} name={counselor.name} />
        {chips.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-wrap gap-1">
            {chips.map((tag, index) => (
              <Chip key={tag} primary={index === 0}>
                {tag}
              </Chip>
            ))}
          </div>
        )}
        {storeName ? (
          <p className="flex items-start gap-1.5 text-label text-muted">
            <Store size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{storeName}</span>
          </p>
        ) : null}
        {intro ? (
          <p className="text-body wrap-anywhere whitespace-pre-wrap">{intro}</p>
        ) : null}
      </section>
      {description ? (
        <section className="min-w-0 px-4 pt-7 @3xl/app:px-6">
          <h2 className="mb-3 text-title font-bold">소개</h2>
          <CounselorIntroText description={description} />
        </section>
      ) : null}
      {careers.length > 0 && (
        <section className="min-w-0 px-4 pt-7 @3xl/app:px-6">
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
                  className="mt-0.5 shrink-0 text-brand"
                />
                <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                  {career}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <CounselorMenu counselorId={counselor.id} products={counselor.products} />
      <section className="px-4 pt-7 @3xl/app:px-6">
        <div className="flex flex-col gap-2 rounded-card bg-brand-soft p-4 text-brand-deep">
          <p className="flex items-center gap-1.5 text-body font-extrabold">
            <Phone size={18} aria-hidden="true" />
            전화상담은 이렇게 해요
          </p>
          <p className="text-label">
            예약한 시간에 선생님이 쪽집게천사 매장 전화로 먼저 연락드려요. 개인
            번호는 쓰지 않아요.
          </p>
        </div>
      </section>
      <section
        aria-labelledby="counselor-reviews-title"
        className="min-w-0 px-4 pt-7 @3xl/app:px-6"
      >
        <h2 id="counselor-reviews-title" className="mb-3 text-title font-bold">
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
            className="rounded-card border border-border bg-surface px-5 py-5 text-center text-label text-muted"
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
    </CounselorDetailFrame>
  );
}
