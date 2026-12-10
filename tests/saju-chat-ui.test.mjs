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
const characterNames = {
  mago: "새 마고",
  seonnyeo: "새 선녀",
  todak: "새 토닥",
  cheongnam: "새 청남",
  dosa: "새 도사",
  dasibom: "새 다시봄",
};

const page = read("app/(site)/ai-saju/chat/[character]/page.tsx");
const room = read("components/ai-saju/chat/chat-room.tsx");

function renderRoom(props) {
  return renderToStaticMarkup(
    React.createElement(ChatRoom, {
      characterName: characterNames[props.character],
      ...props,
    }),
  );
}

test("월 한도 안내에 비회원 로그인과 회원 상담권 버튼을 보여 준다", () => {
  const props = {
    character: "mago",
    state: "ready",
    messages: [],
    suggestedQuestions: [],
    alert: "monthly_limit",
    purchase: { start() {}, pending: false, message: null },
  };
  const guest = renderRoom({ ...props, isMember: false });
  const member = renderRoom({ ...props, isMember: true });
  const copy =
    /지금은 무료 질문을 잠시 쉬고 있어요\. 상담권으로는 바로 물어볼 수 있어요\./;
  assert.match(guest, copy);
  assert.match(member, copy);
  assert.match(
    guest,
    /href="\/login\?next=\/ai-saju\/chat\/mago"[^>]*>로그인<\/a>/,
  );
  assert.doesNotMatch(guest, /상담권 9,900원/);
  assert.match(member, /<button[^>]*>상담권 9,900원<\/button>/);
  assert.doesNotMatch(member, />로그인<\/a>/);
});

const reason = "가을에 물길을 따라 움직이면 좋아요.";
const validity =
  "입금 확인 후 발급되며, 발급일부터 14일 동안 질문 10개를 쓸 수 있어요.";
const refund =
  "14일 안에 사용한 질문이 없으면 전액, 일부 사용했다면 청약철회 기간 안에 답변을 받지 않은 질문 수에 비례해 환불해 드려요.";

test("잘못된 상담사 키는 찾지 않고 스위치가 꺼지면 풀이로 보낸다", () => {
  assert.match(page, /params: Promise<\{ character: string \}>/);
  assert.match(page, /if \(!isSajuChatCharacterKey\(key\)\) notFound\(\)/);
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
  assert.match(room, /import type \{ SajuChatCharacterKey \}/);
  assert.equal(room.includes("lib/ai-saju/chat/prompt"), false);
});

test("새 상담사 대화방에 해당 이름과 초상을 표시한다", () => {
  for (const [character, name, portrait] of [
    ["cheongnam", characterNames.cheongnam, "cheongnam.png"],
    ["dosa", characterNames.dosa, "dosa.webp"],
    ["dasibom", characterNames.dasibom, "dasibom.png"],
  ]) {
    const html = renderRoom({
      character,
      state: "ready",
      messages: [],
      suggestedQuestions: [],
    });
    assert.ok(html.includes(`>${name}<`));
    assert.equal(html.split(`alt="${name} 이미지"`).length - 1, 2);
    assert.ok(html.includes(`/images/ai-saju/${portrait}`));
    assert.match(html, /AI가 만든 가상 상담사/);
  }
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
  assert.ok(html.includes(refund));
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

  const archive = renderRoom({
    character: "mago",
    state: "free_used",
    suggestedQuestions: ["올해 이직해도 될까요?"],
    readOnly: true,
    isMember: false,
    messages: [
      {
        id: "user-archive",
        role: "user",
        text: "이전 방 질문",
        locked: false,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "assistant-archive",
        role: "assistant",
        conclusion: "올해는 옮기는 것보다 실력 쌓는 쪽이 낫다.",
        reason,
        timing: "가을은 아직 이르다.",
        advice: "지금 자리에서 실력을 쌓아라.",
        locked: true,
        createdAt: "2026-12-01T00:00:01.000Z",
      },
    ],
  });
  assert.match(archive, /이어서 답변 받기/);
  assert.match(archive, /무료 답변 · 한 줄/);
  assert.ok(archive.includes(refund));
  assert.match(archive, /href="\/ai-saju\/chat\/history"/);
  assert.match(archive, /aria-label="대화 목록"/);
  assert.match(archive, /이전 방 질문/);
  assert.equal(archive.includes(reason), false);
  assert.equal(archive.includes("가을은 아직 이르다."), false);
  assert.equal(archive.includes("지금 자리에서 실력을 쌓아라."), false);
  assert.equal(archive.includes('aria-label="질문 입력"'), false);
  assert.equal(archive.includes('aria-label="보내기"'), false);
  assert.equal(archive.includes("삭제"), false);
  assert.equal(archive.includes("사주 정보 입력"), false);
  assert.equal(archive.includes("올해 이직해도 될까요?"), false);
});

