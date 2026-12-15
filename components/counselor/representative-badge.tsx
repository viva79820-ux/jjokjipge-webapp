import { Badge } from "@/components/ui/badge";
import { siteConfig } from "@/lib/site-config";

export function RepresentativeBadge({
  counselorId,
  tone,
  className = "",
}: {
  counselorId: string;
  tone: "brand" | "halo";
  className?: string;
}) {
  if (counselorId !== siteConfig.representativeCounselorId) return null;
  return (
    <Badge
      tone={tone}
      className={`shrink-0 whitespace-nowrap${className ? ` ${className}` : ""}`}
    >
      대표
    </Badge>
  );
}
