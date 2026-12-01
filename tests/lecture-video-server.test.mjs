import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const emptyServerOnly = pathToFileURL(
  path.join(root, "node_modules/next/dist/compiled/server-only/empty.js"),
).href;

function lectureParent(parentURL) {
  if (!parentURL) return false;
  const file = fileURLToPath(parentURL).replaceAll("\\", "/");
  return file.includes("/lib/lectures/") || file.includes("/app/api/lectures/");
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only" && lectureParent(context.parentURL)) {
      return { url: emptyServerOnly, shortCircuit: true };
    }
    if (specifier === "next/cache" && lectureParent(context.parentURL)) {
      return {
        url: pathToFileURL(path.join(root, "tests/next-cache-stub.mjs")).href,
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/") && lectureParent(context.parentURL)) {
      const rel = specifier.slice(2);
      const withExt = path.extname(rel) ? rel : `${rel}.ts`;
      return {
        url: pathToFileURL(path.join(root, withExt)).href,
        shortCircuit: true,
      };
    }
    if (
      lectureParent(context.parentURL) &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const teacherId = "11111111-1111-4111-8111-111111111111";
const lectureId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";
const thumbnailPath = `lectures/${teacherId}/44444444-4444-4444-8444-444444444444.jpg`;

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

function lessonRow(overrides = {}) {
  return {
    id: lessonId,
    lectureId,
    teacherId,
    title: "1강",
    sortOrder: 0,
    provider: "mock",
    providerVideoId: "video-1",
    status: "created",
    lastEventAt: null,
    ...overrides,
  };
}

function harness(overrides = {}) {
  const calls = [];
  const deps = {
    async actor() {
      return { id: teacherId };
    },
    async teacher() {
      return true;
    },
    async consent() {
      return true;
    },
    async lecture() {
      calls.push("lecture");
      return { id: lectureId, teacherId, thumbnailPath: null };
    },
    async lesson() {
      calls.push("lesson");
      return lessonRow();
    },
    async lessons() {
      calls.push("lessons");
      return [];
    },
    async insertLesson(row) {
      calls.push(["insert", row]);
      return { id: lessonId };
    },
    async updateServerFields(id, userId, patch) {
      calls.push(["server", id, userId, patch]);
      return true;
    },
    async updateTitleOrder(id, userId, patch) {
      calls.push(["title", id, userId, patch]);
      return true;
    },
    async deleteLesson() {
      calls.push("delete-lesson");
      return true;
    },
    async deleteLessons() {
      calls.push("delete-lessons");
      return true;
    },
    async deleteLecture() {
      calls.push("delete-lecture");
      return true;
    },
    async removeThumbnail() {
      calls.push("thumbnail");
      return true;
    },
    store: {
      async createVideo(input) {
        calls.push(["create", input]);
        return { videoId: "video-1" };
      },
      async issueUpload(input) {
        calls.push(["sign", input]);
        return {
          videoId: input.videoId,
          endpoint: "https://storage.example/upload",
          signature: "signed",
          expireUnix: 1700000000,
          libraryId: "lib-1",
          metadata: { filetype: "video/mp4", title: "" },
          apiKey: "should-not-leak",
        };
      },
      async getStatus(videoId) {
        calls.push(["status", videoId]);
        return {
          status: "processing",
          encodeProgress: 40,
          durationSeconds: 12,
          storageBytes: 99,
        };
      },
      async deleteVideo(videoId) {
        calls.push(["delete-video", videoId]);
      },
      async getPlayback() {
        return null;
      },
      async getStorageUsage() {
        return { usedBytes: 0 };
      },
    },
    provider: "mock",
    ...overrides,
  };
  return { calls, deps };
}

test("모형은 네트워크 없이 created에서 ready와 failed로 바뀐다", async () => {
  const { createMockLectureVideoStore } =
    await import("../lib/lectures/video/mock.ts");
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error("fetch");
  };
  try {
    const handle = createMockLectureVideoStore();
    const created = await handle.store.createVideo({ title: "1강" });
    assert.equal(handle.status(created.videoId), "created");
    assert.equal(await handle.store.getPlayback(created.videoId), null);
    assert.equal(handle.advance(created.videoId), "uploading");
    assert.equal(handle.advance(created.videoId), "processing");
    assert.equal(handle.advance(created.videoId), "ready");
    assert.equal(handle.advance(created.videoId), "ready");
    const playback = await handle.store.getPlayback(created.videoId);
    const status = await handle.store.getStatus(created.videoId);
    assert.equal(status.status, "ready");
    assert.equal(status.durationSeconds, 90);
    assert.equal(status.storageBytes, 2048);
    assert.match(playback.embedUrl, /^mock:\/\/embed\//);
    const failed = await handle.store.createVideo({ title: "실패" });
    assert.equal(handle.fail(failed.videoId), "failed");
    assert.equal(await handle.store.getPlayback(failed.videoId), null);
    await handle.store.deleteVideo("missing");
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("권한 없는 사용자는 차시를 만들거나 지우지 못한다", async () => {
  const {
    createLessonWith,
    refreshLessonWith,
    deleteLessonWith,
    deleteLectureWith,
  } = await import("../lib/lectures/lesson-ops.ts");
  const input = {
    lectureId,
    title: "1강",
    mimeType: "video/mp4",
    sizeBytes: 10,
  };
  const loggedOut = harness({
    async actor() {
      return null;
    },
  });
  const denied = await createLessonWith(input, loggedOut.deps);
  assert.equal(denied.state, "rejected");
  assert.equal(
    loggedOut.calls.some((call) => Array.isArray(call) && call[0] === "create"),
    false,
  );

  const stranger = harness({
    async teacher() {
      return false;
    },
  });
  const notTeacher = await createLessonWith(input, stranger.deps);
  assert.equal(notTeacher.state, "rejected");
  assert.equal(stranger.calls.includes("lecture"), false);

  const otherLecture = harness({
    async lecture() {
      return null;
    },
  });
  const missing = await deleteLectureWith(lectureId, otherLecture.deps);
  assert.equal(missing.state, "rejected");
  assert.equal(
    otherLecture.calls.some(
      (call) => Array.isArray(call) && call[0] === "delete-video",
    ),
    false,
  );

  const otherLesson = harness({
    async lesson() {
      return null;
    },
  });
  const refresh = await refreshLessonWith(lessonId, otherLesson.deps);
  assert.equal(refresh.state, "rejected");
  assert.equal(
    otherLesson.calls.some(
      (call) => Array.isArray(call) && call[0] === "status",
    ),
    false,
  );
  const removed = await deleteLessonWith(lessonId, otherLesson.deps);
  assert.equal(removed.state, "rejected");
  assert.equal(
    otherLesson.calls.some(
      (call) => Array.isArray(call) && call[0] === "delete-video",
    ),
    false,
  );
});

test("강의 삭제는 영상, 썸네일, 차시, 강의 순이고 중간 실패에서 멈춘다", async () => {
  const { deleteLectureWith, deleteLessonWith } =
    await import("../lib/lectures/lesson-ops.ts");
  const lessons = [
    lessonRow({ id: "l1", providerVideoId: "v1", sortOrder: 0 }),
    lessonRow({ id: "l2", providerVideoId: "v2", sortOrder: 1 }),
    lessonRow({ id: "l3", providerVideoId: "v3", sortOrder: 2 }),
  ];
  const timeline = [];
  const stopped = harness({
    async lecture() {
      return { id: lectureId, teacherId, thumbnailPath };
    },
    async lessons() {
      return lessons;
    },
    store: {
      async deleteVideo(videoId) {
        timeline.push(`video:${videoId}`);
        if (videoId === "v2") throw new Error("fail");
      },
      async createVideo() {
        return { videoId: "x" };
      },
      async issueUpload() {
        throw new Error("unused");
      },
      async getStatus() {
        throw new Error("unused");
      },
      async getPlayback() {
        return null;
      },
      async getStorageUsage() {
        return { usedBytes: 0 };
      },
    },
    async removeThumbnail() {
      timeline.push("thumbnail");
      return true;
    },
    async deleteLessons() {
      timeline.push("lessons");
      return true;
    },
    async deleteLecture() {
      timeline.push("lecture");
      return true;
    },
  });
  const partial = await deleteLectureWith(lectureId, stopped.deps);
  assert.equal(partial.state, "partial");
  assert.deepEqual(timeline, ["video:v1", "video:v2"]);
  assert.deepEqual(partial.remaining, [
    "영상 v2",
    "영상 v3",
    `썸네일 ${thumbnailPath}`,
    "차시 3건",
    "강의",
  ]);

  const afterVideos = [];
  const thumbnailFailed = harness({
    async lecture() {
      return { id: lectureId, teacherId, thumbnailPath };
    },
    async lessons() {
      return lessons;
    },
    store: {
      async deleteVideo(videoId) {
        afterVideos.push(`video:${videoId}`);
      },
      async createVideo() {
        return { videoId: "x" };
      },
      async issueUpload() {
        throw new Error("unused");
      },
      async getStatus() {
        throw new Error("unused");
      },
      async getPlayback() {
        return null;
      },
      async getStorageUsage() {
        return { usedBytes: 0 };
      },
    },
    async removeThumbnail() {
      afterVideos.push("thumbnail");
      return false;
    },
    async deleteLessons() {
      afterVideos.push("lessons");
      return true;
    },
    async deleteLecture() {
      afterVideos.push("lecture");
      return true;
    },
  });
  const thumb = await deleteLectureWith(lectureId, thumbnailFailed.deps);
  assert.equal(thumb.state, "partial");
  assert.deepEqual(afterVideos, [
    "video:v1",
    "video:v2",
    "video:v3",
    "thumbnail",
  ]);
  assert.deepEqual(thumb.remaining, [
    `썸네일 ${thumbnailPath}`,
    "차시 3건",
    "강의",
  ]);

  const rowsFailed = harness({
    async lecture() {
      return { id: lectureId, teacherId, thumbnailPath: null };
    },
    async lessons() {
      return [lessonRow({ providerVideoId: "v1" })];
    },
    async deleteLessons() {
      return false;
    },
  });
  const rows = await deleteLectureWith(lectureId, rowsFailed.deps);
  assert.equal(rows.state, "partial");
  assert.deepEqual(rows.remaining, ["차시 1건", "강의"]);
  assert.equal(rowsFailed.calls.includes("delete-lecture"), false);

  const kept = harness();
  kept.deps.store.deleteVideo = async () => {
    throw new Error("fail");
  };
  const lesson = await deleteLessonWith(lessonId, kept.deps);
  assert.equal(lesson.state, "unknown");
  assert.equal(kept.calls.includes("delete-lesson"), false);
});

test("상태와 용량은 서버 기록으로만 바꾸고 제목은 세션 수정이다", async () => {
  const {
    refreshLessonWith,
    updateLessonWith,
    createLessonWith,
    resignLessonWith,
  } = await import("../lib/lectures/lesson-ops.ts");
  const { lectureVideoMaxBytes, lectureVideoProviderName } =
    await import("../lib/lectures/video/limits.ts");
  assert.equal(lectureVideoMaxBytes, 5 * 10 ** 9);
  assert.equal(lectureVideoProviderName(undefined), "mock");
  assert.equal(lectureVideoProviderName("railway"), "railway");
  assert.throws(() => lectureVideoProviderName("nope"));

  const refreshed = harness();
  const status = await refreshLessonWith(lessonId, refreshed.deps);
  assert.equal(status.state, "saved");
  assert.equal(status.status, "processing");
  assert.equal(status.storageBytes, 99);
  assert.equal(
    refreshed.calls.some((call) => Array.isArray(call) && call[0] === "server"),
    true,
  );
  assert.equal(
    refreshed.calls.some((call) => Array.isArray(call) && call[0] === "title"),
    false,
  );

  const renamed = harness();
  const title = await updateLessonWith(
    { lessonId, title: "고친 제목", sortOrder: 2 },
    renamed.deps,
  );
  assert.equal(title.state, "saved");
  assert.deepEqual(
    renamed.calls.find((call) => Array.isArray(call) && call[0] === "title")[3],
    { title: "고친 제목", sortOrder: 2 },
  );
  assert.equal(
    renamed.calls.some((call) => Array.isArray(call) && call[0] === "server"),
    false,
  );

  const tooBig = harness();
  const rejected = await createLessonWith(
    {
      lectureId,
      title: "1강",
      mimeType: "video/webm",
      sizeBytes: lectureVideoMaxBytes + 1,
    },
    tooBig.deps,
  );
  assert.equal(rejected.state, "rejected");
  assert.equal(
    tooBig.calls.some((call) => Array.isArray(call) && call[0] === "create"),
    false,
  );

  const created = harness();
  const saved = await createLessonWith(
    {
      lectureId,
      title: "1강",
      mimeType: "video/quicktime",
      sizeBytes: 10,
    },
    created.deps,
  );
  assert.equal(saved.state, "saved");
  assert.equal(saved.upload.metadata.filetype, "video/quicktime");
  assert.equal(saved.upload.signature, "signed");
  assert.equal(JSON.stringify(saved.upload).includes("should-not-leak"), false);
  const inserted = created.calls.find(
    (call) => Array.isArray(call) && call[0] === "insert",
  );
  assert.equal(inserted[1].provider, "mock");
  assert.equal(inserted[1].providerVideoId, "video-1");
  assert.equal(inserted[1].status, "created");

  const resigned = harness();
  const again = await resignLessonWith(
    { lessonId, mimeType: "video/mp4", sizeBytes: 10 },
    resigned.deps,
  );
  assert.equal(again.state, "saved");
  assert.equal(again.upload.videoId, "video-1");
  const readyLesson = harness({
    async lesson() {
      return lessonRow({ status: "ready" });
    },
  });
  const blocked = await resignLessonWith(
    { lessonId, mimeType: "video/mp4", sizeBytes: 10 },
    readyLesson.deps,
  );
  assert.equal(blocked.state, "rejected");

  const source = read("../lib/lectures/lesson-db.ts");
  const serverFn = source
    .split("async updateServerFields")[1]
    .split("async updateTitleOrder")[0];
  const titleFn = source
    .split("async updateTitleOrder")[1]
    .split("async deleteLesson")[0];
  assert.match(serverFn, /createAdminClient\(\)/);
  assert.match(serverFn, /status: patch\.status/);
  assert.match(serverFn, /storage_bytes: patch\.storageBytes/);
  assert.doesNotMatch(serverFn, /createClient\(/);
  assert.match(titleFn, /createClient\(/);
  assert.match(titleFn, /changes\.title = patch\.title/);
  assert.match(titleFn, /changes\.sort_order = patch\.sortOrder/);
  assert.doesNotMatch(titleFn, /createAdminClient/);
});

test("용량 점검 권한과 80퍼센트 기록", async () => {
  const { cronAuthorized, runStorageCheck, shouldAlertStorage } =
    await import("../lib/lectures/lesson-ops.ts");
  const { GET } = await import("../app/api/lectures/storage-check/route.ts");
  assert.equal(cronAuthorized(null, undefined), false);
  assert.equal(
    cronAuthorized("Bearer unit-test-cron-reject", undefined),
    false,
  );
  const missing = await GET(
    new Request("http://localhost/api/lectures/storage-check"),
  );
  const wrong = await GET(
    new Request("http://localhost/api/lectures/storage-check", {
      headers: { authorization: "Bearer unit-test-cron-reject" },
    }),
  );
  assert.equal(missing.status, 401);
  assert.equal(wrong.status, 401);

  assert.equal(shouldAlertStorage(80, 100, null), true);
  assert.equal(shouldAlertStorage(79, 100, null), false);
  assert.equal(shouldAlertStorage(80, 100, "2026-11-01T00:00:00.000Z"), false);
  assert.equal(shouldAlertStorage(80, null, null), false);

  const row = { usedBytes: 0, limitBytes: null, alerted80At: null };
  const first = await runStorageCheck({
    store: {
      async getStorageUsage() {
        return { usedBytes: 80 };
      },
    },
    limitFromEnv: 100,
    now: "2026-11-27T00:00:00.000Z",
    async read() {
      return { ...row };
    },
    async write(next) {
      Object.assign(row, next);
    },
  });
  assert.equal(first.alerted, true);
  assert.equal(row.usedBytes, 80);
  assert.equal(row.limitBytes, 100);
  assert.equal(row.alerted80At, "2026-11-27T00:00:00.000Z");
  const second = await runStorageCheck({
    store: {
      async getStorageUsage() {
        return { usedBytes: 90 };
      },
    },
    limitFromEnv: 100,
    now: "2026-11-28T00:00:00.000Z",
    async read() {
      return { ...row };
    },
    async write(next) {
      Object.assign(row, next);
    },
  });
  assert.equal(second.alerted, false);
  assert.equal(row.alerted80At, "2026-11-27T00:00:00.000Z");
  assert.equal(row.usedBytes, 90);

  const vercel = read("../vercel.json");
  assert.match(vercel, /"path": "\/api\/lectures\/storage-check"/);
  assert.match(vercel, /"schedule": "0 18 \* \* \*"/);
});

test("운영에서 Railway가 없으면 영상 저장소는 준비 안 됨이다", async () => {
  const {
    lectureRailwayRequiredEnv,
    lectureVideoStorageJudgment,
    lectureVideoStorageNotReady,
  } = await import("../lib/lectures/video/index.ts");
  const { lectureVideoStoragePendingMessage } =
    await import("../lib/lectures/video/limits.ts");
  assert.equal(
    lectureVideoStoragePendingMessage,
    "영상 저장소 연결 전이에요. 연결되면 차시를 올릴 수 있어요.",
  );
  assert.equal(lectureVideoStorageNotReady, "영상 저장소 준비 안 됨");
  assert.deepEqual(
    [...lectureRailwayRequiredEnv],
    [
      "RAILWAY_BUCKET_ENDPOINT",
      "RAILWAY_BUCKET_NAME",
      "RAILWAY_BUCKET_REGION",
      "RAILWAY_BUCKET_ACCESS_KEY_ID",
      "RAILWAY_BUCKET_SECRET_ACCESS_KEY",
    ],
  );

  const connected = {
    VERCEL_ENV: "production",
    LECTURE_VIDEO_PROVIDER: "railway",
    RAILWAY_BUCKET_ENDPOINT: "https://storage.example",
    RAILWAY_BUCKET_NAME: "lecture-bucket",
    RAILWAY_BUCKET_REGION: "auto",
    RAILWAY_BUCKET_ACCESS_KEY_ID: "access-key",
    RAILWAY_BUCKET_SECRET_ACCESS_KEY: "secret-value-should-not-leak",
  };
  assert.equal(lectureVideoStorageJudgment(connected), null);
  assert.equal(
    lectureVideoStorageJudgment({
      ...connected,
      LECTURE_VIDEO_PROVIDER: " railway ",
    }),
    null,
  );
  assert.equal(lectureVideoStorageJudgment({ VERCEL_ENV: "preview" }), null);
  assert.equal(
    lectureVideoStorageJudgment({
      VERCEL_ENV: "preview",
      LECTURE_VIDEO_PROVIDER: "mock",
    }),
    null,
  );
  assert.equal(lectureVideoStorageJudgment({}), null);
  assert.equal(
    lectureVideoStorageJudgment({
      VERCEL_ENV: "production",
      LECTURE_VIDEO_PROVIDER: "mock",
    }),
    lectureVideoStorageNotReady,
  );
  assert.equal(
    lectureVideoStorageJudgment({ VERCEL_ENV: "production" }),
    lectureVideoStorageNotReady,
  );
  assert.equal(
    lectureVideoStorageJudgment({
      ...connected,
      RAILWAY_BUCKET_SECRET_ACCESS_KEY: "  ",
    }),
    lectureVideoStorageNotReady,
  );
  assert.equal(
    lectureVideoStorageJudgment({
      ...connected,
      RAILWAY_BUCKET_NAME: "",
    }),
    lectureVideoStorageNotReady,
  );
  assert.equal(
    String(
      lectureVideoStorageJudgment({
        ...connected,
        RAILWAY_BUCKET_ACCESS_KEY_ID: "",
      }),
    ).includes("secret-value-should-not-leak"),
    false,
  );

  const actions = read("../lib/lectures/lesson-actions.ts");
  const createBody = actions
    .split("export async function createLesson")[1]
    .split("export async function resignLessonUpload")[0];
  const resignBody = actions
    .split("export async function resignLessonUpload")[1]
    .split("export async function refreshLessonVideo")[0];
  const refreshBody = actions
    .split("export async function refreshLessonVideo")[1]
    .split("export async function deleteLesson")[0];
  const updateBody = actions.split(
    "export async function updateLessonDetails",
  )[1];
  assert.equal(createBody.indexOf("storageNotReady()") >= 0, true);
  assert.equal(
    createBody.indexOf("storageNotReady()") <
      createBody.indexOf("createLessonWith"),
    true,
  );
  assert.equal(resignBody.indexOf("storageNotReady()") >= 0, true);
  assert.equal(
    resignBody.indexOf("storageNotReady()") <
      resignBody.indexOf("resignLessonWith"),
    true,
  );
  assert.equal(refreshBody.includes("storageNotReady"), false);
  assert.equal(updateBody.includes("storageNotReady"), false);
  const lectureActions = read("../lib/lectures/actions.ts");
  assert.equal(lectureActions.includes("lectureVideoStorageJudgment"), false);
  assert.equal(
    lectureActions.includes("export async function saveLecture"),
    true,
  );
});
