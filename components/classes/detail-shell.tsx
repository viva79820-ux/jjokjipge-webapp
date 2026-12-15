import type { ReactNode } from "react";
import { ClassDetailFrame } from "@/components/classes/detail-frame";
import { ClassDetailHeader } from "@/components/classes/detail-header";

export function ClassDetailShell({ children }: { children: ReactNode }) {
  return (
    <ClassDetailFrame>
      <article className="-mx-4 -mt-6 min-w-0 wrap-anywhere @3xl/app:-mx-6 desk:mx-auto! desk:mt-0! desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-6 desk:pb-16">
        <ClassDetailHeader />
        {children}
      </article>
    </ClassDetailFrame>
  );
}
