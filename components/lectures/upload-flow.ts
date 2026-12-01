import { lessonTitleError } from "@/lib/lectures/video/limits";
import {
  bunnyVideoMessage,
  lessonFileProblem,
  lessonMimeType,
  railwayOnlyMessage,
} from "./lesson-view";

export type UploadAuthorization = {
  videoId: string;
  endpoint: string;
  signature: string;
  expireUnix: number;
  libraryId: string;
  metadata: { filetype: string; title: string };
  method?: "tus" | "presigned-put";
  expiresInSeconds?: number;
};

export const durationUnreadableMessage =
  "영상 길이를 읽지 못했어요. 다른 mp4 파일로 올려 주세요.";

export const uploadRetryMessage =
  "영상을 올리지 못했어요. 이어서 올리기를 다시 시도해 주세요.";

const maxDurationSeconds = 24 * 60 * 60;

export type FlowResult = {
  state: "saved" | "rejected" | "unknown" | "partial" | "stopped";
  message: string;
  lessonId?: string;
  upload?: UploadAuthorization;
  status?: string;
  encodeProgress?: number | null;
  durationSeconds?: number | null;
  remaining?: string[];
};

export type LessonFile = { name: string; type: string; size: number };

export function isMockUpload(endpoint: string) {
  return endpoint.startsWith("mock:");
}

export async function prepareLessonUpload(input: {
  lectureId: string;
  title: string;
  file: LessonFile;
  railway?: boolean;
  createLesson: (body: {
    lectureId: string;
    title: string;
    mimeType: string;
    sizeBytes: number;
  }) => Promise<FlowResult>;
}): Promise<FlowResult & { kind?: "mock" | "remote" }> {
  const titleError = lessonTitleError(input.title);
  if (titleError) return { state: "rejected", message: titleError };
  const fileError = lessonFileProblem(input.file, { railway: input.railway });
  if (fileError) return { state: "rejected", message: fileError };
  const mimeType = lessonMimeType(input.file, { railway: input.railway });
  if (!mimeType) {
    return {
      state: "rejected",
      message: input.railway ? railwayOnlyMessage : bunnyVideoMessage,
    };
  }
  const created = await input.createLesson({
    lectureId: input.lectureId,
    title: input.title,
    mimeType,
    sizeBytes: input.file.size,
  });
  if (created.state !== "saved" || !created.upload || !created.lessonId) {
    return created;
  }
  return {
    ...created,
    kind: isMockUpload(created.upload.endpoint) ? "mock" : "remote",
  };
}

export async function prepareLessonResume(input: {
  lessonId: string;
  file: LessonFile;
  railway?: boolean;
  resign: (body: {
    lessonId: string;
    mimeType: string;
    sizeBytes: number;
  }) => Promise<FlowResult>;
}): Promise<FlowResult & { kind?: "mock" | "remote" }> {
  const fileError = lessonFileProblem(input.file, { railway: input.railway });
  if (fileError) return { state: "rejected", message: fileError };
  const mimeType = lessonMimeType(input.file, { railway: input.railway });
  if (!mimeType) {
    return {
      state: "rejected",
      message: input.railway ? railwayOnlyMessage : bunnyVideoMessage,
    };
  }
  const signed = await input.resign({
    lessonId: input.lessonId,
    mimeType,
    sizeBytes: input.file.size,
  });
  if (signed.state !== "saved" || !signed.upload) return signed;
  return {
    ...signed,
    kind: isMockUpload(signed.upload.endpoint) ? "mock" : "remote",
  };
}

// 모형은 네트워크 요청 없이 진행률만 올리고, 끝나면 호출한 쪽이 새로고침한다.
export async function runMockUpload(input: {
  onProgress: (percent: number) => void;
  isPaused: () => boolean;
  isStopped: () => boolean;
  wait?: (ms: number) => Promise<void>;
  stepMs?: number;
}): Promise<"done" | "stopped"> {
  const wait =
    input.wait ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const stepMs = input.stepMs ?? 200;
  let percent = 0;
  while (percent < 100) {
    if (input.isStopped()) return "stopped";
    await wait(stepMs);
    if (input.isStopped()) return "stopped";
    if (input.isPaused()) continue;
    percent = Math.min(100, percent + 10);
    input.onProgress(percent);
  }
  return "done";
}

export async function finishMockUpload(input: {
  lessonId: string;
  run: () => Promise<"done" | "stopped">;
  refresh: (lessonId: string) => Promise<FlowResult>;
}) {
  const outcome = await input.run();
  if (outcome === "stopped") {
    return { state: "stopped" as const, message: "" };
  }
  return input.refresh(input.lessonId);
}

export function secondsFromVideoDuration(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const seconds = Math.round(duration);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null;
  if (seconds > maxDurationSeconds) return null;
  return seconds;
}

type DurationHandler = ((event: Event) => void) | null;

type DurationProbe = {
  preload: string;
  src: string;
  duration: number;
  onloadedmetadata: DurationHandler;
  onerror: DurationHandler;
  remove?(): void;
};

