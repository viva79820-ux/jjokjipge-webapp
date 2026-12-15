"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { channelLabels, type Channel } from "@/lib/contents/rules";

const channelMarks: Record<
  Channel,
  { src: string; width: number; height: number }
> = {
  blog: {
    src: "/images/channels/channel-naver-blog.png",
    width: 244,
    height: 244,
  },
  instagram: {
    src: "/images/channels/channel-instagram.png",
    width: 256,
    height: 256,
  },
  youtube: {
    src: "/images/channels/channel-youtube.png",
    width: 256,
    height: 179,
  },
};

// 네이버 블로그 썸네일(pstatic)은 다른 사이트 Referer가 있으면 거절한다.
function hidesForeignReferrer(src: string | null) {
  if (!src) return false;
  try {
    return new URL(src).hostname.endsWith("pstatic.net");
  } catch {
    return false;
  }
}

export function contentThumbnailSrcSet(src: string) {
  const url = new URL(src);
  if (
    url.hostname === "blogthumb.pstatic.net" &&
    url.searchParams.get("type") === "s3"
  ) {
    url.searchParams.set("type", "s2");
    return `${url.href} 185w, ${src} 365w`;
  }

  if (
    /^i\d*\.ytimg\.com$/.test(url.hostname) &&
    /^\/vi\/[\w-]{11}\/hqdefault\.jpg$/.test(url.pathname)
  ) {
    url.pathname = url.pathname.replace("hqdefault.jpg", "default.jpg");
    return `${url.href} 120w, ${src} 480w`;
  }
}

export function ContentThumbnail({
  src,
  alt,
  channel,
  listLoading,
}: {
  src: string | null;
  alt: string | null;
  channel: Channel;
  listLoading?: "eager" | "lazy";
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedVariant, setFailedVariant] = useState<string | null>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const frame = useRef<HTMLSpanElement>(null);
  const externalImage = useRef<HTMLImageElement>(null);
  const mark = channelMarks[channel];
  const external = Boolean(
    src &&
    src.startsWith("https://") &&
    !src.includes("/storage/v1/object/public/"),
  );
  const deferred = external && listLoading === "lazy" && !nearViewport;
  useEffect(() => {
    if (!deferred || !frame.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [deferred]);

  const srcSet =
    listLoading && external && src && failedVariant !== src
      ? contentThumbnailSrcSet(src)
      : undefined;

  function handleExternalError(image: HTMLImageElement) {
    if (srcSet && image.currentSrc && image.currentSrc !== image.src) {
      setFailedVariant(src);
    } else {
      setFailedSrc(src);
    }
  }

  useEffect(() => {
    const image = externalImage.current;
    if (!external || !image?.complete || image.naturalWidth > 0) return;
    if (srcSet && image.currentSrc && image.currentSrc !== image.src) {
      setFailedVariant(src);
    } else {
      setFailedSrc(src);
    }
  }, [deferred, external, src, srcSet]);
  const label = src
    ? `${channelLabels[channel]} 썸네일을 불러오지 못했습니다`
    : `${channelLabels[channel]} 썸네일 없음`;
  const referrerPolicy = hidesForeignReferrer(src) ? "no-referrer" : undefined;
  if (!src || failedSrc === src)
    return (
      <span
        role="img"
        aria-label={label}
        className="flex h-21 w-28 shrink-0 items-center justify-center rounded-input bg-brand-soft desk:h-[120px] desk:w-40"
      >
        <Image
          unoptimized
          src={mark.src}
          alt=""
          width={mark.width}
          height={mark.height}
          className="h-10 w-12 object-contain"
        />
      </span>
    );
  return (
    <span
      ref={frame}
      className="relative h-21 w-28 shrink-0 overflow-hidden rounded-input bg-brand-soft desk:h-[120px] desk:w-40"
    >
      {external ? (
        deferred ? null : (
          // 피드 썸네일 호스트는 고정되어 있지 않다.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={externalImage}
            src={src}
            srcSet={srcSet}
            sizes={srcSet ? "112px" : undefined}
            width={112}
            height={84}
            loading={listLoading}
            alt={alt || ""}
            referrerPolicy={referrerPolicy}
            className="h-full w-full object-cover"
            onError={(event) => handleExternalError(event.currentTarget)}
          />
        )
      ) : (
        <Image
          fill
          src={src}
          alt={alt || ""}
          sizes="112px"
          loading={listLoading}
          className="object-cover"
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
}
