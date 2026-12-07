import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const emptyServerOnly = pathToFileURL(
  path.join(root, "node_modules/next/dist/compiled/server-only/empty.js"),
).href;

function watched(parentURL) {
  if (!parentURL) return false;
  const file = fileURLToPath(parentURL).replaceAll("\\", "/");
  return (
    file.includes("/lib/lectures/") ||
    file.includes("/components/lectures/") ||
    file.includes("/app/(site)/")
  );
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only" && watched(context.parentURL)) {
      return { url: emptyServerOnly, shortCircuit: true };
    }
    if (specifier.startsWith("@/") && watched(context.parentURL)) {
      const rel = specifier.slice(2);
      const withExt = path.extname(rel) ? rel : `${rel}.ts`;
      return {
        url: pathToFileURL(path.join(root, withExt)).href,
        shortCircuit: true,
      };
    }
    if (
      watched(context.parentURL) &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const read = (file) =>
  readFileSync(path.join(root, file), "utf8").replaceAll("\r\n", "\n");

const lessonId = "33333333-3333-4333-8333-333333333333";
const lectureId = "22222222-2222-4222-8222-222222222222";

const presigned = {
  videoId: "lectures/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.mp4",
  endpoint: "https://storage.example/signed-put",
  signature: "",
  expireUnix: 1700003600,
  libraryId: "lecture-bucket",
  metadata: { filetype: "video/mp4", title: "1강" },
  method: "presigned-put",
  expiresInSeconds: 3600,
};

function fakeVideo(duration, mode) {
  const video = {
    preload: "",
    duration,
    onloadedmetadata: null,
    onerror: null,
    set src(_value) {
      if (mode === "error") video.onerror?.();
      else video.onloadedmetadata?.();
    },
  };
  return video;
}

function fakeXhr(status, steps) {
  const xhr = {
    method: "",
    url: "",
    headers: {},
    body: null,
    status,
    upload: { onprogress: null },
    onload: null,
    onerror: null,
    onabort: null,
    open(method, url) {
      xhr.method = method;
      xhr.url = url;
    },
    setRequestHeader(name, value) {
      xhr.headers[name] = value;
    },
    send(body) {
      xhr.body = body;
      for (const step of steps) xhr.upload.onprogress?.(step);
      if (status === 0) xhr.onerror?.();
      else xhr.onload?.();
    },
    abort() {
      xhr.onabort?.();
    },
  };
  return xhr;
}

test("Railway 올리기는 mp4만 받고 presigned-put으로 진행률과 완료를 호출한다", async () => {
  const flow = await import("../components/lectures/upload-flow.ts");
  const view = await import("../components/lectures/lesson-view.ts");
  const manager = read("components/lectures/lesson-manager.tsx");
  const mp4 = { name: "lesson.mp4", type: "video/mp4", size: 400 };
  const mov = { name: "clip.mov", type: "video/quicktime", size: 400 };
  const creates = [];

  const blocked = await flow.prepareLessonUpload({
    lectureId,
    title: "1강",
    file: mov,
    railway: true,
    createLesson: async (body) => {
      creates.push(body);
      return { state: "saved", message: "no" };
    },
  });
  assert.equal(blocked.state, "rejected");
  assert.equal(blocked.message, "영상은 mp4만 올릴 수 있어요.");
  assert.equal(creates.length, 0);
  assert.equal(view.lessonMimeType(mov, { railway: true }), null);
  assert.equal(view.lessonMimeType(mov), "video/quicktime");
  assert.equal(view.lessonAccept(false).includes("video/quicktime"), true);
  assert.equal(view.lessonAccept(true), "video/mp4,.mp4");
  assert.equal(
    view.railwayUploadHint,
    "mp4 파일만 올릴 수 있어요. 아이폰 설정 → 카메라 → 포맷의 '높은 호환성'은 H.264 녹화 설정이에요. MOV 파일은 MP4로 내보낸 뒤 올려 주세요.",
  );

  const movUpload = await flow.prepareLessonUpload({
    lectureId,
    title: "1강",
    file: mov,
    createLesson: async (body) => {
      creates.push(body);
      return {
        state: "saved",
        message: "차시를 만들었어요.",
        lessonId,
        upload: { ...presigned, method: undefined, endpoint: "mock://upload" },
      };
    },
  });
  assert.equal(movUpload.kind, "mock");
  assert.equal(creates[0].mimeType, "video/quicktime");

  const progress = [];
  const completed = [];
  let opened = null;
  const uploaded = await flow.runPresignedUpload({
    lessonId,
    authorization: presigned,
    file: new Blob(["1234"]),
    durationSeconds: 95,
    onProgress: (percent) => progress.push(percent),
    isStopped: () => false,
    onStart: (control) => {
      opened = control;
    },
    put: (input) =>
      flow.putPresignedFile({
        ...input,
        createXhr: () =>
          fakeXhr(200, [
            { lengthComputable: false, loaded: 1, total: 4 },
            { lengthComputable: true, loaded: 1, total: 4 },
            { lengthComputable: true, loaded: 4, total: 4 },
          ]),
      }),
    complete: async (body) => {
      completed.push(body);
      return {
        state: "saved",
        message: "영상을 확인했어요.",
        status: "ready",
        durationSeconds: body.durationSeconds,
        storageBytes: 4,
      };
    },
  });
  assert.deepEqual(progress, [25, 100]);
  assert.equal(opened == null, false);
  assert.equal(uploaded.state, "saved");
  assert.equal(uploaded.status, "ready");
  assert.deepEqual(completed, [{ lessonId, durationSeconds: 95 }]);

  const headerCheck = [];
  await flow.putPresignedFile({
    url: presigned.endpoint,
    file: new Blob(["mp4"]),
    contentType: "video/mp4",
    onProgress() {},
    isStopped: () => false,
    createXhr: () => {
      const xhr = fakeXhr(200, []);
      const send = xhr.send;
      xhr.send = (body) => {
        headerCheck.push({
          method: xhr.method,
          url: xhr.url,
          type: xhr.headers["Content-Type"],
          body,
        });
        send(body);
      };
      return xhr;
    },
  });
  assert.equal(headerCheck[0].method, "PUT");
  assert.equal(headerCheck[0].url, presigned.endpoint);
  assert.equal(headerCheck[0].type, "video/mp4");

  const unread = await flow.readVideoDuration(new Blob(["bad"]), {
    createUrl: () => "blob:fixture",
    revokeUrl() {},
    createVideo: () => fakeVideo(Number.NaN, "error"),
  });
  assert.equal(unread, null);
  const zero = await flow.readVideoDuration(new Blob(["zero"]), {
    createUrl: () => "blob:fixture",
    revokeUrl() {},
    createVideo: () => fakeVideo(0, "ok"),
  });
  assert.equal(zero, null);
  const seconds = await flow.readVideoDuration(new Blob(["ok"]), {
    createUrl: () => "blob:fixture",
    revokeUrl() {},
    createVideo: () => fakeVideo(90.4, "ok"),
  });
  assert.equal(seconds, 90);

  const puts = [];
  const blockedPut = await flow.runPresignedUpload({
    lessonId,
    authorization: presigned,
    file: new Blob(["1234"]),
    durationSeconds: null,
    onProgress() {},
    isStopped: () => false,
    put: async (input) => {
      puts.push(input);
      return "done";
    },
    complete: async () => {
      throw new Error("완료를 호출하면 안 됩니다.");
    },
  });
  assert.equal(blockedPut.state, "rejected");
  assert.equal(blockedPut.message, flow.durationUnreadableMessage);
  assert.equal(puts.length, 0);

  const failed = await flow.runPresignedUpload({
    lessonId,
    authorization: presigned,
    file: new Blob(["1234"]),
    durationSeconds: 12,
    onProgress() {},
    isStopped: () => false,
    put: (input) =>
      flow.putPresignedFile({
        ...input,
        createXhr: () => fakeXhr(403, []),
      }),
    complete: async () => {
      throw new Error("실패 뒤에 완료를 호출하면 안 됩니다.");
    },
  });
  assert.equal(failed.state, "unknown");
  assert.equal(failed.message, flow.uploadRetryMessage);

  const resigned = [];
  const again = await flow.prepareLessonResume({
    lessonId,
    file: mp4,
    railway: true,
    resign: async (body) => {
      resigned.push(body);
      return {
        state: "saved",
        message: "업로드 서명을 다시 만들었어요.",
        upload: {
          ...presigned,
          endpoint: "https://storage.example/signed-again",
        },
      };
    },
  });
  assert.equal(resigned[0].mimeType, "video/mp4");
  assert.equal(again.upload.method, "presigned-put");
  const retried = await flow.runPresignedUpload({
    lessonId,
    authorization: again.upload,
    file: new Blob(["1234"]),
    durationSeconds: 12,
    onProgress: (percent) => progress.push(percent),
    isStopped: () => false,
    put: (input) =>
      flow.putPresignedFile({
        ...input,
        createXhr: () =>
          fakeXhr(200, [{ lengthComputable: true, loaded: 4, total: 4 }]),
      }),
    complete: async (body) => ({
      state: "saved",
      message: "영상을 확인했어요.",
      status: "ready",
      durationSeconds: body.durationSeconds,
    }),
  });
  assert.equal(retried.status, "ready");
  assert.equal(retried.durationSeconds, 12);

  const uploadFn = manager.slice(manager.indexOf("async function onUpload"));
  const uploadBody = uploadFn.slice(
    0,
    uploadFn.indexOf("async function resume"),
  );
  assert.equal(
    uploadBody.indexOf("readDurationOrStop") <
      uploadBody.indexOf("prepareLessonUpload"),
    true,
  );
  assert.equal(
    manager.indexOf("readVideoDuration") <
      manager.indexOf("async function onUpload"),
    true,
  );
  assert.equal(manager.includes("completeLessonUpload"), true);
  assert.equal(manager.includes("runPresignedUpload"), true);
  assert.equal(manager.includes("beforeunload"), true);
  assert.equal(manager.includes("railwayUploadHint"), true);
  assert.equal(
    manager.includes(
      "startPut(lessonId, chosen, prepared.upload, durationSeconds)",
    ),
    true,
  );
  assert.equal(manager.includes('transport: "put"'), true);
  assert.equal(
    manager.includes("영상은 mp4 또는 mov만 올릴 수 있어요."),
    false,
  );
});

test("파일 재생은 이어 보기 위치로 옮기고 기존 주기로 저장한다", async () => {
  const playback = await import("../components/lectures/playback-progress.ts");
  const player = read("components/lectures/player.tsx");
  const page = read("app/(site)/class/lectures/[id]/page.tsx");
  const saved = [];
  const writer = playback.createProgressWriter({
    signedIn: true,
    lessonId,
    saveRemote: (id, seconds) => saved.push([id, seconds]),
    saveGuest: () => {
      throw new Error("손님 저장을 호출하면 안 됩니다.");
    },
  });
  writer(15.9);
  writer(15.2);
  assert.deepEqual(saved, [[lessonId, 15]]);

  const listeners = new Map();
  const video = {
    duration: 120,
    currentTime: 0,
    readyState: 0,
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
  };
  let interval = null;
  const windowListeners = new Map();
  const documentListeners = new Map();
  let visibility = "visible";
  const stop = playback.bindFileLesson({
    video,
    savedSeconds: 40,
    knownDuration: 120,
    persist: writer,
    onError() {
      saved.push("error");
    },
    intervalMs: playback.progressSaveIntervalMs,
    setInterval: (callback, ms) => {
      interval = { callback, ms };
      return 1;
    },
    clearInterval() {},
    addWindow: (type, listener) => windowListeners.set(type, listener),
    removeWindow: (type) => windowListeners.delete(type),
    addDocument: (type, listener) => documentListeners.set(type, listener),
    removeDocument: (type) => documentListeners.delete(type),
    visibility: () => visibility,
  });
  assert.equal(interval.ms, 5000);
  listeners.get("loadedmetadata")();
  assert.equal(video.currentTime, 40);
  video.currentTime = 48.8;
  listeners.get("timeupdate")();
  interval.callback();
  assert.deepEqual(saved.at(-1), [lessonId, 48]);
  visibility = "hidden";
  documentListeners.get("visibilitychange")();
  assert.deepEqual(saved.at(-1), [lessonId, 48]);
  video.currentTime = 52;
  listeners.get("timeupdate")();
  listeners.get("pause")();
  assert.deepEqual(saved.at(-1), [lessonId, 52]);
  windowListeners.get("pagehide")();
  listeners.get("error")();
  assert.equal(saved.at(-1), "error");
  stop();

  const nearEnd = { duration: 60, currentTime: 0 };
  assert.equal(playback.seekFilePlayback(nearEnd, 55, 60), 0);
  assert.equal(nearEnd.currentTime, 0);
  const ready = { duration: 80, currentTime: 0, readyState: 1 };
  const readyListeners = new Map();
  ready.addEventListener = (type, listener) =>
    readyListeners.set(type, listener);
  ready.removeEventListener = () => {};
  playback.bindFileLesson({
    video: ready,
    savedSeconds: 20,
    knownDuration: null,
    persist: () => {},
    onError() {},
    intervalMs: playback.progressSaveIntervalMs,
    setInterval: () => 2,
    clearInterval() {},
    addWindow() {},
    removeWindow() {},
    addDocument() {},
    removeDocument() {},
    visibility: () => "visible",
  })();
  assert.equal(ready.currentTime, 20);

  assert.match(player, /controlsList="nodownload"/);
  assert.match(player, /playsInline/);
  assert.match(player, /preload="metadata"/);
  assert.match(player, /controls/);
  assert.match(player, /poster=\{posterUrl/);
  assert.match(player, /bindFileLesson/);
  assert.match(player, /filePlaybackErrorMessage/);
  assert.match(player, /kind === "file"/);
  assert.equal(
    playback.filePlaybackErrorMessage,
    "영상을 불러오지 못했어요. 새로고침해 주세요.",
  );
  assert.match(page, /posterUrl=\{row\.thumbnailUrl\}/);
  assert.match(player, /<video/);
});
