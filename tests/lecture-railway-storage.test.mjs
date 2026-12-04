import assert from "node:assert/strict";
import { registerHooks } from "node:module";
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

const videoId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const fixedNow = 1_700_000_000_000;
const railwayEnv = {
  RAILWAY_BUCKET_ENDPOINT: "https://storage.example",
  RAILWAY_BUCKET_NAME: "lecture-bucket",
  RAILWAY_BUCKET_REGION: "auto",
  RAILWAY_BUCKET_ACCESS_KEY_ID: "access-key",
  RAILWAY_BUCKET_SECRET_ACCESS_KEY: "secret-value-should-not-leak",
};

test("Railway 키와 서명 PUT은 1시간, Content-Type, 크기 상한을 지킨다", async () => {
  const { createRailwayLectureVideoStore, railwayUploadMaxBytes } =
    await import("../lib/lectures/video/railway.ts");
  const { lectureVideoMaxBytes } =
    await import("../lib/lectures/video/limits.ts");
  const calls = [];
  const signs = [];
  assert.equal(
    railwayUploadMaxBytes(),
    Math.min(lectureVideoMaxBytes, 5 * 1024 ** 3),
  );
  assert.equal(railwayUploadMaxBytes(), 5 * 10 ** 9);

  const store = createRailwayLectureVideoStore({
    env: railwayEnv,
    now: () => fixedNow,
    createId: () => videoId,
    sign(command, expiresIn) {
      signs.push({ command, expiresIn });
      return Promise.resolve("https://storage.example/signed-put");
    },
    client: {
      async send(command) {
        calls.push(command);
        return {};
      },
    },
  });

  const created = await store.createVideo({
    title: "1강",
    mimeType: "video/mp4",
  });
  assert.equal(created.videoId, `lectures/${videoId}.mp4`);
  assert.equal(calls.length, 0);

  await assert.rejects(
    () =>
      store.createVideo({
        title: "2강",
        mimeType: "video/quicktime",
      }),
    /mp4만/,
  );

  await assert.rejects(
    () => store.createVideo({ title: "3강", mimeType: "video/webm" }),
    /mp4만/,
  );

  const issued = await store.issueUpload({
    videoId: created.videoId,
    mimeType: "video/mp4",
    sizeBytes: railwayUploadMaxBytes(),
  });
  assert.equal(issued.method, "presigned-put");
  assert.equal(issued.endpoint, "https://storage.example/signed-put");
  assert.equal(issued.expiresInSeconds, 60 * 60);
  assert.equal(issued.expireUnix, 1_700_000_000 + 60 * 60);
  assert.equal(issued.signature, "");
  assert.equal(issued.metadata.filetype, "video/mp4");
  assert.equal(signs[0].expiresIn, 60 * 60);
  assert.equal(signs[0].command.constructor.name, "PutObjectCommand");
  assert.equal(signs[0].command.input.Bucket, "lecture-bucket");
  assert.equal(signs[0].command.input.Key, created.videoId);
  assert.equal(signs[0].command.input.ContentType, "video/mp4");
  assert.equal(
    JSON.stringify(issued).includes("secret-value-should-not-leak"),
    false,
  );

  await assert.rejects(
    () =>
      store.issueUpload({
        videoId: created.videoId,
        mimeType: "video/quicktime",
        sizeBytes: 10,
      }),
    /mp4만/,
  );
  assert.equal(signs.length, 1);

  const before = signs.length;
  await assert.rejects(
    () =>
      store.issueUpload({
        videoId: created.videoId,
        mimeType: "video/mp4",
        sizeBytes: railwayUploadMaxBytes() + 1,
      }),
    /5GB/,
  );
  await assert.rejects(
    () =>
      store.issueUpload({
        videoId: created.videoId,
        mimeType: "video/mp4",
        sizeBytes: 0,
      }),
    /5GB/,
  );
  assert.equal(signs.length, before);
});

