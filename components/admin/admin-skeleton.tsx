import "server-only";

import { navigation } from "next/cache";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";

const headingClass = {
  xl: "text-xl font-bold",
  title: "text-title font-bold",
  display: "text-display font-extrabold",
} as const;

type Heading = keyof typeof headingClass;

// Defer cookies and admin reads until a real navigation. The prefetched shell
// stays the fallback: title, filter slot, and empty rows.
export async function gateAdminPage() {
  await navigation();
  await connection();
  return requireAdmin();
}

export function AdminPageSkeleton({
  title,
  heading = "title",
  description,
  filter = false,
  rows = 4,
}: {
  title: string;
  heading?: Heading;
  description?: string;
  filter?: boolean;
  rows?: 3 | 4 | 5;
}) {
  return (
    <div className="min-w-0 space-y-4" aria-busy="true">
      <h1 className={headingClass[heading]}>{title}</h1>
      {description ? (
        <p className="text-caption text-muted">{description}</p>
      ) : null}
      {filter ? <FilterSlot /> : null}
      <ul className="space-y-3" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <li
            key={index}
            className="h-12 rounded-card border border-border bg-surface-muted"
          />
        ))}
      </ul>
      <p role="status" className="sr-only">
        {title} 화면을 준비하고 있습니다.
      </p>
    </div>
  );
}

function FilterSlot() {
  return (
    <div className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end">
      <div className="min-w-0 flex-1 space-y-1">
        <span className="text-sm text-muted">필터</span>
        <div
          className="min-h-11 rounded-input border border-border bg-surface-muted"
          aria-hidden="true"
        />
      </div>
      <div
        className="h-11 w-24 rounded-full bg-surface-muted"
        aria-hidden="true"
      />
    </div>
  );
}

export function AdminLoginSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <p role="status" className="text-caption text-muted">
        로그인 상태를 확인하고 있어요.
      </p>
      <div
        className="h-11 rounded-input border border-border bg-surface-muted"
        aria-hidden="true"
      />
      <div
        className="h-11 rounded-input border border-border bg-surface-muted"
        aria-hidden="true"
      />
      <div className="h-11 rounded-full bg-surface-muted" aria-hidden="true" />
    </div>
  );
}
