// 로컬 모형만 쓴다. Railway 버킷과 운영 DB에는 접속하지 않는다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { browser, stop, until } from "./notices-browser-tools.mjs";

const teacherId = "11111111-1111-4111-8111-111111111111";
const lectureId = "22222222-2222-4222-8222-222222222222";
const lessonId = "33333333-3333-4333-8333-333333333333";
const videoKey = "lectures/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.mp4";
const thumbnailPath = `lectures/${teacherId}/44444444-4444-4444-8444-444444444444.png`;
const png = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cf0000000300010406d0d20000000049454e44ae426082",
  "hex",
);
const seen = [];
const progressRows = [];
const progressWrites = [];
const sampleMp4 =
  "C:/Users/angel/Desktop/jjokjipge/jjokjipge-webapp-2/tmp/railway-e2e-2/test-60s.mp4";
const mp4 = readFileSync(sampleMp4);

const lecture = {
  id: lectureId,
  teacher_id: teacherId,
  title: "테스트 레일웨이 강의",
  description: "서명 주소로 재생하는 모형 강의입니다.",
  thumbnail_path: thumbnailPath,
  field: "saju",
  is_published: true,
  view_count: 4,
  created_at: "2026-12-01T01:00:00.000000+00:00",
  updated_at: "2026-12-01T01:00:00.000000+00:00",
};
const lesson = {
  id: lessonId,
  lecture_id: lectureId,
  teacher_id: teacherId,
  title: "1강 기초",
  sort_order: 0,
  provider: "railway",
  provider_video_id: videoKey,
  status: "ready",
  duration_seconds: 90,
  admin_hidden: false,
  last_event_at: null,
};
const people = {
  [teacherId]: {
    id: teacherId,
    email: "teacher@example.invalid",
    name: "선생님 A",
    role: "user",
  },
};