test("환불 안내는 남은 질문 0개와 함께 표시하고 구매 안내를 유지한다", () => {
  const props = {
    character: "todak",
    state: "free_used",
    suggestedQuestions: [],
    messages: [],
  };
  const cases = [
    ["refund_pending", "환불을 처리하고 있어요"],
    ["partially_refunded", "남은 질문은 환불되었어요"],
  ];
  for (const [passRefundStatus, notice] of cases) {
    const html = renderRoom({ ...props, passRefundStatus });
    assert.match(html, /남은 질문 0개/);
    assert.ok(html.includes(notice));
    assert.match(html, /상담권 9,900원/);
    assert.doesNotMatch(html, /aria-label="질문 입력"/);
  }

  const noPass = renderRoom(props);
  assert.doesNotMatch(noPass, /남은 질문/);
  assert.match(noPass, /상담권 9,900원/);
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

test("회원 상담권 버튼은 함께 잠기고 비회원에게는 로그인을 안내한다", () => {
  const props = {
    character: "mago",
    state: "free_used",
    suggestedQuestions: [],
    messages: [],
  };
  const purchase = { start() {}, pending: false, message: null };
  const ready = renderRoom({ ...props, purchase });
  const buttons = [
    ...ready.matchAll(/<button\b([^>]*)>상담권 9,900원<\/button>/g),
  ];
  assert.equal(buttons.length, 2);
  for (const [, attributes] of buttons) {
    assert.doesNotMatch(attributes, /\sdisabled=""/);
  }

  const pending = renderRoom({
    ...props,
    purchase: { ...purchase, pending: true },
  });
  assert.equal(
    [
      ...pending.matchAll(
        /<button\b[^>]*\sdisabled=""[^>]*>결제창 여는 중…<\/button>/g,
      ),
    ].length,
    2,
  );

  const cancelled = renderRoom({
    ...props,
    purchase: { ...purchase, message: "결제를 취소했어요." },
  });
  assert.match(cancelled, /role="status"[^>]*>결제를 취소했어요\.<\/p>/);
  for (const state of ["free_used", "pass_empty"]) {
    const guest = renderRoom({ ...props, state, isMember: false, purchase });
    assert.doesNotMatch(guest, /상담권 9,900원/);
    assert.match(guest, /href="\/login\?next=\/ai-saju\/chat\/mago"/);
  }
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
  assert.match(
    html,
    /1년 뒤에 삭제돼요\.<\/p><p>질문과 이 방의 최근 대화, 사주 명식·성별·나이대는 답변을 만들기 위해 AI 업체\(OpenAI, 미국\)로 보내요\. 생년월일 원문은 보내지 않지만, 질문에 직접 적은 내용은 그대로 전달돼요\.<\/p><a href="\/privacy"/,
  );
  assert.match(html, /<button\b[^>]*\bdisabled\b[^>]*>대화 준비 중<\/button>/);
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

test("상담권의 발급일 기준과 환불 범위, 질문 입력창의 개인정보 안내를 표시한다", () => {
  const picker = read("app/(site)/ai-saju/chat/page.tsx");
  const notice =
    "이름·연락처, 다른 사람의 개인정보나 건강처럼 민감한 내용은 적지 마세요.";
  assert.ok(picker.replace(/\s+/g, " ").includes(`9,900원. ${validity}`));
  assert.equal(picker.includes("7일"), false);
  assert.doesNotMatch(picker + room, /결제 후 14일/);
  assert.equal(room.includes("7일"), false);

  for (const state of ["free_used", "pass_empty"]) {
    const html = renderRoom({
      character: "mago",
      state,
      suggestedQuestions: [],
      messages: [],
    });
    assert.ok(html.includes(validity), state);
    assert.ok(html.includes(refund), state);
  }

  for (const state of ["ready", "pass_active"]) {
    const html = renderRoom({
      character: "mago",
      state,
      passRemaining: state === "pass_active" ? 4 : undefined,
      suggestedQuestions: [],
      messages: [],
    });
    assert.match(html, /aria-label="질문 입력"/);
    const noticeAt = html.indexOf(notice);
    const composerAt = html.indexOf('data-chat-composer=""');
    assert.ok(noticeAt >= 0 && composerAt > noticeAt, state);
    assert.equal(html.slice(composerAt).includes(notice), false, state);
    assert.equal(html.includes("0/300"), false, state);
    assert.equal(html.includes("7일"), false, state);
  }

  const counted = renderRoom({
    character: "mago",
    state: "ready",
    suggestedQuestions: [],
    messages: [],
    draftValue: "가".repeat(250),
  });
  assert.ok(counted.includes("250/300"));
  const under = renderRoom({
    character: "mago",
    state: "ready",
    suggestedQuestions: [],
    messages: [],
    draftValue: "가".repeat(249),
  });
  assert.equal(under.includes("249/300"), false);
});

test("대화방은 목록만 스크롤하고 이전 대화는 보조 버튼이다", () => {
  const css = read("app/globals.css");
  const picker = read("app/(site)/ai-saju/chat/page.tsx");
  const tabs = read("components/ai-saju/shell/ai-saju-tabs.tsx");
  assert.match(room, /100dvh/);
  assert.match(room, /data-chat-composer=""/);
  assert.match(room, /visualViewport/);
  assert.equal(room.includes("chatInputFocus"), false);
  assert.match(tabs, /useAiSajuBottomChrome/);
  assert.match(tabs, /data-ai-saju-tabs/);
  assert.equal(tabs.includes('display: "none"'), false);
  assert.match(picker, /variant="secondary"/);
  assert.match(picker, /이전 대화/);
  assert.match(css, /font-size:\s*16px !important/);
  assert.equal(css.includes("user-scalable"), false);
  assert.equal(css.includes("maximum-scale"), false);
});

test("이전 대화 목록은 같은 상담사의 방을 따로 보여 준다", () => {
  const { ChatHistoryView } = load(
    "../components/ai-saju/chat/chat-history-view.tsx",
  );
  const html = renderToStaticMarkup(
    React.createElement(ChatHistoryView, {
      kind: "list",
      reader: "guest",
      characterNames,
      items: [
        {
          id: "thread-new",
          characterKey: "mago",
          createdAt: "2026-12-03T00:00:00.000Z",
          lastUsedAt: "2026-12-03T00:00:00.000Z",
        },
        {
          id: "thread-old",
          characterKey: "mago",
          createdAt: "2026-12-01T00:00:00.000Z",
          lastUsedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      page: 1,
      hasNext: false,
    }),
  );
  assert.match(html, /이 브라우저에서 이용한 대화예요/);
  assert.match(html, /href="\/ai-saju\/chat\/history\?thread=thread-new"/);
  assert.match(html, /href="\/ai-saju\/chat\/history\?thread=thread-old"/);
  assert.equal((html.match(/새 마고/g) || []).length, 2);
  assert.match(html, /href="\/ai-saju\/chat"/);
  assert.equal(html.includes('aria-label="질문 입력"'), false);
  assert.equal(html.includes('aria-label="보내기"'), false);
  assert.equal(html.includes("삭제"), false);
  assert.equal(html.includes(">다음<"), false);

  const none = renderToStaticMarkup(
    React.createElement(ChatHistoryView, { kind: "none" }),
  );
  assert.match(none, /이 브라우저에서 이용한 대화가 없어요/);
  assert.equal(none.includes("삭제"), false);
  assert.equal(none.includes('aria-label="질문 입력"'), false);
});

test("이전 대화 다음 페이지로 이어서 연다", () => {
  const { ChatHistoryView } = load(
    "../components/ai-saju/chat/chat-history-view.tsx",
  );
  const first = renderToStaticMarkup(
    React.createElement(ChatHistoryView, {
      kind: "list",
      reader: "guest",
      characterNames,
      page: 1,
      hasNext: true,
      items: [
        {
          id: "thread-new",
          characterKey: "mago",
          createdAt: "2026-12-03T00:00:00.000Z",
          lastUsedAt: "2026-12-03T00:00:00.000Z",
        },
      ],
    }),
  );
  assert.match(first, /이 브라우저에서 이용한 대화예요/);
  assert.match(first, /href="\/ai-saju\/chat\/history\?page=2"/);
  assert.match(first, />다음</);
  assert.equal(first.includes(">이전<"), false);
  assert.match(first, /href="\/ai-saju\/chat\/history\?thread=thread-new"/);
  assert.equal(first.includes('aria-label="질문 입력"'), false);
  assert.equal(first.includes("삭제"), false);

  const second = renderToStaticMarkup(
    React.createElement(ChatHistoryView, {
      kind: "list",
      reader: "member",
      characterNames,
      page: 2,
      hasNext: false,
      items: [
        {
          id: "thread-old",
          characterKey: "todak",
          createdAt: "2026-12-01T00:00:00.000Z",
          lastUsedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    }),
  );
  assert.match(second, /로그인한 계정의 대화예요/);
  assert.match(second, /href="\/ai-saju\/chat\/history"/);
  assert.match(second, />이전</);
  assert.equal(second.includes(">다음<"), false);
  assert.match(second, /href="\/ai-saju\/chat\/history\?thread=thread-old"/);
  assert.equal(second.includes("삭제"), false);

  const room = {
    characterKey: "mago",
    state: "free_used",
    messages: [],
    passRemaining: null,
    isMember: false,
  };
  const roomNext = renderToStaticMarkup(
    React.createElement(ChatHistoryView, {
      kind: "room",
      characterName: characterNames.mago,
      threadId: "thread-1",
      page: 1,
      hasNext: true,
      room,
    }),
  );
  assert.match(
    roomNext,
    /href="\/ai-saju\/chat\/history\?thread=thread-1&amp;page=2"/,
  );
  assert.match(roomNext, />다음</);
  assert.match(roomNext, />새 마고</);
  assert.match(roomNext, /alt="새 마고 이미지"/);
  assert.equal(roomNext.includes(">이전<"), false);
  assert.equal(roomNext.includes('aria-label="질문 입력"'), false);
  assert.equal(roomNext.includes('aria-label="보내기"'), false);
  assert.equal(roomNext.includes("삭제"), false);

  const roomBack = renderToStaticMarkup(
    React.createElement(ChatHistoryView, {
      kind: "room",
      characterName: characterNames.mago,
      threadId: "thread-1",
      page: 2,
      hasNext: false,
      room,
    }),
  );
  assert.match(roomBack, /href="\/ai-saju\/chat\/history\?thread=thread-1"/);
  assert.match(roomBack, />이전</);
  assert.equal(roomBack.includes("page=2"), false);
  assert.equal(roomBack.includes("삭제"), false);
  assert.equal(roomBack.includes('aria-label="질문 입력"'), false);
});
