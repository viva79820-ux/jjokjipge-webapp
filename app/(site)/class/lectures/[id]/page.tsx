import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { LectureDetailFrame } from "@/components/lectures/detail-frame";
import {
  LectureDetailSkeleton,
  LecturePlayerSkeleton,
} from "@/components/lectures/detail-skeleton";
import { LecturePlayer } from "@/components/lectures/player";
import {
  currentLessonProgress,
  publicLectureDetail,
  type PublicLectureDetail,
} from "@/lib/lectures/public";
import { fieldLabel } from "@/lib/lectures/rules";
import { siteConfig } from "@/lib/site-config";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const row = await publicLectureDetail((await params).id, {
    playback: false,
  });
  if (!row) notFound();
  return { title: `${row.title} | ${siteConfig.name}` };
}

async function LectureWithProgress({ row }: { row: PublicLectureDetail }) {
  const progress = await currentLessonProgress(
    row.lessons.map((lesson) => lesson.id),
  );
  return (
    <LecturePlayer
      lessons={row.lessons}
      signedIn={progress.signedIn}
      positions={progress.positions}
      posterUrl={row.thumbnailUrl}
    />
  );
}

async function LectureDetail({ params }: { params: Promise<{ id: string }> }) {
  const row = await publicLectureDetail((await params).id);
  if (!row) notFound();
  return (
    <div>
      <div className="space-y-2">
        <h1 className="text-display font-extrabold">{row.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-6 items-center rounded-full bg-brand px-2 text-fine font-bold text-on-brand">
            {fieldLabel(row.field)}
          </span>
          <span className="text-caption text-muted">{row.teacherName}</span>
          <span className="text-caption text-muted">조회 {row.viewCount}</span>
        </div>
      </div>
      <div className="mt-7">
        <Suspense fallback={<LecturePlayerSkeleton />}>
          <LectureWithProgress row={row} />
        </Suspense>
      </div>
      {row.description && (
        <p className="mt-7 text-body whitespace-pre-wrap text-foreground">
          {row.description}
        </p>
      )}
    </div>
  );
}

export default function Page(props: { params: Promise<{ id: string }> }) {
  return (
    <LectureDetailFrame>
      <Suspense fallback={<LectureDetailSkeleton />}>
        <LectureDetail {...props} />
      </Suspense>
    </LectureDetailFrame>
  );
}
