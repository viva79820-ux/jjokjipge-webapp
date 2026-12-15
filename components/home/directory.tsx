"use client";

import { Suspense, use, useState } from "react";
import Link from "next/link";
import { Phone } from "lucide-react";
import type { Counselor } from "@/lib/data/counselors";
import { consultPriceLabel } from "@/lib/counselors/display";
import {
  compactChips,
  counselorHeading,
  displayChips,
} from "@/lib/counselors/rules";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { CounselorName } from "@/components/counselor/name";
import { CounselorPhoto } from "@/components/counselor/photo";
import { homeListPhotoSizes } from "@/lib/images";
import { HomeDirectorySkeleton } from "@/components/home/skeleton";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function HomeDirectory({
  counselors,
}: {
  counselors: Promise<Counselor[]>;
}) {
  const [selected, setSelected] = useState<"recommended" | "new">(
    "recommended",
  );
  return (
    <section
      aria-labelledby="home-directory-title"
      data-home-directory
      className="desk:flex desk:flex-col desk:gap-4"
    >
      <div className="desk:flex desk:items-center desk:justify-between desk:gap-4">
        <h2
          id="home-directory-title"
          className="mb-3 text-title font-bold wrap-anywhere desk:mb-0 desk:text-[24px] desk:leading-8"
        >
          선생님 목록
        </h2>
        <div
          role="tablist"
          aria-label="선생님 목록 분류"
          data-home-directory-tabs
          className="mb-3 grid grid-cols-2 gap-1.5 rounded-full border border-border bg-surface p-1 desk:mb-0 desk:flex desk:w-auto desk:gap-2 desk:rounded-none desk:border-0 desk:bg-transparent desk:p-0"
        >
          {(
            [
              ["recommended", "추천"],
              ["new", "신규"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              data-home-tab={value}
              aria-selected={selected === value}
              onClick={() => setSelected(value)}
              className={`min-h-11 cursor-pointer rounded-full text-label desk:h-9 desk:min-h-9 desk:px-4 ${selected === value ? "bg-brand font-bold text-on-brand" : "bg-transparent font-semibold text-muted desk:border desk:border-border desk:bg-surface desk:text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Suspense fallback={<HomeDirectorySkeleton />}>
        <HomeDirectoryList counselors={counselors} selected={selected} />
      </Suspense>
      <Link
        href="/reviews"
        className={`mt-3 inline-flex min-h-11 items-center text-label font-bold text-brand desk:mx-auto desk:mt-2 desk:flex desk:h-12 desk:min-h-12 desk:w-fit desk:justify-center desk:rounded-full desk:border desk:border-border desk:bg-surface desk:px-8 desk:text-[15px] desk:leading-[22px] desk:font-semibold desk:text-foreground ${focus}`}
      >
        상담 후기 보기
      </Link>
    </section>
  );
}

function HomeDirectoryList({
  counselors,
  selected,
}: {
  counselors: Promise<Counselor[]>;
  selected: "recommended" | "new";
}) {
  const visible = use(counselors).filter((counselor) =>
    selected === "recommended" ? counselor.isRecommended : counselor.isNew,
  );
  if (visible.length === 0) {
    return (
      <p className="text-body text-muted">해당하는 선생님이 아직 없어요.</p>
    );
  }
  return (
    <ul className="flex min-w-0 flex-col gap-2.5 desk:grid desk:grid-cols-2 desk:gap-4">
      {visible.map((counselor) => (
        <DirectoryCard key={counselor.id} counselor={counselor} />
      ))}
    </ul>
  );
}

function DirectoryCard({ counselor }: { counselor: Counselor }) {
  const href = `/consult/${counselor.id}`;
  const { visible, hiddenCount } = compactChips(displayChips(counselor), 4);
  const heading = counselorHeading(counselor.name);
  const price = consultPriceLabel(counselor.products);
  const storeName = counselor.storeName.trim();
  return (
    <li
      data-home-list-item={counselor.id}
      className="flex min-w-0 flex-wrap items-center gap-3 rounded-card border border-border bg-surface p-3.5 desk:flex-nowrap desk:gap-4 desk:p-4"
    >
      <Link
        href={href}
        aria-label={`${heading} 상세 보기`}
        className={`shrink-0 cursor-pointer rounded-xl ${focus}`}
      >
        <CounselorPhoto
          src={counselor.imageUrl}
          alt={`${heading} 사진`}
          sizes={homeListPhotoSizes}
          imageClassName="object-cover object-top"
          className="size-[72px] rounded-xl desk:h-24 desk:w-20 desk:rounded-input"
        />
      </Link>
      <div className="min-w-0 flex-1 basis-36">
        <Link
          href={href}
          className={`-my-2.5 flex min-h-11 max-w-full cursor-pointer items-center text-subtitle font-bold ${focus}`}
        >
          <CounselorName
            name={counselor.name}
            honorificClassName="text-caption font-medium text-muted"
          />
        </Link>
        {storeName ? (
          <p className="text-fine wrap-anywhere text-muted">{storeName}</p>
        ) : null}
        <div className="mt-1 flex min-w-0 max-w-full flex-wrap gap-1">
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
        {price ? (
          <p className="text-label font-extrabold wrap-anywhere text-pink">
            {price}
          </p>
        ) : (
          <p className="text-caption text-muted">등록된 상담 상품이 없어요.</p>
        )}
      </div>
      {counselor.products.length ? (
        <Button
          href={href}
          className="shrink-0 gap-1.5 px-3.5 whitespace-nowrap desk:ml-auto desk:h-10 desk:min-h-10 desk:px-4"
        >
          <Phone size={16} aria-hidden="true" />
          예약
        </Button>
      ) : (
        <span
          data-home-booking-unavailable
          className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-border bg-surface-muted px-3.5 text-label font-bold whitespace-nowrap text-muted desk:ml-auto desk:h-10 desk:min-h-10 desk:px-4"
        >
          예약 준비 중
        </span>
      )}
    </li>
  );
}
