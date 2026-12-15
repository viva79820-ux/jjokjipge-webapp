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
import { CounselorName } from "./name";
import { CounselorPhoto } from "./photo";
import { RepresentativeBadge } from "./representative-badge";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function ConsultListCard({ counselor }: { counselor: Counselor }) {
  const href = `/consult/${counselor.id}`;
  const heading = counselorHeading(counselor.name);
  const price = consultPriceLabel(counselor.products);
  const storeName = counselor.storeName.trim() ? counselor.storeName : "";
  const { visible, hiddenCount } = compactChips(displayChips(counselor), 4);
  return (
    <li className="flex h-full min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-3.5 desk:gap-4 desk:p-5">
      <div className="flex min-w-0 gap-3 desk:gap-5">
        <Link
          href={href}
          aria-label={`${heading} 상세 보기`}
          className={`shrink-0 cursor-pointer rounded-xl desk:rounded-input ${focus}`}
        >
          <CounselorPhoto
            src={counselor.imageUrl}
            alt={`${heading} 사진`}
            sizes="(min-resolution: 3dppx) 85px, 112px"
            imageClassName="object-cover object-[center_18%]"
            className="size-28 rounded-xl desk:h-40 desk:w-32 desk:rounded-input"
          />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1.25 desk:gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
            <Link
              href={href}
              className={`-my-2.5 inline-flex min-h-11 min-w-0 cursor-pointer items-center text-subtitle font-bold desk:text-[19px] desk:leading-[26px] ${focus}`}
            >
              <CounselorName
                name={counselor.name}
                honorificClassName="text-caption font-medium text-muted"
              />
            </Link>
            <RepresentativeBadge counselorId={counselor.id} tone="brand" />
          </div>
          {storeName ? (
            <p className="text-fine wrap-anywhere text-muted desk:text-caption">
              {storeName}
            </p>
          ) : null}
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
          {counselor.intro.trim() ? (
            <p className="text-caption wrap-anywhere text-foreground desk:line-clamp-3 desk:text-body">
              {counselor.intro}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 desk:flex-nowrap desk:pt-4">
        {price ? (
          <>
            <p className="min-w-0 text-body font-extrabold wrap-anywhere text-pink desk:text-[16px] desk:leading-[22px]">
              {price}
            </p>
            <Button
              href={href}
              className="shrink-0 gap-1.5 whitespace-nowrap desk:h-10! desk:min-h-10! desk:px-[18px]"
            >
              <Phone size={16} aria-hidden="true" />
              전화상담 예약
            </Button>
          </>
        ) : (
          <p className="text-caption text-muted">등록된 상담 상품이 없어요.</p>
        )}
      </div>
    </li>
  );
}