export function readVideoDuration(
  file: Blob,
  hooks?: {
    createUrl?: (blob: Blob) => string;
    revokeUrl?: (url: string) => void;
    createVideo?: () => DurationProbe;
    timeoutMs?: number;
  },
): Promise<number | null> {
  const createUrl =
    hooks?.createUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl =
    hooks?.revokeUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const video = hooks?.createVideo?.() ?? openDurationVideo();
  const timeoutMs = hooks?.timeoutMs ?? 15_000;
  return new Promise((resolve) => {
    const url = createUrl(file);
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.remove?.();
      revokeUrl(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      finish(secondsFromVideoDuration(video.duration));
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

function openDurationVideo(): DurationProbe {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("aria-hidden", "true");
  video.style.position = "fixed";
  video.style.width = "1px";
  video.style.height = "1px";
  video.style.left = "0";
  video.style.top = "0";
  video.style.opacity = "0";
  video.style.pointerEvents = "none";
  document.body.append(video);
  return video;
}

type PutProgress = {
  lengthComputable: boolean;
  loaded: number;
  total: number;
};

type PutRequest = {
  status: number;
  upload: {
    onprogress: ((event: PutProgress) => void) | null;
  };
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body: Blob): void;
  abort(): void;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
};

export type PresignedPutResult = "done" | "failed" | "stopped";

function browserPutRequest(): PutRequest {
  const xhr = new XMLHttpRequest();
  const request: PutRequest = {
    get status() {
      return xhr.status;
    },
    upload: { onprogress: null },
    open(method, url) {
      xhr.open(method, url);
    },
    setRequestHeader(name, value) {
      xhr.setRequestHeader(name, value);
    },
    send(body) {
      xhr.send(body);
    },
    abort() {
      xhr.abort();
    },
    onload: null,
    onerror: null,
    onabort: null,
  };
  xhr.upload.onprogress = (event) => {
    request.upload.onprogress?.({
      lengthComputable: event.lengthComputable,
      loaded: event.loaded,
      total: event.total,
    });
  };
  xhr.onload = () => {
    request.onload?.();
  };
  xhr.onerror = () => {
    request.onerror?.();
  };
  xhr.onabort = () => {
    request.onabort?.();
  };
  return request;
}

export function putPresignedFile(input: {
  url: string;
  file: Blob;
  contentType: string;
  onProgress: (percent: number) => void;
  isStopped: () => boolean;
  onStart?: (control: { abort: () => void }) => void;
  createXhr?: () => PutRequest;
}): Promise<PresignedPutResult> {
  return new Promise((resolve) => {
    if (input.isStopped()) {
      resolve("stopped");
      return;
    }
    const xhr = input.createXhr?.() ?? browserPutRequest();
    let settled = false;
    const finish = (result: PresignedPutResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    xhr.open("PUT", input.url);
    xhr.setRequestHeader("Content-Type", input.contentType);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      const percent = Math.min(
        100,
        Math.floor((event.loaded / event.total) * 100),
      );
      input.onProgress(percent);
    };
    xhr.onload = () => {
      finish(xhr.status >= 200 && xhr.status < 300 ? "done" : "failed");
    };
    xhr.onerror = () => finish("failed");
    xhr.onabort = () => finish(input.isStopped() ? "stopped" : "failed");
    input.onStart?.({ abort: () => xhr.abort() });
    if (input.isStopped()) {
      xhr.abort();
      return;
    }
    xhr.send(input.file);
  });
}

export function isPresignedPut(upload: UploadAuthorization) {
  return upload.method === "presigned-put";
}

export async function runPresignedUpload(input: {
  lessonId: string;
  authorization: UploadAuthorization;
  file: Blob;
  durationSeconds: number | null;
  onProgress: (percent: number) => void;
  isStopped: () => boolean;
  onStart?: (control: { abort: () => void }) => void;
  put?: typeof putPresignedFile;
  complete: (body: {
    lessonId: string;
    durationSeconds: number;
  }) => Promise<FlowResult>;
}): Promise<FlowResult> {
  if (!isPresignedPut(input.authorization)) {
    return { state: "rejected", message: uploadRetryMessage };
  }
  if (input.durationSeconds == null || input.durationSeconds <= 0) {
    return { state: "rejected", message: durationUnreadableMessage };
  }
  if (input.authorization.metadata.filetype !== "video/mp4") {
    return { state: "rejected", message: railwayOnlyMessage };
  }
  const outcome = await (input.put ?? putPresignedFile)({
    url: input.authorization.endpoint,
    file: input.file,
    contentType: input.authorization.metadata.filetype,
    onProgress: input.onProgress,
    isStopped: input.isStopped,
    onStart: input.onStart,
  });
  if (input.isStopped() || outcome === "stopped") {
    return { state: "stopped", message: "" };
  }
  if (outcome !== "done") {
    return { state: "unknown", message: uploadRetryMessage };
  }
  return input.complete({
    lessonId: input.lessonId,
    durationSeconds: input.durationSeconds,
  });
}