const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const tokenFor = (id) => {
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    sub: id,
    email: people[id].email,
    role: "authenticated",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const signature = createHmac("sha256", "mock-only")
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${signature}`;
};
const actorFrom = (request) => {
  const header = request.headers.authorization || "";
  const token = header.replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString());
    return people[payload.sub] || null;
  } catch {
    return null;
  }
};

function eq(url, key) {
  const value = url.searchParams.get(key) || "";
  return value.startsWith("eq.") ? value.slice(3) : "";
}

function matches(row, url) {
  for (const [key, value] of url.searchParams) {
    if (["select", "order", "offset", "limit"].includes(key)) continue;
    if (value.startsWith("eq.") && String(row[key]) !== value.slice(3)) {
      return false;
    }
    if (value.startsWith("in.(") && value.endsWith(")")) {
      const list = value
        .slice(4, -1)
        .split(",")
        .map((item) => item.trim().replaceAll('"', ""));
      if (!list.includes(String(row[key]))) return false;
    }
  }
  return true;
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function sendProgressError(response, status, code, message) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ code, message }));
}

async function handleProgressWrite(request, response, url) {
  const actor = actorFrom(request);
  if (!actor) {
    sendProgressError(response, 401, "401", "no user");
    return;
  }
  const prefer = request.headers.prefer || "";
  if (prefer.includes("merge-duplicates")) {
    sendProgressError(
      response,
      403,
      "42501",
      "permission denied for column user_id",
    );
    return;
  }
  const parsed = await readBody(request);
  const body = Array.isArray(parsed) ? parsed[0] : parsed;
  const record = body && typeof body === "object" ? body : {};
  progressWrites.push({
    method: request.method,
    keys: Object.keys(record),
  });
  if (request.method === "POST") {
    const row = {
      user_id: record.user_id,
      lesson_id: record.lesson_id,
      position_seconds: record.position_seconds,
    };
    const exists = progressRows.some(
      (item) =>
        item.user_id === row.user_id && item.lesson_id === row.lesson_id,
    );
    if (exists) {
      sendProgressError(
        response,
        409,
        "23505",
        "duplicate key value violates unique constraint",
      );
      return;
    }
    progressRows.push(row);
    response.writeHead(201, { "content-type": "application/json" });
    response.end("[]");
    return;
  }
  const position = record.position_seconds;
  const userId = eq(url, "user_id");
  const targetLessonId = eq(url, "lesson_id");
  const row = progressRows.find(
    (item) => item.user_id === userId && item.lesson_id === targetLessonId,
  );
  if (!row || typeof position !== "number") {
    sendProgressError(response, 403, "42501", "permission denied");
    return;
  }
  row.position_seconds = position;
  response.writeHead(200, { "content-type": "application/json" });
  response.end("[]");
}

function sendJson(response, body, object) {
  response.setHeader("content-type", "application/json");
  if (!object && Array.isArray(body)) {
    response.setHeader(
      "content-range",
      body.length ? `0-${body.length - 1}/${body.length}` : "*/0",
    );
  }
  response.end(JSON.stringify(body));
}

const fixture = createServer((request, response) => {
  const url = new URL(request.url || "/", "http://127.0.0.1");
  const actor = actorFrom(request);
  seen.push(`${request.method} ${url.pathname}`);
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-headers", "*");
  response.setHeader(
    "access-control-allow-methods",
    "GET,POST,PATCH,DELETE,HEAD,PUT,OPTIONS",
  );
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === "/auth/v1/user") {
    if (!actor) {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "no user" }));
      return;
    }
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        id: actor.id,
        aud: "authenticated",
        role: "authenticated",
        email: actor.email,
        email_confirmed_at: "2026-12-01T00:00:00.000Z",
      }),
    );
    return;
  }
  if (url.pathname.startsWith("/auth/")) {
    response.setHeader("content-type", "application/json");
    response.end("{}");
    return;
  }
  if (url.pathname.includes(thumbnailPath)) {
    response.writeHead(200, {
      "content-type": "image/png",
      "content-length": String(png.length),
      "cache-control": "public, max-age=60",
    });
    response.end(request.method === "HEAD" ? undefined : png);
    return;
  }
  if (
    url.pathname.endsWith(`/${videoKey}`) ||
    url.pathname.endsWith(videoKey)
  ) {
    const body = mp4;
    const range = request.headers.range || "";
    const matched = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (matched && request.method !== "HEAD") {
      const start = Number(matched[1]);
      const end = matched[2] ? Number(matched[2]) : body.length - 1;
      const slice = body.subarray(start, end + 1);
      response.writeHead(206, {
        "content-type": "video/mp4",
        "content-length": String(slice.length),
        "content-range": `bytes ${start}-${end}/${body.length}`,
        "accept-ranges": "bytes",
      });
      response.end(slice);
      return;
    }
    response.writeHead(200, {
      "content-type": "video/mp4",
      "content-length": String(body.length),
      etag: '"fixture"',
      "accept-ranges": "bytes",
    });
    response.end(request.method === "HEAD" ? undefined : body);
    return;
  }
  if (!url.pathname.startsWith("/rest/v1/")) {
    response.writeHead(404, { "content-type": "application/json" });
    response.end("{}");
    return;
  }
  const table = url.pathname.split("/").at(-1);
  if (
    table === "lecture_progress" &&
    (request.method === "POST" || request.method === "PATCH")
  ) {
    void handleProgressWrite(request, response, url).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
    return;
  }
  const object = request.headers.accept?.includes("object+json");
  const rowsFor = () => {
    if (table === "profiles") {
      return [
        {
          id: teacherId,
          name: "선생님 A",
          role: "user",
          phone: null,
        },
      ];
    }
    if (table === "teachers") {
      return [
        {
          user_id: teacherId,
          granted_by: teacherId,
          granted_at: "2026-12-01T00:00:00.000000+00:00",
        },
      ];
    }
    if (table === "lecture_upload_consents") {
      return [
        {
          user_id: teacherId,
          agreed_at: "2026-12-01T00:00:00.000000+00:00",
          statement: "본인이 권리를 가진 영상만 올린다",
        },
      ];
    }
    if (table === "lectures") return [lecture];
    if (table === "lecture_lessons") return [lesson];
    if (table === "lecture_progress") return progressRows;
    return [];
  };
  let rows = rowsFor().filter((row) => matches(row, url));
  const teacher = eq(url, "teacher_id");
  if (teacher) rows = rows.filter((row) => row.teacher_id === teacher);
  const user = eq(url, "user_id");
  if (user) rows = rows.filter((row) => (row.user_id || row.id) === user);
  if (object) {
    if (!rows[0]) {
      response.writeHead(406, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          code: "PGRST116",
          message: "Cannot coerce the result to a single JSON object",
        }),
      );
      return;
    }
    sendJson(response, rows[0], true);
    return;
  }
  sendJson(response, rows, false);
});

await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const fixturePort = fixture.address().port;
const fixtureOrigin = `http://127.0.0.1:${fixturePort}`;
const appPort = 4413;
const base = `http://127.0.0.1:${appPort}`;
const shotDir = join(process.cwd(), "tmp", "railway-ui");
const env = {
  ...process.env,
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  LECTURE_VIEWER_DIST: "tmp/railway-ui-next",
  LECTURE_VIDEO_PROVIDER: "railway",
  RAILWAY_BUCKET_ENDPOINT: fixtureOrigin,
  RAILWAY_BUCKET_NAME: "lecture-bucket",
  RAILWAY_BUCKET_REGION: "auto",
  RAILWAY_BUCKET_ACCESS_KEY_ID: "fixture-access",
  RAILWAY_BUCKET_SECRET_ACCESS_KEY: "fixture-secret",
  RAILWAY_BUCKET_FORCE_PATH_STYLE: "true",
  NEXT_PUBLIC_SUPABASE_URL: fixtureOrigin,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
};
let app;
let page;
let logs = "";
try {
  mkdirSync(shotDir, { recursive: true });
  app = spawn(
    process.execPath,
    [
      "--import",
      "./tests/lectures-viewer-dist.mjs",
      "node_modules/next/dist/bin/next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  const keep = (chunk) => {
    logs = (logs + chunk.toString()).slice(-16000);
  };
  app.stdout?.on("data", keep);
  app.stderr?.on("data", keep);
  await until(
    async () => {
      try {
        return (await fetch(`${base}/login`)).ok;
      } catch {
        return false;
      }
    },
    "railway ui app",
    180000,
  );
  page = await browser();
  const session = {
    access_token: tokenFor(teacherId),
    refresh_token: "mock-only",
    user: {
      id: teacherId,
      email: people[teacherId].email,
      aud: "authenticated",
      role: "authenticated",
    },
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: "bearer",
  };
  await page.call("Network.setCookie", {
    name: "sb-127-auth-token",
    value: `base64-${encode(session)}`,
    url: base,
    path: "/",
  });
  const emulate = async (width, fine) => {
    await page.call("Emulation.setDeviceMetricsOverride", {
      width,
      height: 1400,
      deviceScaleFactor: 1,
      mobile: !fine,
    });
    await page.call("Emulation.setTouchEmulationEnabled", {
      enabled: !fine,
      maxTouchPoints: fine ? 1 : 5,
    });
    await page.call("Emulation.setEmulatedMedia", {
      media: "screen",
      features: fine
        ? [
            { name: "hover", value: "hover" },
            { name: "pointer", value: "fine" },
          ]
        : [
            { name: "hover", value: "none" },
            { name: "pointer", value: "coarse" },
          ],
    });
  };
  const shot = async (name) => {
    const { data } = await page.call("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    writeFileSync(join(shotDir, name), Buffer.from(data, "base64"));
  };
  const text = (value) =>
    until(
      () =>
        page.evaluate(
          `document.body.innerText.includes(${JSON.stringify(value)})`,
        ),
      value,
      90000,
    );
  const metrics = () =>
    page.evaluate(`(() => {
      const shell = document.querySelector("[data-app-shell]");
      const file = document.querySelector('input[type="file"][accept*="video"]');
      const video = document.querySelector("video");
      return {
        app: shell ? Math.round(shell.getBoundingClientRect().width) : 0,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        accept: file ? file.accept : "",
        video: Boolean(video),
        controls: video ? video.controls : false,
        playsInline: video ? video.playsInline : false,
        preload: video ? video.preload : "",
        controlsList: video ? video.getAttribute("controlsList") : "",
        signed: video ? video.src.includes("X-Amz-Algorithm") : false,
        local: video ? video.src.startsWith(${JSON.stringify(fixtureOrigin)}) : false,
        poster: video ? video.poster.includes(${JSON.stringify(thumbnailPath)}) : false,
      };
    })()`);

  for (const [width, fine, suffix, shell] of [
    [360, false, "360", 360],
    [1200, true, "560", 560],
  ]) {
    await emulate(width, fine);
    await page.go(`${base}/mypage/lectures/${lectureId}`);
    await text("mp4 파일만 올릴 수 있어요");
    await text("차시 올리기");
    await text("1강 기초");
    await text("공개 가능");
    const manage = await metrics();
    assert.equal(manage.app, shell, `manage ${suffix}`);
    assert.equal(manage.overflow, false, `manage overflow ${suffix}`);
    assert.equal(manage.accept, "video/mp4,.mp4");
    await shot(`manage-${suffix}.png`);

    await page.go(`${base}/class/lectures/${lectureId}`);
    await text("1강 기초");
    await text("테스트 레일웨이 강의");
    const play = await metrics();
    assert.equal(play.app, shell, `play ${suffix}`);
    assert.equal(play.overflow, false, `play overflow ${suffix}`);
    assert.equal(play.video, true);
    assert.equal(play.controls, true);
    assert.equal(play.playsInline, true);
    assert.equal(play.preload, "metadata");
    assert.equal(play.controlsList, "nodownload");
    assert.equal(play.signed, true);
    assert.equal(play.local, true);
    assert.equal(play.poster, true);
    await shot(`play-${suffix}.png`);
  }

  await page.evaluate(`(async () => {
    const video = document.querySelector("video");
    if (!video) throw new Error("영상이 없습니다.");
    if (video.readyState < 1) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("메타데이터 대기")), 15000);
        video.addEventListener("loadedmetadata", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    }
    if (!(video.duration > 30)) throw new Error("영상 길이가 짧습니다.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("위치 이동 대기")), 15000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      if (Math.abs(video.currentTime - 20) < 0.2) done();
      else video.addEventListener("seeked", done, { once: true });
      video.currentTime = 20;
    });
    video.pause();
  })()`);
  await until(
    () =>
      progressRows.some(
        (row) =>
          row.lesson_id === lessonId &&
          row.position_seconds >= 15 &&
          row.position_seconds <= 20,
      ),
    "resume save",
    20000,
  );
  await page.go(`${base}/class/lectures/${lectureId}`);
  await until(
    async () => {
      const current = await page.evaluate(`(() => {
      const video = document.querySelector("video");
      if (!video || !(video.duration > 30)) return 0;
      return video.currentTime;
    })()`);
      return current >= 15 && current <= 20;
    },
    "resume position",
    20000,
  );
  const resumed = await page.evaluate(
    `document.querySelector("video").currentTime`,
  );
  assert.ok(resumed >= 15 && resumed <= 20, `resumed at ${resumed}`);
  assert.ok(progressWrites.some((row) => row.method === "POST"));
  assert.ok(
    progressWrites
      .filter((row) => row.method === "PATCH")
      .every(
        (row) => row.keys.length === 1 && row.keys[0] === "position_seconds",
      ),
  );
  console.log(`PASS resume at ${resumed}`);
  console.log("PASS railway ui screens at 360 and PC 560");
} catch (error) {
  console.error(seen.slice(-40).join("\n"));
  console.error(logs);
  throw error;
} finally {
  try {
    await page?.close();
  } catch {}
  stop(app);
  fixture.closeAllConnections();
  await new Promise((resolve) => fixture.close(resolve));
}
