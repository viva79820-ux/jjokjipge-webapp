"use client";

import { useEffect, useRef, useState } from "react";
import { saveLectureProgress } from "@/lib/lectures/progress-action";
import {
  browserStorage,
  readGuestProgress,
  writeGuestProgress,
  type LessonPlayback,
} from "@/lib/lectures/resume";
import {
  bindFileLesson,
  createProgressWriter,
  filePlaybackErrorMessage,
  progressSaveIntervalMs,
} from "./playback-progress";

export type LecturePlayerLesson = {
  id: string;
  title: string;
  durationSeconds: number | null;
  playback: LessonPlayback | null;
};

function savedSeconds(
  signedIn: boolean,
  lessonId: string,
  positions: Record<string, number>,
) {
  if (signedIn) return positions[lessonId] ?? null;
  return readGuestProgress(browserStorage(), lessonId);
}

function progressWriter(signedIn: boolean, lessonId: string) {
  return createProgressWriter({
    signedIn,
    lessonId,
    saveRemote: (id, seconds) => {
      void saveLectureProgress(id, seconds).catch(() => undefined);
    },
    saveGuest: (id, seconds) => {
      writeGuestProgress(browserStorage(), id, seconds);
    },
  });
}

function FileLessonVideo({
  lessonId,
  title,
  url,
  posterUrl,
  signedIn,
  durationSeconds,
  saved,
}: {
  lessonId: string;
  title: string;
  url: string;
  posterUrl: string | null;
  signedIn: boolean;
  durationSeconds: number | null;
  saved: number | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setFailed(false);
    return bindFileLesson({
      video,
      savedSeconds: saved,
      knownDuration: durationSeconds,
      persist: progressWriter(signedIn, lessonId),
      onError: () => setFailed(true),
      intervalMs: progressSaveIntervalMs,
      setInterval: (callback, ms) => window.setInterval(callback, ms),
      clearInterval: (id) => window.clearInterval(id),
      addWindow: (type, listener) => window.addEventListener(type, listener),
      removeWindow: (type, listener) =>
        window.removeEventListener(type, listener),
      addDocument: (type, listener) =>
        document.addEventListener(type, listener),
      removeDocument: (type, listener) =>
        document.removeEventListener(type, listener),
      visibility: () => document.visibilityState,
    });
  }, [durationSeconds, lessonId, saved, signedIn, url]);

  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-card border border-border bg-brand-soft">
        <video
          ref={videoRef}
          key={url}
          src={url}
          poster={posterUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          controlsList="nodownload"
          aria-label={title}
          className="absolute inset-0 h-full w-full bg-brand-soft"
        />
      </div>
      {failed ? (
        <p role="alert" className="text-body text-error">
          {filePlaybackErrorMessage}
        </p>
      ) : null}
    </div>
  );
}

export function LecturePlayer({
  lessons,
  signedIn,
  positions,
  posterUrl = null,
}: {
  lessons: LecturePlayerLesson[];
  signedIn: boolean;
  positions: Record<string, number>;
  posterUrl?: string | null;
}) {
  const [currentId, setCurrentId] = useState(lessons[0]?.id ?? "");
  const current =
    lessons.find((lesson) => lesson.id === currentId) ?? lessons[0];

  if (!current) return null;
  const playback = current.playback;
  const saved = savedSeconds(signedIn, current.id, positions);

  return (
    <div className="space-y-3">
      <p className="text-subtitle font-bold wrap-anywhere">{current.title}</p>
      {playback?.kind === "file" ? (
        <FileLessonVideo
          lessonId={current.id}
          title={current.title}
          url={playback.url}
          posterUrl={posterUrl}
          signedIn={signedIn}
          durationSeconds={current.durationSeconds}
          saved={saved}
        />
      ) : playback?.kind === "mock" ? (
        <div className="flex aspect-video w-full items-center justify-center rounded-card border border-border bg-brand-soft px-4">
          <p className="text-center text-body font-bold text-brand-deep">
            영상 미리보기(모형)
          </p>
        </div>
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-card border border-border bg-brand-soft px-4">
          <p className="text-center text-body text-muted">
            이 차시는 아직 재생할 수 없어요.
          </p>
        </div>
      )}
      <div className="space-y-3">
        <h2 className="text-title font-bold">차시</h2>
        <ul className="space-y-2">
          {lessons.map((lesson) => {
            const selected = lesson.id === current.id;
            return (
              <li key={lesson.id}>
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => setCurrentId(lesson.id)}
                  className={`flex min-h-11 w-full cursor-pointer items-center rounded-card border px-3 text-left text-body wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                    selected
                      ? "border-brand bg-brand-soft font-bold text-brand-deep"
                      : "border-border bg-surface font-semibold text-foreground"
                  }`}
                >
                  {lesson.title}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
