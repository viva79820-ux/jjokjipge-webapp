// Isolated HTTP fixture only. No production database writes.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser, delay, stop, until } from "./notices-browser-tools.mjs";

const teacherId = "11111111-1111-4111-8111-111111111111";
const lectureId = "55555555-5555-4555-8555-555555555555";
const lessonId = "44444444-4444-4444-8444-444444444444";
const pendingMatch = readFileSync("lib/lectures/video/limits.ts", "utf8").replace(/\r\n/g, "\n").match(
  /lectureVideoStoragePendingMessage =\s*"([^"]+)"/,
);
assert.ok(pendingMatch);
const pendingMessage = pendingMatch[1];

const lecture = {
  id: lectureId,
  teacher_id: teacherId,
  title: "목업 강의",
  description: "무료로 공개할 소개입니다.",
  thumbnail_path: null,
  field: "saju",
  is_published: false,
  view_count: 0,
  created_at: "2026-11-27T05:00:00.000000+00:00",
  updated_at: "2026-11-27T05:00:00.000000+00:00",
};
const lesson = {
  id: lessonId,
  lecture_id: lectureId,
  teacher_id: teacherId,
  title: "차시 A",
  sort_order: 0,
  status: "ready",
  duration_seconds: 90,
  admin_hidden: false,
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
  const token = (request.headers.authorization || "").replace(
    /^Bearer\s+/i,
    "",
  );
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString());
    return people[payload.sub] || null;
  } catch {
    return null;
  }
};

const fixture = createServer((request, response) =>
  handle(request, response).catch((error) => {
    response.writeHead(500, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: error.message }));
  }),
);

async function handle(request, response) {
  const url = new URL(request.url, "http://fixture.invalid");
  const actor = actorFrom(request);
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader(
    "Access-Control-Allow-Methods",
    "GET,POST,PATCH,DELETE,OPTIONS",
  );
  response.setHeader("Content-Type", "application/json");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === "/auth/v1/user") {
    if (!actor) {
      response.writeHead(401);
      response.end(JSON.stringify({ message: "no user" }));
      return;
    }
    response.end(
      JSON.stringify({
        id: actor.id,
        aud: "authenticated",
        role: "authenticated",
        email: actor.email,
        email_confirmed_at: "2026-11-01T00:00:00.000Z",
      }),
    );
    return;
  }
  if (url.pathname.startsWith("/auth/")) {
    response.end("{}");
    return;
  }
  const table = url.pathname.split("/").at(-1);
  const object = request.headers.accept?.includes("object+json");
  if (table === "profiles") {
    const row = actor
      ? { id: actor.id, name: actor.name, role: actor.role, phone: null }
      : null;
    if (!row && object) return missing(response);
    return send(response, object ? row : row ? [row] : [], object);
  }
  if (table === "teachers") {
    const rows =
      actor?.id === teacherId
        ? [
            {
              user_id: teacherId,
              granted_by: teacherId,
              granted_at: "2026-11-25T00:00:00.000000+00:00",
            },
          ]
        : [];
    if (!rows.length && object) return missing(response);
    return send(
      response,
      rows.map((row) => project(row, url)),
      object,
    );
  }
  if (table === "lecture_upload_consents") {
    const rows = actor
      ? [
          {
            user_id: actor.id,
            agreed_at: "2026-11-25T00:00:00.000000+00:00",
            statement: "본인이 권리를 가진 영상만 올린다",
          },
        ]
      : [];
    if (!rows.length && object) return missing(response);
    return send(response, object ? rows[0] : rows, object);
  }
  if (table === "lectures") {
    let rows = [lecture].filter((row) => {
      const teacher = eq(url, "teacher_id");
      const id = eq(url, "id");
      return (!teacher || row.teacher_id === teacher) && (!id || row.id === id);
    });
    if (actor?.id !== teacherId) rows = [];
    if (!rows.length && object) return missing(response);
    if (object) return send(response, project(rows[0], url), true);
    return send(
      response,
      rows.map((row) => project(row, url)),
      false,
    );
  }
  if (table === "lecture_lessons") {
    let rows = actor?.id === teacherId ? [lesson] : [];
    const teacher = eq(url, "teacher_id");
    if (teacher) rows = rows.filter((row) => row.teacher_id === teacher);
    if (!rows.length && object) return missing(response);
    return send(
      response,
      rows.map((row) => project(row, url)),
      object,
    );
  }
  response.setHeader("content-range", "*/0");
  response.end(object ? "null" : "[]");
}

function eq(url, key) {
  const value = url.searchParams.get(key) || "";
  return value.startsWith("eq.") ? value.slice(3) : "";
}

function project(row, url) {
  if (!row) return row;
  const select = url.searchParams.get("select");
  if (!select || select === "*") return row;
  return Object.fromEntries(
    select.split(",").map((column) => [column, row[column]]),
  );
}

function send(response, rows, object) {
  if (object) {
    response.end(JSON.stringify(rows ?? null));
    return;
  }
  const list = Array.isArray(rows) ? rows : [rows];
  response.setHeader(
    "content-range",
    `0-${Math.max(list.length - 1, 0)}/${list.length}`,
  );
  response.end(JSON.stringify(list));
}

function missing(response) {
  response.writeHead(406);
  response.end(
    JSON.stringify({
      code: "PGRST116",
      details: "The result contains 0 rows",
      message: "Cannot coerce the result to a single JSON object",
    }),
  );
}

