import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = new URL("..", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

function load(specifier) {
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
    const compiled = ts.transpileModule(
      readFileSync(filename, "utf8").replace(/\r\n/g, "\n"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "react" || name === "react/jsx-runtime") {
          return require(name);
        }
        if (name === "next/link") {
          return {
            __esModule: true,
            default: ({ href, children, ...props }) =>
              React.createElement("a", { href, ...props }, children),
          };
        }
        if (name === "next/image") {
          return {
            __esModule: true,
            default: ({ src, alt }) => React.createElement("img", { src, alt }),
          };
        }
        if (name === "lucide-react") {
          const Icon = () => null;
          return { ChevronLeft: Icon, Lock: Icon, Send: Icon };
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

const { ChatRoom } = load("../components/ai-saju/chat/chat-room.tsx");

const page = read("app/(site)/ai-saju/chat/[character]/page.tsx");
const room = read("components/ai-saju/chat/chat-room.tsx");

function renderRoom(props) {
  return renderToStaticMarkup(React.createElement(ChatRoom, props));
}

const reason = "가을에 물길을 따라 움직이면 좋아요.";

test("잘못된 상담사 키는 찾지 않고 스위치가 꺼지면 풀이로 보낸다", () => {
  assert.match(page, /params: Promise<\{ character: string \}>/);
  assert.match(page, /if \(!isAiSajuCharacterKey\(key\)\) notFound\(\)/);
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.equal(
    /\bexport const (dynamic|revalidate|runtime)\b/.test(page),
    false,
  );
  assert.match(page, /messages=\{\[\]\}/);
  assert.match(page, /state="ready"/);
  assert.match(page, /inputDisabled/);
  assert.equal(page.includes('role: "user"'), false);
  assert.equal(page.includes('role: "assistant"'), false);
  assert.equal(page.includes("lib/ai-saju/chat"), false);
  assert.equal(room.includes("lib/ai-saju/chat"), false);
});

test("잠긴 답에는 이유 문장을 그리지 않는다", () => {
  const html = renderRoom({
    character: "mago",
    state: "free_used",
    suggestedQuestions: [],
    messages: [
      {
        id: "user-1",
        role: "user",
        text: "올해 이직해도 될까요?",
        locked: false,
        createdAt: "2026-12-04T00:00:00.000Z",
      },
      {
        id: "assistant-1",
        role: "assistant",
        conclusion: "올해는 옮기는 것보다 실력 쌓는 쪽이 낫다.",
        reason,
        timing: "가을은 아직 이르다.",
        advice: "지금 자리에서 실력을 쌓아라.",
        locked: true,
        createdAt: "2026-12-04T00:00:01.000Z",
      },
    ],
  });
  assert.match(html, /이어서 답변 받기/);
  assert.match(html, /질문을 하나도 안 쓰면 7일 안에 전액 환불/);
  assert.equal(html.includes(reason), false);
  assert.equal(html.includes("가을은 아직 이르다."), false);
  assert.equal(html.includes("지금 자리에서 실력을 쌓아라."), false);
  assert.match(html, /올해는 옮기는 것보다 실력 쌓는 쪽이 낫다/);

  const open = renderRoom({
    character: "mago",
    state: "pass_active",
    passRemaining: 5,
    suggestedQuestions: [],
    messages: [
      {
        id: "assistant-open",
        role: "assistant",
        conclusion: "결론은 따로 있다.",
        reason,
        locked: false,
        createdAt: "2026-12-04T00:00:02.000Z",
      },
    ],
  });
  assert.match(open, new RegExp(reason));
});

test("상담권이 두 개 이하면 알리고 없으면 선생님 상담으로 보낸다", () => {
  const low = renderRoom({
    character: "todak",
    state: "pass_active",
    passRemaining: 2,
    suggestedQuestions: [],
    messages: [],
  });
  assert.match(low, /남은 질문 2개/);
  assert.match(low, /남은 질문이 2개예요/);

  const enough = renderRoom({
    character: "todak",
    state: "pass_active",
    passRemaining: 3,
    suggestedQuestions: [],
    messages: [],
  });
  assert.match(enough, /남은 질문 3개/);
  assert.equal(enough.includes("남은 질문이 3개예요"), false);

  const empty = renderRoom({
    character: "seonnyeo",
    state: "pass_empty",
    suggestedQuestions: [],
    messages: [],
  });
  assert.match(empty, /href="\/consult"/);
  assert.match(empty, /선생님께 직접 상담/);
  assert.match(empty, /곧 열려요/);
});

test("사주 정보가 없으면 입력 자리를 두고 질문은 열지 않는다", () => {
  const html = renderRoom({
    character: "mago",
    state: "need_birth",
    suggestedQuestions: ["올해 이직해도 될까요?"],
    messages: [],
  });
  assert.match(html, /사주 정보를 먼저 입력해 주세요/);
  assert.match(html, /aria-label="사주 정보 입력"/);
  assert.equal(html.includes("올해 이직해도 될까요?"), false);
});
