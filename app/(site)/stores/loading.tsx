import {
  StoreListSkeleton,
  StorePageFrame,
} from "@/components/store/list-skeleton";

export default function Loading() {
  return (
    <StorePageFrame>
      <StoreListSkeleton />
    </StorePageFrame>
  );
}
