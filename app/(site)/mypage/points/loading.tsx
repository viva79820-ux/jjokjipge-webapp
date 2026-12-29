import { connection } from "next/server";
import { notFound } from "next/navigation";
import { isPointsEnabled } from "@/lib/points/feature";

export default async function Loading() {
  await connection();
  if (!isPointsEnabled()) notFound();
  return (
    <div className="min-w-0 px-4 py-6 @3xl/app:px-6">
      <section className="mx-auto w-full max-w-md min-w-0">
        <h1 className="text-display font-extrabold">포인트</h1>
        <div
          role="status"
          className="mt-5 space-y-3"
          data-point-page-skeleton=""
        >
          <p className="sr-only">포인트를 확인하고 있어요.</p>
          <div
            aria-hidden="true"
            className="h-36 rounded-card border border-border bg-surface-muted"
          />
          <div
            aria-hidden="true"
            className="h-20 rounded-card border border-border bg-surface-muted"
          />
        </div>
      </section>
    </div>
  );
}
