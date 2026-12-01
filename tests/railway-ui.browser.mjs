// 로컬 모형만 쓴다. Railway 버킷과 운영 DB에는 접속하지 않는다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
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

let mp4 = Buffer.alloc(0);
try {
  const response = await fetch(
    "https://github.com/mathiasbynens/small/raw/master/mp4.mp4",
    { signal: AbortSignal.timeout(8000) },
  );
  if (response.ok) mp4 = Buffer.from(await response.arrayBuffer());
} catch {
  mp4 = Buffer.alloc(0);
}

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
  if (url.pathname.endsWith(`/${videoKey}`) || url.pathname.endsWith(videoKey)) {
    const body = mp4.length ? mp4 : Buffer.from("fixture-mp4");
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
    if (table === "lecture_progress") return [];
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
