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
  assert.match(page, /await connection\(\)/);
  assert.match(page, /loadChatRoom\(key\)/);
  assert.match(page, /<ChatRoomClient/);
  assert.equal(page.includes("inputDisabled"), false);
  assert.equal(page.includes("messages={[]}"), false);
  assert.equal(page.includes('state="ready"'), false);
  assert.equal(page.includes('role: "user"'), false);
  assert.equal(page.includes('role: "assistant"'), false);
  assert.equal(page.includes("lib/ai-saju/chat/prompt"), false);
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
  assert.match(html, /질문을 하나도 안 쓰면 14일 안에 전액 환불/);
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
  assert.match(html, /aria-label="년"/);
  assert.match(html, /aria-label="월"/);
  assert.match(html, /aria-label="일"/);
  assert.match(html, /태어난 시간을 몰라요/);
  assert.match(html, /양력/);
  assert.match(html, /음력/);
  assert.match(html, /여성/);
  assert.match(html, /남성/);
  assert.match(html, /href="\/privacy"/);
  assert.match(html, /이 대화방에서만 쓰고/);
  assert.match(html, /1년 뒤에 삭제돼요/);
  assert.match(html, /<button\b[^>]*\bdisabled\b[^>]*>1\/31 열려요<\/button>/);
  assert.equal(html.includes('name="name"'), false);
  assert.equal(html.includes('name="phone"'), false);
  assert.equal(html.includes("이름"), false);
  assert.equal(html.includes("휴대폰"), false);
  assert.equal(html.includes("올해 이직해도 될까요?"), false);
});

test("추천 질문은 캐릭터마다 suggested.ts와 같다", () => {
  const client = read("components/ai-saju/chat/chat-room-client.tsx");
  const { suggestedQuestions } = load("../lib/ai-saju/chat/suggested.ts");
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
  };
  assert.match(client, /suggestedQuestions\(room\.characterKey\)/);
  assert.equal(page.includes("올해 이직해도 될까요?"), false);
  for (const key of ["mago", "seonnyeo", "todak"]) {
    assert.deepEqual([...suggestedQuestions(key)], expected[key]);
    const html = renderRoom({
      character: key,
      state: "ready",
      inputDisabled: true,
      suggestedQuestions: suggestedQuestions(key),
      messages: [],
    });
    for (const question of expected[key]) {
      assert.equal(html.includes(question), true, `${key} ${question}`);
    }
  }
  const seonnyeo = renderRoom({
    character: "seonnyeo",
    state: "ready",
    inputDisabled: true,
    suggestedQuestions: suggestedQuestions("seonnyeo"),
    messages: [],
  });
  assert.equal(seonnyeo.includes("올해 이직해도 될까요?"), false);
  assert.equal(seonnyeo.includes("요즘 왜 이렇게 힘들까요?"), false);
});

test("상담권 안내는 14일이고 질문 입력창에 개인정보 안내가 있다", () => {
  const picker = read("app/(site)/ai-saju/chat/page.tsx");
  const notice =
    "이름·연락처, 다른 사람의 개인정보나 건강처럼 민감한 내용은 적지 마세요.";
  assert.match(picker, /9,900원 · 질문 10개 · 결제 후 14일/);
  assert.equal(picker.includes("7일"), false);
  assert.match(room, /결제 후 14일/);
  assert.match(room, /질문을 하나도 안 쓰면 14일 안에 전액 환불/);
  assert.equal(room.includes("7일"), false);

  for (const state of ["ready", "pass_active"]) {
    const html = renderRoom({
      character: "mago",
      state,
      passRemaining: state === "pass_active" ? 4 : undefined,
      suggestedQuestions: [],
      messages: [],
    });
    assert.match(html, /aria-label="질문 입력"/);
    assert.ok(html.includes(notice), state);
    assert.equal(html.includes("7일"), false, state);
  }
});
