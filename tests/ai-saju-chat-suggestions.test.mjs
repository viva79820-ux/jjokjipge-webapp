import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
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
    const found = [
      path,
      `${path}.ts`,
      `${path}.tsx`,
      `${path}/index.ts`,
      `${path}/index.tsx`,
    ].find((item) => existsSync(item) && statSync(item).isFile());
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    if (
      filename
        .replaceAll("\\", "/")
        .endsWith("/lib/ai-saju/latest-member-birth.ts")
    ) {
      const stub = { exports: { loadLatestMemberBirth: async () => null } };
      cache.set(filename, stub);
      return stub.exports;
    }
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
        if (name === "server-only") return {};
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
        if (name === "lunar-javascript") return require(name);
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

const { CHAT_SUGGESTED_QUESTIONS, suggestedQuestions } = load(
  "../lib/ai-saju/chat/suggested.ts",
);
const { ChatRoom } = load("../components/ai-saju/chat/chat-room.tsx");

const expected = {
  mago: [
    "올해 이직해도 될까요?",
    "올해 재물운은 어때요?",
    "가을에 움직여도 될까요?",
    "제 귀인은 누구예요?",
  ],
  seonnyeo: [
    "올해 인연이 올까요?",
    "그 사람과 잘 맞을까요?",
    "재회해도 될까요?",
    "결혼은 어떻게 볼까요?",
  ],
  todak: [
    "요즘 왜 이렇게 힘들까요?",
    "마음을 어떻게 달래죠?",
    "혼자 있어도 괜찮을까요?",
    "어디부터 말하면 돼요?",
  ],
  cheongnam: [
    "올해 전체 흐름은 어때요?",
    "가족 관계가 풀릴까요?",
    "우리 궁합은 어떤가요?",
    "사업을 시작해도 될까요?",
  ],
  dosa: [
    "제게 맞는 일은 뭘까요?",
    "올해 돈이 들어올까요?",
    "이 계약 해도 될까요?",
    "사업을 넓혀도 될까요?",
  ],
  dasibom: [
    "그 사람과 다시 만날까요?",
    "먼저 연락해도 될까요?",
    "이별을 어떻게 정리하죠?",
    "새 인연은 언제 올까요?",
  ],
};

const consultCopy =
  "더 자세한 상담을 원하시면 전문 선생님과 직접 이야기해 보세요.";

function answer(id, question, createdAt) {
  return {
    id,
    role: "assistant",
    conclusion: `${id} 결론`,
    suggestedQuestions: [question],
    locked: false,
    createdAt,
  };
}

function renderRoom(props) {
  return renderToStaticMarkup(
    React.createElement(ChatRoom, {
      character: "mago",
      characterName: "새 마고",
      state: "pass_active",
      passRemaining: 4,
      suggestedQuestions: [],
      messages: [],
      ...props,
    }),
  );
}

test("여섯 상담사 추천 질문은 네 개씩이고 겹치지 않는다", () => {
  const seen = new Set();
  assert.deepEqual(
    Object.keys(CHAT_SUGGESTED_QUESTIONS),
    Object.keys(expected),
  );
  for (const [key, questions] of Object.entries(expected)) {
    assert.deepEqual([...suggestedQuestions(key)], questions, key);
    assert.deepEqual([...CHAT_SUGGESTED_QUESTIONS[key]], questions, key);
    assert.equal(new Set(questions).size, 4, key);
    for (const question of questions) {
      assert.equal(seen.has(question), false, question);
      seen.add(question);
    }
  }
});

test("답변 추천 질문은 버튼이고 마지막 답변 아래에 전화상담 안내가 있다", () => {
  const source = read("components/ai-saju/chat/chat-room.tsx");
  const clickAt = source.indexOf("onClick={() => onAskSuggestion(question)}");
  const answerButton = source.slice(
    source.lastIndexOf("<button", clickAt),
    source.indexOf("</button>", clickAt),
  );
  assert.match(source, /function askSuggestion\(question: string\)/);
  assert.match(source, /onSuggestedQuestion\(question\)/);
  assert.match(source, /send\(question\)/);
  assert.match(answerButton, /<button/);
  assert.match(answerButton, /disabled=\{!asking\}/);
  for (const token of [
    "min-h-11",
    "px-3.5",
    "text-label",
    "font-bold",
    "rounded-full",
    "border-brand",
    "bg-surface",
    "text-brand-deep",
    "disabled:border-border",
    "disabled:text-muted",
  ]) {
    assert.ok(answerButton.includes(token), token);
  }
  assert.match(source, /min-h-6 items-center rounded-full bg-brand-soft/);
  assert.match(source, /href="\/consult"/);
  assert.match(source, /전화상담 보기/);
  assert.ok(source.includes(consultCopy));
  assert.match(source, /text-caption text-muted/);
  assert.match(source, /ml-10 flex flex-wrap items-center gap-2/);

  const first = "첫째 추천";
  const last = "마지막 추천";
  const html = renderRoom({
    messages: [
      answer("first", first, "2026-12-04T00:00:00.000Z"),
      answer("last", last, "2026-12-04T00:00:01.000Z"),
    ],
  });
  for (const question of [first, last]) {
    const button = html.slice(
      html.indexOf(`>${question}</button>`) - 500,
      html.indexOf(`>${question}</button>`),
    );
    assert.match(button, /<button type="button"/);
    for (const token of [
      "min-h-11",
      "px-3.5",
      "text-label",
      "font-bold",
      "rounded-full",
      "border-brand",
      "bg-surface",
      "text-brand-deep",
    ]) {
      assert.ok(button.includes(token), `${question} ${token}`);
    }
  }
  assert.equal(/<li[\s>]/.test(html), false);
  const consultAt = html.indexOf(consultCopy);
  const linkAt = html.indexOf('href="/consult"');
  assert.ok(consultAt > html.indexOf(last), "안내가 마지막 추천 아래에 있다");
  assert.ok(linkAt > consultAt);
  assert.match(html, /href="\/consult"[^>]*>전화상담 보기<\/a>/);
  assert.equal(html.split(consultCopy).length - 1, 1);
  assert.equal(html.includes("first 결론"), true);
  assert.ok(html.indexOf("first 결론") < html.indexOf(consultCopy));
  assert.equal(
    html.slice(0, html.indexOf("last 결론")).includes(consultCopy),
    false,
  );

  const waiting = renderRoom({
    pendingQuestion: "보내는 중",
    messages: [answer("last", last, "2026-12-04T00:00:01.000Z")],
  });
  assert.equal(waiting.includes(consultCopy), false);
  assert.equal(waiting.includes("전화상담 보기"), false);

  const archive = renderRoom({
    readOnly: true,
    messages: [answer("last", last, "2026-12-04T00:00:01.000Z")],
  });
  assert.match(
    archive,
    new RegExp(
      `<li class="inline-flex min-h-6 items-center rounded-full bg-brand-soft px-2\\.5 text-fine font-semibold text-brand-deep">${last}</li>`,
    ),
  );
  assert.equal(archive.includes("<button"), false);
  assert.ok(archive.includes(consultCopy));
  assert.match(archive, /href="\/consult"[^>]*>전화상담 보기<\/a>/);

  const closed = renderRoom({
    state: "free_used",
    inputDisabled: true,
    messages: [answer("last", last, "2026-12-04T00:00:01.000Z")],
  });
  assert.match(
    closed,
    new RegExp(`<button type="button" disabled=""[^>]*>${last}</button>`),
  );
  assert.match(closed, /disabled:border-border/);
  assert.match(closed, /disabled:text-muted/);
});
