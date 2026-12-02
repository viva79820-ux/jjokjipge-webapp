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

export function ContentThumbnail({
  src,
  alt,
  channel,
}: {
  src: string | null;
  alt: string | null;
  channel: Channel;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const externalImage = useRef<HTMLImageElement>(null);
  const mark = channelMarks[channel];
  const external = Boolean(
    src &&
    src.startsWith("https://") &&
    !src.includes("/storage/v1/object/public/"),
  );
  useEffect(() => {
    const image = externalImage.current;
    if (!external || !image?.complete || image.naturalWidth > 0) return;
    setFailedSrc(src);
  }, [external, src]);
  const label = src
    ? `${channelLabels[channel]} 썸네일을 불러오지 못했습니다`
    : `${channelLabels[channel]} 썸네일 없음`;
  const referrerPolicy = hidesForeignReferrer(src) ? "no-referrer" : undefined;
  if (!src || failedSrc === src)
    return (
      <span
        role="img"
        aria-label={label}
        className="flex h-21 w-28 shrink-0 items-center justify-center rounded-input bg-brand-soft"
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
    <span className="relative h-21 w-28 shrink-0 overflow-hidden rounded-input bg-brand-soft">
      {external ? (
        // 피드 썸네일 호스트는 고정되어 있지 않다.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={externalImage}
          src={src}
          alt={alt || ""}
          referrerPolicy={referrerPolicy}
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <Image
          fill
          src={src}
          alt={alt || ""}
          sizes="112px"
          className="object-cover"
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
}
