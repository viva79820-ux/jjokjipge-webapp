"use client";

import { useState } from "react";
import Image from "next/image";
import { PhotoPlaceholder } from "./photo-placeholder";

export function CounselorPhoto({
  src,
  alt,
  sizes,
  eager = false,
  className = "",
  imageClassName = "object-contain",
}: {
  src: string | null;
  alt: string;
  sizes: string;
  eager?: boolean;
  className?: string;
  imageClassName?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src)
    return <PhotoPlaceholder className={className} />;
  return (
    <div
      className={`relative overflow-hidden bg-surface-muted ${className}`}
      data-counselor-photo-frame
    >
      <Image
        fill
        src={src}
        alt={alt}
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        quality={90}
        className={imageClassName}
        data-counselor-photo
        onError={() => setFailedSrc(src)}
      />
    </div>
  );
}