test("Railway 완료 확인은 HeadObject 크기를 반영하고 재생은 6시간이다", async () => {
  const { createRailwayLectureVideoStore } =
    await import("../lib/lectures/video/railway.ts");
  const signs = [];
  let head = { ContentLength: 4096 };
  const store = createRailwayLectureVideoStore({
    env: railwayEnv,
    now: () => fixedNow,
    createId: () => videoId,
    sign(command, expiresIn) {
      signs.push({ name: command.constructor.name, expiresIn });
      return Promise.resolve(
        `https://storage.example/${command.constructor.name}`,
      );
    },
    client: {
      async send(command) {
        if (command.constructor.name === "HeadObjectCommand") {
          if (!head) {
            const error = new Error("missing");
            error.name = "NotFound";
            throw error;
          }
          return head;
        }
        return {};
      },
    },
  });
  const key = `lectures/${videoId}.mp4`;

  const confirmed = await store.confirmUpload({
    videoId: key,
    durationSeconds: 90,
  });
  assert.equal(confirmed.status, "ready");
  assert.equal(confirmed.storageBytes, 4096);
  assert.equal(confirmed.durationSeconds, 90);

  assert.equal(
    (
      await store.confirmUpload({
        videoId: key,
        durationSeconds: 0,
      })
    ).durationSeconds,
    0,
  );
  assert.equal(
    (
      await store.confirmUpload({
        videoId: key,
        durationSeconds: 24 * 60 * 60,
      })
    ).durationSeconds,
    24 * 60 * 60,
  );
  await assert.rejects(
    () =>
      store.confirmUpload({
        videoId: key,
        durationSeconds: 24 * 60 * 60 + 1,
      }),
    /24시간/,
  );

  head = { ContentLength: 8192 };
  const status = await store.getStatus(key);
  assert.equal(status.status, "ready");
  assert.equal(status.storageBytes, 8192);
  assert.equal(status.durationSeconds, null);

  head = null;
  await assert.rejects(
    () => store.confirmUpload({ videoId: key, durationSeconds: 10 }),
    /찾지 못했/,
  );
  assert.equal((await store.getStatus(key)).status, "created");
  assert.equal(await store.getPlayback(key), null);

  head = { ContentLength: 100 };
  const playback = await store.getPlayback(key);
  assert.equal(playback.embedUrl, "https://storage.example/GetObjectCommand");
  assert.equal(signs.at(-1).name, "GetObjectCommand");
  assert.equal(signs.at(-1).expiresIn, 6 * 60 * 60);
});

test("Railway 삭제와 용량 합계는 객체 목록을 더한다", async () => {
  const { createRailwayLectureVideoStore } =
    await import("../lib/lectures/video/railway.ts");
  const commands = [];
  const store = createRailwayLectureVideoStore({
    env: railwayEnv,
    client: {
      async send(command) {
        commands.push(command);
        if (command.constructor.name === "DeleteObjectCommand") {
          const error = new Error("gone");
          error.name = "NoSuchKey";
          error.$metadata = { httpStatusCode: 404 };
          throw error;
        }
        if (!command.input.ContinuationToken) {
          return {
            Contents: [
              { Key: "lectures/a.mp4", Size: 10 },
              { Key: "lectures/b.mp4", Size: 15 },
            ],
            IsTruncated: true,
            NextContinuationToken: "page-2",
          };
        }
        return {
          Contents: [{ Key: "lectures/c.mp4", Size: 7 }],
          IsTruncated: false,
        };
      },
    },
  });
  const key = `lectures/${videoId}.mp4`;
  await store.deleteVideo(key);
  assert.equal(commands[0].constructor.name, "DeleteObjectCommand");
  assert.equal(commands[0].input.Key, key);
  assert.equal(commands[0].input.Bucket, "lecture-bucket");

  const usage = await store.getStorageUsage();
  assert.equal(usage.usedBytes, 32);
  const lists = commands.filter(
    (command) => command.constructor.name === "ListObjectsV2Command",
  );
  assert.equal(lists.length, 2);
  assert.equal(lists[0].input.Prefix, "lectures/");
  assert.equal(lists[1].input.ContinuationToken, "page-2");
});

test("Railway 설정이 하나라도 없으면 저장소 연결 전이다", async () => {
  const {
    lectureRailwayRequiredEnv,
    lectureVideoStorageJudgment,
    lectureVideoStorageNotReady,
  } = await import("../lib/lectures/video/index.ts");
  const { lectureVideoProviderName } =
    await import("../lib/lectures/video/limits.ts");
  assert.equal(lectureVideoProviderName("railway"), "railway");
  assert.equal(lectureVideoProviderName(" railway "), "railway");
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
    ...railwayEnv,
  };
  assert.equal(lectureVideoStorageJudgment(connected), null);
  assert.equal(
    lectureVideoStorageJudgment({
      ...connected,
      VERCEL_ENV: "preview",
      LECTURE_VIDEO_PROVIDER: " railway ",
    }),
    null,
  );
  for (const name of lectureRailwayRequiredEnv) {
    assert.equal(
      lectureVideoStorageJudgment({ ...connected, [name]: " " }),
      lectureVideoStorageNotReady,
    );
    assert.equal(
      lectureVideoStorageJudgment({
        ...connected,
        VERCEL_ENV: "preview",
        [name]: "",
      }),
      lectureVideoStorageNotReady,
    );
  }
});

