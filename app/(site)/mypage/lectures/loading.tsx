import {
  LectureListSkeleton,
  LectureManageFrame,
} from "@/components/member-auth/mypage-skeleton";

export default function Loading() {
  return (
    <LectureManageFrame>
      <LectureListSkeleton />
    </LectureManageFrame>
  );
}
