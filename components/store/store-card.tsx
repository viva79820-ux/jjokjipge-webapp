"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock, MapPin, Phone } from "lucide-react";
import type { Store } from "@/lib/data/stores";
import { siteConfig } from "@/lib/site-config";
import { storeTelHref } from "@/lib/stores/rules";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Modal } from "@/components/ui/modal";
import { StorePhoto } from "./photo";
import { storeCardHalfSizes, storeCardSizes } from "@/lib/images";
import { naverMapSearchUrl, storePhotoPlan } from "./present";

const control =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-label font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const mouseControl = control.replace("inline-flex", "hidden pc:inline-flex");

export function StoreCard({
  store,
  staff,
  selected,
  deskPreview = false,
  onSelect,
}: {
  store: Store;
  staff: { id: string; name: string }[];
  selected: boolean;
  deskPreview?: boolean;
  onSelect: (id: string) => void;
}) {
  const plan = storePhotoPlan(store.name, store.imageUrl);
  const mapUrl = naverMapSearchUrl(store.address);
  return (
    <article
      data-store-slug={store.id}
      data-photo-source={plan.source}
      data-selected={selected ? "true" : "false"}
      className={`min-w-0 overflow-hidden rounded-card border bg-surface desk:p-4 ${selected ? "border-brand desk:border-2" : deskPreview ? "border-border desk:border-2 desk:border-brand" : "border-border"}`}
    >
      <div className="desk:hidden">
        <StoreExteriors plan={plan} />
      </div>
      <div className="flex flex-col gap-2.5 p-4 desk:grid desk:grid-cols-[7rem_minmax(0,1fr)] desk:gap-x-4 desk:gap-y-1.5 desk:p-0">
        <DeskThumb plan={plan} />
        <div className="flex flex-wrap items-center gap-2 desk:col-start-2 desk:flex-col desk:items-start desk:gap-1.5">
          <h2 className="max-w-full text-title font-extrabold wrap-anywhere desk:text-lg desk:leading-[25px] desk:font-bold">
            {store.name}
          </h2>
          <Chip>사주·타로·작명</Chip>
        </div>
        {store.description && (
          <p className="text-caption wrap-anywhere whitespace-pre-line text-muted desk:col-start-2 desk:text-sm desk:leading-[21px] desk:text-foreground">
            {store.description}
          </p>
        )}
        {store.address && (
          <p className="flex min-w-0 items-start gap-2 text-label desk:col-start-2 desk:text-sm desk:text-muted">
            <MapPin
              size={18}
              className="mt-0.5 shrink-0 text-brand desk:hidden"
              aria-hidden="true"
            />
            <span className="min-w-0 wrap-anywhere">{store.address}</span>
          </p>
        )}
        {store.hours && (
          <p className="flex min-w-0 items-start gap-2 text-label desk:col-start-2 desk:text-sm">
            <Clock
              size={18}
              className="mt-0.5 shrink-0 text-brand desk:hidden"
              aria-hidden="true"
            />
            <span className="min-w-0 wrap-anywhere whitespace-pre-line">
              {store.hours}
            </span>
          </p>
        )}
        {staff.length > 0 && (
          <div className="desk:col-start-2">
            <h3 className="text-label font-semibold">이 매장 상담사</h3>
            <div className="mt-1 flex flex-wrap gap-2">
              {staff.map((counselor) => (
                <Link
                  key={counselor.id}
                  href={`/consult/${counselor.id}`}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center rounded-full bg-brand-soft px-3 text-fine font-semibold wrap-anywhere text-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {counselor.name}
                </Link>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2.5 desk:col-span-2 desk:grid desk:grid-cols-3 desk:gap-2">
          {deskPreview && !selected ? (
            <>
              <button
                type="button"
                data-store-select={store.id}
                aria-expanded={false}
                aria-controls="store-detail"
                aria-label={`${store.name} 선택`}
                onClick={() => onSelect(store.id)}
                className={`${control} w-full border border-brand bg-surface text-brand desk:hidden desk:px-2 desk:whitespace-normal!`}
              >
                이 매장 보기
              </button>
              <button
                type="button"
                data-store-select={store.id}
                aria-expanded={true}
                aria-controls="store-detail"
                aria-label={`${store.name} 선택됨`}
                onClick={() => onSelect(store.id)}
                className={`${control.replace("inline-flex", "hidden desk:inline-flex")} w-full bg-brand text-on-brand desk:px-2 desk:whitespace-normal!`}
              >
                선택됨
              </button>
            </>
          ) : (
            <button
              type="button"
              data-store-select={store.id}
              aria-expanded={selected}
              aria-controls="store-detail"
              aria-label={
                selected ? `${store.name} 선택됨` : `${store.name} 선택`
              }
              onClick={() => onSelect(store.id)}
              className={`${control} w-full desk:whitespace-normal! desk:px-2 ${selected ? "bg-brand text-on-brand" : "border border-brand bg-surface text-brand"}`}
            >
              {selected ? "선택됨" : "이 매장 보기"}
            </button>
          )}
          <div
            className={`grid gap-2 desk:contents ${mapUrl ? "grid-cols-2" : "grid-cols-1"}`}
          >
            <StoreCall
              storeId={store.id}
              name={store.name}
              phone={store.phone}
              href={storeTelHref(store.phone)}
            />
            {mapUrl && (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${store.name} 길찾기`}
                className={`${control} border border-brand bg-surface text-brand desk:border-border! desk:whitespace-normal! desk:bg-surface desk:px-2 desk:text-foreground!`}
              >
                <MapPin size={16} aria-hidden="true" />
                길찾기
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function StoreExteriors({ plan }: { plan: ReturnType<typeof storePhotoPlan> }) {
  if (plan.photos.length === 0) {
    return (
      <StorePhoto
        src={null}
        alt=""
        sizes={storeCardSizes}
        className="w-full"
        cover
      />
    );
  }
  if (plan.photos.length === 1) {
    const photo = plan.photos[0];
    return (
      <StorePhoto
        src={photo.src}
        alt={photo.alt}
        sizes={storeCardSizes}
        className="w-full"
        cover
      />
    );
  }
  return (
    <div className="grid grid-cols-2">
      {plan.photos.map((photo) => (
        <figure key={photo.src} className="min-w-0">
          <StorePhoto
            src={photo.src}
            alt={photo.alt}
            sizes={storeCardHalfSizes}
            className="w-full"
            cover
          />
          {photo.label ? (
            <figcaption className="px-2 py-1.5 text-center text-fine text-muted">
              {photo.label}
            </figcaption>
          ) : null}
        </figure>
      ))}
    </div>
  );
}

function DeskThumb({ plan }: { plan: ReturnType<typeof storePhotoPlan> }) {
  const photo = plan.photos[0];
  return (
    <div className="hidden self-start desk:col-start-1 desk:row-span-5 desk:row-start-1 desk:block">
      <StorePhoto
        src={photo?.src ?? null}
        alt={photo?.alt ?? ""}
        sizes="112px"
        className="size-28! rounded-input"
        cover
      />
    </div>
  );
}

function StoreCall({
  storeId,
  name,
  phone,
  href,
}: {
  storeId: string;
  name: string;
  phone: string;
  href: string;
}) {
  const [open, setOpen] = useState(false);
  const buttonId = `store-call-${storeId}`;
  const shown =
    href === `tel:${siteConfig.phone}`
      ? siteConfig.phone
      : phone.trim() || siteConfig.phone;
  return (
    <div className="flex min-w-0">
      <a
        href={href}
        aria-label={`${name} 전화하기`}
        className={`${control} w-full bg-brand text-on-brand pc:hidden`}
      >
        <Phone size={16} aria-hidden="true" />
        전화하기
      </a>
      <button
        type="button"
        id={buttonId}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${name} 전화하기`}
        onClick={() => setOpen(true)}
        className={`${mouseControl} w-full bg-brand text-on-brand desk:border desk:border-border! desk:bg-surface! desk:whitespace-normal! desk:px-2 desk:text-foreground!`}
      >
        <Phone size={16} aria-hidden="true" />
        전화하기
      </button>
      {open ? (
        <div className="contents desk:[&_dialog]:w-[400px]! desk:[&_dialog]:max-w-[400px]!">
          <Modal
            title={`${name}에 전화하기`}
            busy={false}
            onClose={() => setOpen(false)}
            restoreFocusId={buttonId}
            footer={
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setOpen(false)}
                >
                  닫기
                </Button>
                <a
                  href={href}
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-brand px-4.5 text-label font-bold text-on-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pc:hidden"
                >
                  전화 연결
                </a>
              </>
            }
          >
            <p className="text-title font-bold">{shown}</p>
            <p className="hidden text-label text-muted pc:block">
              PC에서는 휴대폰으로 위 번호에 전화해 주세요.
            </p>
          </Modal>
        </div>
      ) : null}
    </div>
  );
}