test("Railway 재생은 공개 ready만 서명 주소를 주고 완료 확인이 용량을 저장한다", async () => {
  const { resolveLessonPlayback } = await import("../lib/lectures/playback.ts");
  const { completeLessonUploadWith } =
    await import("../lib/lectures/lesson-ops.ts");
  const calls = [];
  const hidden = await resolveLessonPlayback(
    {
      status: "ready",
      provider: "railway",
      providerVideoId: "lectures/hidden.mp4",
      adminHidden: true,
    },
    {
      async getPlayback() {
        calls.push("hidden");
        return { embedUrl: "https://storage.example/hidden" };
      },
    },
    "railway",
  );
  assert.equal(hidden, null);
  assert.deepEqual(calls, []);
  assert.equal(
    await resolveLessonPlayback(
      {
        status: "created",
        provider: "railway",
        providerVideoId: "lectures/wait.mp4",
      },
      {
        async getPlayback() {
          throw new Error("호출되면 안 됩니다.");
        },
      },
      "railway",
    ),
    null,
  );
  assert.deepEqual(
    await resolveLessonPlayback(
      {
        status: "ready",
        provider: "railway",
        providerVideoId: "lectures/play.mp4",
      },
      {
        async getPlayback() {
          return { embedUrl: "https://storage.example/play" };
        },
      },
      "railway",
    ),
    { kind: "file", url: "https://storage.example/play" },
  );
  assert.deepEqual(
    await resolveLessonPlayback(
      {
        status: "ready",
        provider: "railway",
        providerVideoId: "lectures/play.mp4",
      },
      {
        async getPlayback() {
          return { embedUrl: "https://storage.example/play" };
        },
      },
      "mock",
    ),
    { kind: "mock" },
  );

  const lessonId = "33333333-3333-4333-8333-333333333333";
  const saved = [];
  const result = await completeLessonUploadWith(
    { lessonId, durationSeconds: 120 },
    {
      async actor() {
        return { id: "11111111-1111-4111-8111-111111111111" };
      },
      async teacher() {
        return true;
      },
      async consent() {
        return true;
      },
      async lecture() {
        return null;
      },
      async lesson() {
        return {
          id: lessonId,
          lectureId: "22222222-2222-4222-8222-222222222222",
          teacherId: "11111111-1111-4111-8111-111111111111",
          title: "1강",
          sortOrder: 0,
          provider: "railway",
          providerVideoId: `lectures/${videoId}.mp4`,
          status: "created",
          lastEventAt: null,
        };
      },
      async lessons() {
        return [];
      },
      async insertLesson() {
        throw new Error("insert");
      },
      async updateServerFields(_id, _user, patch) {
        saved.push(patch);
        return true;
      },
      async updateTitleOrder() {
        return false;
      },
      async deleteLesson() {
        return false;
      },
      async deleteLessons() {
        return false;
      },
      async deleteLecture() {
        return false;
      },
      async removeThumbnail() {
        return false;
      },
      store: {
        async createVideo() {
          return { videoId: "x" };
        },
        async issueUpload() {
          throw new Error("sign");
        },
        async getStatus() {
          throw new Error("status");
        },
        async confirmUpload(input) {
          assert.equal(input.videoId, `lectures/${videoId}.mp4`);
          assert.equal(input.durationSeconds, 120);
          return {
            status: "ready",
            encodeProgress: 100,
            durationSeconds: input.durationSeconds,
            storageBytes: 4096,
          };
        },
        async deleteVideo() {},
        async getPlayback() {
          return null;
        },
        async getStorageUsage() {
          return { usedBytes: 0 };
        },
      },
      provider: "railway",
    },
  );
  assert.equal(result.state, "saved");
  assert.equal(result.status, "ready");
  assert.equal(result.durationSeconds, 120);
  assert.equal(result.storageBytes, 4096);
  assert.deepEqual(saved, [
    { status: "ready", durationSeconds: 120, storageBytes: 4096 },
  ]);
});

test("Railway 주소 방식은 true일 때만 path-style이다", async () => {
  const { readFileSync } = await import("node:fs");
  const { railwayAddressStyle, railwayForcePathStyle } =
    await import("../lib/lectures/video/railway.ts");
  const { lectureVideoFileError } =
    await import("../lib/lectures/video/limits.ts");
  assert.equal(railwayForcePathStyle(undefined), false);
  assert.equal(railwayForcePathStyle(""), false);
  assert.equal(railwayForcePathStyle("false"), false);
  assert.equal(railwayForcePathStyle("TRUE"), false);
  assert.equal(railwayForcePathStyle("1"), false);
  assert.equal(railwayForcePathStyle(" true "), true);
  assert.equal(railwayAddressStyle(railwayEnv).forcePathStyle, false);
  assert.equal(
    railwayAddressStyle({
      ...railwayEnv,
      RAILWAY_BUCKET_FORCE_PATH_STYLE: "true",
    }).forcePathStyle,
    true,
  );
  assert.equal(
    railwayAddressStyle({
      ...railwayEnv,
      RAILWAY_BUCKET_FORCE_PATH_STYLE: "false",
    }).forcePathStyle,
    false,
  );
  const source = readFileSync(
    new URL("../lib/lectures/video/railway.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(source, /forcePathStyle: address\.forcePathStyle/);
  assert.equal(source.includes("forcePathStyle: true"), false);
  assert.equal(
    lectureVideoFileError({
      mimeType: "video/quicktime",
      sizeBytes: 10,
      provider: "railway",
    }),
    "영상은 mp4만 올릴 수 있어요.",
  );
  assert.equal(
    lectureVideoFileError({
      mimeType: "video/mp4",
      sizeBytes: 10,
      provider: "railway",
    }),
    null,
  );
  assert.equal(
    lectureVideoFileError({
      mimeType: "video/quicktime",
      sizeBytes: 10,
      provider: "mock",
    }),
    null,
  );
});
