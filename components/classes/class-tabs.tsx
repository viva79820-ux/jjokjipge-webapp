"use client";

import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ClassListSkeleton } from "@/components/classes/list-skeleton";
import {
  classListUrl,
  publicFieldFilters,
  type ClassListType,
} from "@/lib/classes/rules";

const tabClass = (selected: boolean) =>
  `inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-full px-4.5 text-label font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:h-10 desk:min-h-10 desk:px-5 desk:text-[15px] ${selected ? "bg-brand text-on-brand" : "border border-brand bg-surface text-brand desk:border-0! desk:bg-transparent! desk:font-semibold desk:text-foreground"}`;

export function ClassBrowseNavView({
  type,
  field,
  typeKnown = true,
  fieldKnown = true,
}: {
  type: ClassListType;
  field: string;
  typeKnown?: boolean;
  fieldKnown?: boolean;
}) {
  const courseCurrent = typeKnown && type === "";
  const videoCurrent = typeKnown && type === "video";
  return (
    <div className="space-y-3 desk:contents desk:space-y-0!">
      <nav
        aria-label="클래스 종류"
        className="flex max-w-full gap-2 overflow-x-auto desk:col-start-2 desk:row-start-1 desk:w-max desk:gap-0 desk:self-end desk:justify-self-end desk:overflow-visible desk:rounded-full desk:border desk:border-border desk:bg-surface desk:p-1"
      >
        <Link
          href={classListUrl(false, 1, "", "", field, "")}
          aria-current={courseCurrent ? "page" : undefined}
          className={tabClass(courseCurrent)}
        >
          수강 과정
        </Link>
        <Link
          href={classListUrl(false, 1, "", "", field, "video")}
          aria-current={videoCurrent ? "page" : undefined}
          className={tabClass(videoCurrent)}
        >
          영상 강의
        </Link>
      </nav>
      <div
        role="group"
        aria-label="분야"
        className="flex max-w-full gap-2 overflow-x-auto desk:col-start-1 desk:row-start-2 desk:self-center desk:overflow-visible"
      >
        {publicFieldFilters.map((item) => {
          const selected = fieldKnown && field === item.value;
          return (
            <Button
              key={item.label}
              href={classListUrl(false, 1, "", "", item.value, type)}
              variant={selected ? "primary" : "secondary"}
              className={`shrink-0 desk:h-10! desk:min-h-10! desk:px-5 desk:text-[15px] desk:font-semibold! ${selected ? "" : "desk:border-border! desk:text-foreground!"}`}
            >
              {item.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export function ClassBrowseNav() {
  const params = useSearchParams();
  const rawType = params.get("type") ?? "";
  const rawField = params.get("field") ?? "";
  const type: ClassListType = rawType === "video" ? "video" : "";
  const field =
    rawField === "saju" || rawField === "tarot" || rawField === ""
      ? rawField
      : "";
  return (
    <ClassBrowseNavView
      type={type}
      field={field}
      typeKnown={rawType === "" || rawType === "video"}
      fieldKnown={rawField === field}
    />
  );
}

export function ClassListBoundary({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  return (
    <Suspense key={params.toString()} fallback={<ClassListSkeleton />}>
      {children}
    </Suspense>
  );
}
