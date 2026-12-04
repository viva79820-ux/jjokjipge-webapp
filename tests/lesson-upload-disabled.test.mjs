import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const lectureId = "22222222-2222-4222-8222-222222222222";
const disconnectedEnv = {
  VERCEL_ENV: "production",
  LECTURE_VIDEO_PROVIDER: "mock",
};
const connectedEnv = {
  VERCEL_ENV: "production",
  LECTURE_VIDEO_PROVIDER: "railway",
  RAILWAY_BUCKET_ENDPOINT: "https://storage.example",
  RAILWAY_BUCKET_NAME: "lecture-bucket",
  RAILWAY_BUCKET_REGION: "auto",
  RAILWAY_BUCKET_ACCESS_KEY_ID: "access-key",
  RAILWAY_BUCKET_SECRET_ACCESS_KEY: "secret-value-should-not-leak",
};

function load(specifier, adapters) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (
          name === "node:crypto" ||
          name === "@aws-sdk/client-s3" ||
          name === "@aws-sdk/s3-request-presigner"
        ) {
          return require(name);
        }
        if (
          name === "react" ||
          name === "react/jsx-runtime" ||
          name === "react-dom/server"
        ) {
          return require(name);
        }
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const adapters = {
  "next/link": {
    __esModule: true,
    default: (props) => React.createElement("a", props),
  },
  "next/navigation": {
    useRouter: () => ({ refresh() {}, push() {} }),
  },
  "lucide-react": { ChevronRight: () => null },
  "@/lib/lectures/lesson-actions": {
    async createLesson() {
      return { state: "rejected", message: "" };
    },
    async deleteLecture() {
      return { state: "rejected", message: "" };
    },
    async deleteLesson() {
      return { state: "rejected", message: "" };
    },
    async refreshLessonVideo() {
      return { state: "rejected", message: "" };
    },
    async resignLessonUpload() {
      return { state: "rejected", message: "" };
    },
    async updateLessonDetails() {
      return { state: "rejected", message: "" };
    },
  },
};

const { LessonManager } = load(
  "../components/lectures/lesson-manager.tsx",
  adapters,
);
const { lectureVideoStorageJudgment } = load(
  "../lib/lectures/video/index.ts",
  adapters,
);
const { lectureVideoStoragePendingMessage } = load(
  "../lib/lectures/video/limits.ts",
  adapters,
);

function ready(env) {
  return lectureVideoStorageJudgment(env) === null;
}

function markup(videoStorageReady) {
  return renderToStaticMarkup(
    React.createElement(LessonManager, {
      lectureId,
      canUpload: true,
      videoStorageReady,
      lessons: [],
    }),
  );
}

function attr(tag, name) {
  const found = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  if (found) return found[1];
  if (name === "disabled" && /(?:^|\s)disabled(?:\s|>|$)/.test(tag)) return "";
  return null;
}

function uploadFile(html) {
  const tag = [...html.matchAll(/<input\b[^>]*>/g)]
    .map((match) => match[0])
    .find((item) => (attr(item, "id") || "").endsWith("-file"));
  assert.ok(tag, "영상 파일 입력");
  return tag;
}

function uploadButton(html) {
  const tag = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
    .map((match) => match[0])
    .find((item) => item.includes("차시 올리기"));
  assert.ok(tag, "차시 올리기 버튼");
  return tag;
}

function describedText(html, id) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = html.match(
    new RegExp(
      `<([a-z0-9]+)\\b[^>]*\\sid="${escaped}"[^>]*>([\\s\\S]*?)</\\1>`,
    ),
  );
  return found ? found[2].trim() : null;
}

test("연결 전이면 영상 파일 입력과 차시 올리기가 막히고 안내와 연결된다", () => {
  const page = readFileSync(
    new URL("../app/(site)/mypage/lectures/[id]/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const actions = readFileSync(
    new URL("../lib/lectures/lesson-actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(page, /lectureVideoStorageJudgment\(\) === null/);
  assert.match(actions, /function storageNotReady\(\)/);
  assert.match(actions, /lectureVideoStorageJudgment\(\)/);
  assert.doesNotMatch(page, /export function lectureVideoStorage/);

  assert.equal(ready(disconnectedEnv), false);
  const html = markup(ready(disconnectedEnv));
  const file = uploadFile(html);
  const button = uploadButton(html);
  const noteId = attr(file, "aria-describedby");
  assert.equal(attr(file, "disabled") !== null, true);
  assert.equal(attr(button, "disabled") !== null, true);
  assert.equal(typeof noteId, "string");
  assert.equal(noteId.length > 0, true);
  assert.equal(attr(button, "aria-describedby"), noteId);
  assert.equal(describedText(html, noteId), lectureVideoStoragePendingMessage);
});

test("저장소가 연결되면 영상 파일 입력과 차시 올리기가 활성이다", () => {
  assert.equal(ready(connectedEnv), true);
  const html = markup(ready(connectedEnv));
  const file = uploadFile(html);
  const button = uploadButton(html);
  assert.equal(attr(file, "disabled"), null);
  assert.equal(attr(button, "disabled"), null);
  assert.equal(attr(file, "aria-describedby"), null);
  assert.equal(attr(button, "aria-describedby"), null);
  assert.equal(html.includes(lectureVideoStoragePendingMessage), false);
});