function tail(logs) {
  const text = logs.join("").slice(-2500);
  if (/API_KEY|SECRET|PASSWORD|TOKEN=/i.test(text)) return "(logs omitted)";
  return text;
}

await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const shotDir = "tmp/lesson-upload-disabled";
mkdirSync(shotDir, { recursive: true });
const appPort = 4383;
const base = `http://127.0.0.1:${appPort}`;
const sharedEnv = {
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  LECTURE_VIEWER_DIST: "tmp/lesson-upload-disabled-next",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${fixture.address().port}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  SUPABASE_SECRET_KEY: "fixture-secret",
};
const modes = [
  {
    label: "pending",
    env: {
      VERCEL_ENV: "production",
      LECTURE_VIDEO_PROVIDER: "mock",
    },
  },
  {
    label: "connected",
    env: {
      VERCEL_ENV: "production",
      LECTURE_VIDEO_PROVIDER: "railway",
      RAILWAY_BUCKET_ENDPOINT: "https://storage.example",
      RAILWAY_BUCKET_NAME: "lecture-bucket",
      RAILWAY_BUCKET_REGION: "auto",
      RAILWAY_BUCKET_ACCESS_KEY_ID: "access-key",
      RAILWAY_BUCKET_SECRET_ACCESS_KEY: "secret-value-should-not-leak",
    },
  },
];

function startApp(extra) {
  const logs = [];
  const app = spawn(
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
    {
      env: { ...process.env, ...sharedEnv, ...extra },
      cwd: process.cwd(),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (const stream of [app.stdout, app.stderr]) {
    stream?.on("data", (chunk) => {
      logs.push(String(chunk));
      if (logs.join("").length > 80000) logs.shift();
    });
  }
  return { app, logs };
}

const stateExpr = `(() => {
  const note = document.querySelector('[id$="-storage-note"]');
  const file = document.querySelector('input[id$="-file"]');
  const button = Array.from(document.querySelectorAll("button")).find((item) => item.textContent.trim() === "차시 올리기");
  return {
    note: note ? note.textContent.trim() : "",
    noteId: note ? note.id : "",
    fileDisabled: Boolean(file && file.disabled),
    fileDescribed: file ? file.getAttribute("aria-describedby") || "" : "",
    buttonDisabled: Boolean(button && button.disabled),
    buttonDescribed: button ? button.getAttribute("aria-describedby") || "" : "",
    fileFound: Boolean(file),
    buttonFound: Boolean(button),
  };
})()`;

let page;
try {
  let browserError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      page = await browser();
      browserError = undefined;
      break;
    } catch (error) {
      browserError = error;
      await delay(500);
    }
  }
  if (!page) throw browserError;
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
  const width = async (value, height, fine) => {
    await page.call("Emulation.setDeviceMetricsOverride", {
      width: value,
      height,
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
  for (const mode of modes) {
    await until(async () => {
      try {
        await fetch(`${base}/login`);
        return false;
      } catch {
        return true;
      }
    }, "lesson app port");
    const { app, logs } = startApp(mode.env);
    try {
      await until(
        async () => {
          try {
            return (await fetch(`${base}/login`)).ok;
          } catch {
            return false;
          }
        },
        `${mode.label} app`,
        180000,
      );
      for (const [viewport, suffix, fine] of [
        [360, "360", false],
        [1440, "1440", true],
      ]) {
        await width(viewport, 8000, fine);
        await page.go(`${base}/mypage/lectures/${lectureId}`);
        await until(
          () =>
            page.evaluate(
              `document.body.innerText.includes("목업 강의") && document.body.innerText.includes("차시 A") && document.body.innerText.includes("영상 파일")`,
            ),
          `${mode.label} lesson screen`,
          90000,
        );
        await until(async () => {
          const state = await page.evaluate(stateExpr);
          if (!state.fileFound || !state.buttonFound) return false;
          if (mode.label === "pending") {
            return (
              state.note === pendingMessage &&
              state.fileDisabled &&
              state.buttonDisabled &&
              state.fileDescribed === state.noteId &&
              state.buttonDescribed === state.noteId &&
              state.noteId !== ""
            );
          }
          return (
            state.note === "" &&
            !state.fileDisabled &&
            !state.buttonDisabled &&
            state.buttonDescribed === "" &&
            (state.fileDescribed === "" ||
              state.fileDescribed.endsWith("-file-hint"))
          );
        }, `${mode.label} controls`);
        const contentHeight = await page.evaluate(`(() => {
          const main = document.querySelector("main");
          const box = main.getBoundingClientRect();
          return Math.max(360, Math.ceil(box.bottom + 16));
        })()`);
        await width(viewport, contentHeight, fine);
        assert.equal(
          await page.evaluate(
            "document.documentElement.scrollWidth<=innerWidth+1",
          ),
          true,
        );
        const measured = await page.evaluate(
          `(() => ({
            shell: Math.round(document.querySelector('[data-app-shell]').getBoundingClientRect().width),
            client: document.documentElement.clientWidth,
          }))()`,
        );
        assert.equal(measured.shell, fine ? measured.client : viewport);
        const { data } = await page.call("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: false,
        });
        writeFileSync(
          join(shotDir, `${mode.label}-${suffix}.png`),
          Buffer.from(data, "base64"),
        );
      }
    } catch (error) {
      console.error(tail(logs));
      throw error;
    } finally {
      stop(app);
    }
  }
  console.log("PASS lesson upload disabled screens at 360 and desk 1440");
} finally {
  try {
    await page?.close();
  } catch {}
  fixture.closeAllConnections();
  await new Promise((resolve) => fixture.close(resolve));
}
