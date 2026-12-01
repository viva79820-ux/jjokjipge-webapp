"use client";

import { useEffect, useRef, useState } from "react";
import { saveLectureProgress } from "@/lib/lectures/progress-action";
import {
  browserStorage,
  readGuestProgress,
  resumePosition,
  writeGuestProgress,
  type LessonPlayback,
} from "@/lib/lectures/resume";
import {
  bindFileLesson,
  createProgressWriter,
  filePlaybackErrorMessage,
  progressSaveIntervalMs,
  watchPlaybackProgress,
} from "./playback-progress";

// Bunny Stream player.js
// https://bunny.net/docs/stream/playback-api
const playerScriptUrl =
  "https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js";

type BunnyPlayer = {
  on(event: "ready", callback: () => void): void;
  on(
    event: "timeupdate",
    callback: (data: { seconds?: number; duration?: number }) => void,
  ): void;
  on(event: "pause", callback: () => void): void;
  off(event: string): void;
  getDuration(callback: (seconds: number) => void): void;
  setCurrentTime(seconds: number): void;
};

declare global {
  interface Window {
    playerjs?: {
      Player: new (iframe: HTMLIFrameElement) => BunnyPlayer;
    };
  }
}

export type LecturePlayerLesson = {
  id: string;
  title: string;
  durationSeconds: number | null;
  playback: LessonPlayback | null;
};

let playerScript: Promise<void> | null = null;

function loadBunnyPlayerScript() {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.playerjs?.Player) return Promise.resolve();
  if (!playerScript) {
    playerScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = playerScriptUrl;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        playerScript = null;
        reject(new Error("player.js"));
      };
      document.head.append(script);
    });
  }
  return playerScript;
}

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

function browserProgressWatch(
  readSeconds: () => number | null,
  persist: (seconds: number | null) => void,
) {
  return watchPlaybackProgress({
    readSeconds,
    persist,
    intervalMs: progressSaveIntervalMs,
    setInterval: (callback, ms) => window.setInterval(callback, ms),
    clearInterval: (id) => window.clearInterval(id),
    addWindow: (type, listener) => window.addEventListener(type, listener),
    removeWindow: (type, listener) =>
      window.removeEventListener(type, listener),
    addDocument: (type, listener) => document.addEventListener(type, listener),
    removeDocument: (type, listener) =>
      document.removeEventListener(type, listener),
    visibility: () => document.visibilityState,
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
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const positionsRef = useRef(positions);

  useEffect(() => {
    positionsRef.current = positions;
    if (!current || current.playback?.kind !== "embed") return;
    const iframe = iframeRef.current;
    if (!iframe) return;
    const lessonId = current.id;
    const durationSeconds = current.durationSeconds;
    let stopped = false;
    let player: BunnyPlayer | null = null;
    let latest: number | null = null;
    const persist = progressWriter(signedIn, lessonId);
    let stopWatch = () => {};
    const connect = () => {
      if (stopped || !window.playerjs?.Player || !iframeRef.current) return;
      player = new window.playerjs.Player(iframeRef.current);
      player.on("ready", () => {
        const seek = (duration: number | null) => {
          if (stopped) return;
          const start = resumePosition(
            savedSeconds(signedIn, lessonId, positionsRef.current),
            duration,
          );
          if (start > 0) player?.setCurrentTime(start);
        };
        try {
          player?.getDuration((duration) => {
            seek(
              typeof duration === "number" && duration > 0
                ? duration
                : durationSeconds,
            );
          });
        } catch {
          seek(durationSeconds);
        }
      });
      player.on("timeupdate", (data) => {
        if (typeof data?.seconds === "number") latest = data.seconds;
      });
      player.on("pause", () => persist(latest));
      stopWatch = browserProgressWatch(() => latest, persist);
    };

    loadBunnyPlayerScript()
      .then(connect)
      .catch(() => undefined);

    return () => {
      stopWatch();
      stopped = true;
      player?.off("ready");
      player?.off("timeupdate");
      player?.off("pause");
    };
  }, [current, positions, signedIn]);

  if (!current) return null;
  const playback = current.playback;
  const saved = savedSeconds(signedIn, current.id, positions);

  return (
    <div className="space-y-3">
      <p className="text-subtitle font-bold wrap-anywhere">{current.title}</p>
      {playback?.kind === "embed" ? (
        <div className="relative aspect-video w-full overflow-hidden rounded-card border border-border bg-brand-soft">
          <iframe
            ref={iframeRef}
            key={current.id}
            src={playback.url}
            title={current.title}
            className="absolute inset-0 h-full w-full border-0"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      ) : playback?.kind === "file" ? (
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
