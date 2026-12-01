import {
  MyPageFrame,
  MyPageSkeleton,
} from "@/components/member-auth/mypage-skeleton";

export default function Loading() {
  return (
    <MyPageFrame>
      <MyPageSkeleton />
    </MyPageFrame>
  );
}
