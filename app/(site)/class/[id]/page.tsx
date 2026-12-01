import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ClassDetailBodySkeleton } from "@/components/classes/detail-skeleton";
import { ClassDetailShell } from "@/components/classes/detail-shell";
import { ClassDetailPage } from "@/components/classes/pages";
import { publicClassDetail } from "@/lib/classes/data";
import { siteConfig } from "@/lib/site-config";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const row = await publicClassDetail((await params).id);
  if (!row) notFound();
  return { title: `${row.title} | ${siteConfig.name}` };
}

export default function Page(props: { params: Promise<{ id: string }> }) {
  return (
    <ClassDetailShell>
      <Suspense fallback={<ClassDetailBodySkeleton />}>
        <ClassDetailPage {...props} />
      </Suspense>
    </ClassDetailShell>
  );
}
