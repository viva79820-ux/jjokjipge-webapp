import { progressSaveIntervalMs, resumePosition } from "@/lib/lectures/resume";

export const filePlaybackErrorMessage =
  "영상을 불러오지 못했어요. 새로고침해 주세요.";

export { progressSaveIntervalMs };

export function createProgressWriter(input: {
  signedIn: boolean;
  lessonId: string;
  saveRemote: (lessonId: string, seconds: number) => void;
  saveGuest: (lessonId: string, seconds: number) => void;
}) {
  let lastSaved: number | null = null;
  return (seconds: number | null) => {
    if (seconds == null) return;
    const position = Math.floor(seconds);
    if (!Number.isInteger(position) || position < 0 || position === lastSaved) {
      return;
    }
    lastSaved = position;
    if (input.signedIn) {
      input.saveRemote(input.lessonId, position);
      return;
    }
    input.saveGuest(input.lessonId, position);
  };
}

export function watchPlaybackProgress(input: {
  readSeconds: () => number | null;
  persist: (seconds: number | null) => void;
  intervalMs: number;
  setInterval: (callback: () => void, ms: number) => number;
  clearInterval: (id: number) => void;
  addWindow: (type: string, listener: () => void) => void;
  removeWindow: (type: string, listener: () => void) => void;
  addDocument: (type: string, listener: () => void) => void;
  removeDocument: (type: string, listener: () => void) => void;
  visibility: () => string;
}) {
  const onLeave = () => input.persist(input.readSeconds());
  const onHide = () => {
    if (input.visibility() === "hidden") input.persist(input.readSeconds());
  };
  const timer = input.setInterval(
    () => input.persist(input.readSeconds()),
    input.intervalMs,
  );
  input.addWindow("pagehide", onLeave);
  input.addDocument("visibilitychange", onHide);
  return () => {
    input.clearInterval(timer);
    input.removeWindow("pagehide", onLeave);
    input.removeDocument("visibilitychange", onHide);
    input.persist(input.readSeconds());
  };
}

export type FilePlaybackVideo = {
  duration: number;
  currentTime: number;
  readyState?: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

export function seekFilePlayback(
  video: { duration: number; currentTime: number },
  savedSeconds: number | null,
  knownDuration: number | null,
) {
  const duration =
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : knownDuration;
  const start = resumePosition(savedSeconds, duration);
  if (start > 0) video.currentTime = start;
  return start;
}

export function bindFileLesson(input: {
  video: FilePlaybackVideo;
  savedSeconds: number | null;
  knownDuration: number | null;
  persist: (seconds: number | null) => void;
  onError: () => void;
  intervalMs: number;
  setInterval: (callback: () => void, ms: number) => number;
  clearInterval: (id: number) => void;
  addWindow: (type: string, listener: () => void) => void;
  removeWindow: (type: string, listener: () => void) => void;
  addDocument: (type: string, listener: () => void) => void;
  removeDocument: (type: string, listener: () => void) => void;
  visibility: () => string;
}) {
  let latest: number | null = null;
  const seek = () => {
    seekFilePlayback(input.video, input.savedSeconds, input.knownDuration);
  };
  const onTime = () => {
    latest = input.video.currentTime;
  };
  const onPause = () => input.persist(latest);
  const onError = () => input.onError();
  input.video.addEventListener("loadedmetadata", seek);
  input.video.addEventListener("timeupdate", onTime);
  input.video.addEventListener("pause", onPause);
  input.video.addEventListener("error", onError);
  if ((input.video.readyState ?? 0) >= 1) seek();
  const stopWatch = watchPlaybackProgress({
    readSeconds: () => latest,
    persist: input.persist,
    intervalMs: input.intervalMs,
    setInterval: input.setInterval,
    clearInterval: input.clearInterval,
    addWindow: input.addWindow,
    removeWindow: input.removeWindow,
    addDocument: input.addDocument,
    removeDocument: input.removeDocument,
    visibility: input.visibility,
  });
  return () => {
    input.video.removeEventListener("loadedmetadata", seek);
    input.video.removeEventListener("timeupdate", onTime);
    input.video.removeEventListener("pause", onPause);
    input.video.removeEventListener("error", onError);
    stopWatch();
  };
}
