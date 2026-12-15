"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DragRow } from "@/components/ui/drag-row";
import type { Counselor } from "@/lib/data/counselors";
import { compactChips, displayChips } from "@/lib/counselors/rules";
import { Chip } from "@/components/ui/chip";
import { CounselorName } from "@/components/counselor/name";
import { CounselorPhoto } from "@/components/counselor/photo";
import { homeRecommendPhotoSizes } from "@/lib/images";
import { RepresentativeBadge } from "@/components/counselor/representative-badge";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const arrowButton = `inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-foreground disabled:cursor-default disabled:opacity-40 ${focus}`;

function useFiveAcross() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(min-width: 1280px)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(min-width: 1280px)").matches,
    () => true,
  );
}

export function HomeRecommendHeading() {
  return (
    <div className="mb-3 flex items-center justify-between gap-2 desk:mb-0">
      <h2
        id="home-recommend-title"
        className="min-w-0 text-title font-bold wrap-anywhere desk:text-[24px] desk:leading-8"
      >
        추천 선생님
      </h2>
      <Link
        href="/consult"
        className={`flex min-h-11 shrink-0 items-center gap-0.5 text-caption font-semibold text-muted ${focus}`}
      >
        전체 보기
        <ChevronRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function HomeRecommend({
  counselors,
  showHeading = true,
}: {
  counselors: Counselor[];
  showHeading?: boolean;
}) {
  const cards = <HomeRecommendRow counselors={counselors} />;
  if (!showHeading) return cards;
  return (
    <section
      aria-labelledby="home-recommend-title"
      className="desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:items-center desk:gap-x-4"
    >
      <HomeRecommendHeading />
      {cards}
    </section>
  );
}

function HomeRecommendRow({ counselors }: { counselors: Counselor[] }) {
  const fiveAcross = useFiveAcross();
  const perPage = fiveAcross ? 5 : 4;
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(counselors.length / perPage));
  const safePage = Math.min(page, pages - 1);
  const start = safePage * perPage;
  const end = start + perPage;
  if (counselors.length === 0) {
    return (
      <p className="text-body text-muted desk:col-span-2 desk:row-start-2">
        추천 선생님이 아직 없어요.
      </p>
    );
  }
  return (
    <div data-home-recommend className="desk:contents">
      <div className="mb-4 hidden gap-4 desk:col-start-2 desk:row-start-1 desk:mb-0 desk:flex">
        <button
          type="button"
          aria-label="이전"
          disabled={safePage <= 0}
          onClick={() => setPage((current) => Math.max(0, current - 1))}
          className={arrowButton}
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="다음"
          disabled={safePage >= pages - 1}
          onClick={() => setPage((current) => Math.min(pages - 1, current + 1))}
          className={arrowButton}
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <DragRow
        className="desk:col-span-2 desk:row-start-2 desk:cursor-auto desk:active:cursor-auto"
        containerClassName="-ml-2.5 desk:ml-0 desk:grid desk:w-full desk:transform-none! desk:grid-cols-4 desk:gap-6 desk:min-[1280px]:grid-cols-5"
      >
        {counselors.map((counselor, index) => (
          <div
            key={counselor.id}
            className={`min-w-0 flex-[0_0_158px] pl-2.5 desk:w-full desk:flex-none desk:pl-0 ${index >= start && index < end ? "" : "desk:hidden"}`}
          >
            <RecommendCard counselor={counselor} />
          </div>
        ))}
      </DragRow>
    </div>
  );
}

function RecommendCard({ counselor }: { counselor: Counselor }) {
  const { visible, hiddenCount } = compactChips(displayChips(counselor), 3);
  return (
    <Link
      href={`/consult/${counselor.id}`}
      draggable={false}
      data-home-recommend-card={counselor.id}
      className={`block h-full w-[148px] min-w-0 cursor-grab overflow-hidden rounded-card border border-border bg-surface text-foreground select-none active:cursor-grabbing desk:w-full desk:cursor-pointer ${focus}`}
    >
      <CounselorPhoto
        src={counselor.imageUrl}
        alt=""
        sizes={homeRecommendPhotoSizes}
        imageClassName="object-cover object-top"
        className="h-[168px] w-full desk:aspect-[3/4] desk:h-auto"
      />
      <div className="flex min-w-0 flex-col gap-1.5 p-2.5 desk:gap-2 desk:px-4 desk:pt-3 desk:pb-4">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-subtitle font-bold desk:text-[18px] desk:leading-6">
          <CounselorName
            name={counselor.name}
            honorificClassName="text-caption font-medium text-muted"
          />
          <RepresentativeBadge counselorId={counselor.id} tone="brand" />
        </p>
        <div className="flex min-w-0 max-w-full flex-wrap gap-1">
          {visible.map((tag, index) => (
            <Chip key={tag} primary={index === 0}>
              {tag}
            </Chip>
          ))}
          {hiddenCount > 0 ? (
            <span
              aria-label={`외 ${hiddenCount}개`}
              className="inline-flex min-h-6 max-w-full items-center rounded-full bg-brand-soft px-2.25 py-1 text-fine font-semibold wrap-anywhere text-muted"
            >
              +{hiddenCount}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
