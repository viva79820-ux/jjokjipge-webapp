import type { ReactNode } from "react";
import { ClassDetailFrame } from "@/components/classes/detail-frame";
import { ClassDetailHeader } from "@/components/classes/detail-header";

export function ClassDetailShell({ children }: { children: ReactNode }) {
  return (
    <ClassDetailFrame>
      <article className="-mx-4 -mt-6 min-w-0 wrap-anywhere @3xl/app:-mx-6">
        <ClassDetailHeader />
        {children}
      </article>
    </ClassDetailFrame>
  );
}
