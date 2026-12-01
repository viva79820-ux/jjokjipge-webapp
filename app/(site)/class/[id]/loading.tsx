import { ClassDetailBodySkeleton } from "@/components/classes/detail-skeleton";
import { ClassDetailShell } from "@/components/classes/detail-shell";

export default function Loading() {
  return (
    <ClassDetailShell>
      <ClassDetailBodySkeleton />
    </ClassDetailShell>
  );
}
