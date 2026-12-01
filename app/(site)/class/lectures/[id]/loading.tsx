import { LectureDetailFrame } from "@/components/lectures/detail-frame";
import { LectureDetailSkeleton } from "@/components/lectures/detail-skeleton";

export default function Loading() {
  return (
    <LectureDetailFrame>
      <LectureDetailSkeleton />
    </LectureDetailFrame>
  );
}
