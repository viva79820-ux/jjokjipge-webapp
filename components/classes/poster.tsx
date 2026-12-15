"use client";

import { useCallback, useState } from "react";
import Image from "next/image";

// On 3x phones, aim for a roughly 2x file for the full-width photo.
const classCardSizes = [
  "(hover: hover) and (pointer: fine) min(calc(100vw - 34px), 526px)",
  "(min-width: 768px) min(calc(100vw - 50px), 974px)",
  "(min-resolution: 3dppx) calc((100vw - 34px) * 2 / 3)",
  "calc(100vw - 34px)",
].join(", ");

export function ClassPoster({
  src,
  alt,
  fit,
  sizes = classCardSizes,
  eager = false,
}: {
  src: string | null;
  alt: string;
  fit: "cover" | "contain";
  sizes?: string;
  eager?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [visibleLoading, setVisibleLoading] = useState<"eager" | "lazy" | null>(
    null,
  );
  const observeCard = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;

    // Native lazy loading can fetch below-the-fold posters during the LCP request.
    // Start observing the fixed-size card before giving the browser an image URL.
    let initial = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisibleLoading(initial ? "eager" : "lazy");
        observer.disconnect();
      }
      initial = false;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const missing = !src || failedSrc === src;
  if (missing) {
    return (
      <div
        role="img"
        aria-label={
          src ? `${alt} 이미지를 불러오지 못했습니다` : "등록된 포스터 없음"
        }
        className={`flex items-center justify-center bg-brand-soft ${fit === "cover" ? "h-[210px] desk:h-[320px]" : "min-h-[210px]"}`}
      >
        <Image
          src="/images/brand/logo-angel-mark.png"
          alt=""
          width={592}
          height={450}
          className="h-auto w-3/5 max-w-40 object-contain"
        />
      </div>
    );
  }
  if (fit === "contain") {
    return (
      <Image
        src={src}
        alt={alt}
        width={1200}
        height={1600}
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        className="block h-auto w-full bg-surface object-contain"
        style={{ width: "100%", height: "auto" }}
        onError={() => setFailedSrc(src)}
      />
    );
  }
  const loading = eager ? "eager" : visibleLoading;
  return (
    <div
      ref={loading ? undefined : observeCard}
      className="relative h-[210px] overflow-hidden bg-brand-soft desk:h-[320px]"
    >
      {loading && (
        <Image
          fill
          src={src}
          alt={alt}
          sizes={sizes}
          loading={loading}
          fetchPriority={eager ? "high" : undefined}
          className="object-cover object-top"
          onError={() => setFailedSrc(src)}
        />
      )}
    </div>
  );
}
