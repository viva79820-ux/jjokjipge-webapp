import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const RealFormData = globalThis.FormData;
globalThis.FormData = function FormData() {
  return new RealFormData();
};

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { installClassDom, textOf } = require("./classes-dom.mjs");

const root = new URL("..", import.meta.url);
const hiddenReason = "숨은이유고유문장";
const question = "올해 이직해도 될까요?";
const threadId = "10000000-0000-4000-8000-000000000001";
const reopenedThreadId = "10000000-0000-4000-8000-000000000002";

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

function load(specifier, adapters) {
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
        if (Object.prototype.hasOwnProperty.call(adapters, name)) {
          return adapters[name];
        }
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

const harness = {
  calls: [],
  requestIds: [],
  sendError: null,
  sendGate: null,
  startGate: null,
  sendResult: { ok: false, error: "invalid" },
  startResult: { ok: false, error: "invalid" },
  reopenResult: null,
  checkoutRequests: [],
  paymentWindows: [],
  kcpMethod: null,
  kcpOrders: [],
  kcpCheckouts: [],
  formPosts: [],
  kcpOrderResult: { ok: false, error: "order_failed" },
  kcpCheckoutResult: { ok: false, message: "카드 결제창을 열지 못했어요." },
};

const actions = {
  async sendChatQuestionAction(characterKey, threadId, text, requestId) {
    harness.calls.push({ type: "send", characterKey, threadId, text });
    harness.requestIds.push(requestId);
    if (harness.sendError) throw harness.sendError;
    if (harness.sendGate) await harness.sendGate;
    return harness.sendResult;
  },
  async startChatThreadAction(characterKey, gender, birth) {
    harness.calls.push({ type: "start", characterKey, gender, birth });
    if (harness.startGate) await harness.startGate;
    return harness.startResult;
  },
  async reopenChatRoomAction(characterKey) {
    harness.calls.push({ type: "reopen", characterKey });
    return harness.reopenResult;
  },
};

const { ChatRoomClient } = load(
  "../components/ai-saju/chat/chat-room-client.tsx",
  {
    "@/lib/ai-saju/chat/actions": actions,
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/lib/ai-saju/chat/pass-order-actions": {
      async createSajuChatPassOrder(key) {
        harness.checkoutRequests.push(key);
        return { ok: true, paymentId: `mock-${key}`, amount: 9876 };
      },
      async createSajuChatKcpPassOrder(key) {
        harness.kcpOrders.push(key);
        return harness.kcpOrderResult;
      },
    },
    "@/lib/ai-saju/chat/kcp-checkout-actions": {
      async getSajuChatKcpCheckoutMethod() {
        return harness.kcpMethod;
      },
      async startSajuChatKcpCheckout(input) {
        harness.kcpCheckouts.push(input);
        return harness.kcpCheckoutResult;
      },
    },
    "@/lib/payments/portone-client": {
      requestSajuChatPassPayment(input) {
        return new Promise((respond) => {
          harness.paymentWindows.push({ input, respond });
        });
      },
    },
  },
);

function room(patch = {}) {
  return {
    characterKey: "mago",
    threadId,
    state: "ready",
    messages: [],
    passRemaining: null,
    isMember: true,
    ...patch,
  };
}

function lockedMessages() {
  return [
    {
      id: "user-1",
      role: "user",
      text: question,
      locked: false,
      createdAt: "2026-12-04T00:00:00.000Z",
    },
    {
      id: "assistant-1",
      role: "assistant",
      conclusion: "올해는 서두르지 않는 편이 좋아요",
      reason: hiddenReason,
      timing: "가을은 아직 이르다.",
      advice: "지금 자리에서 실력을 쌓아라.",
      locked: true,
      createdAt: "2026-12-04T00:00:01.000Z",
    },
  ];
}

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes || []) walk(child, visit);
}

function find(node, predicate) {
  let found = null;
  walk(node, (item) => {
    if (!found && predicate(item)) found = item;
  });
  return found;
}

function markup(initial) {
  return renderToStaticMarkup(React.createElement(ChatRoomClient, { initial }));
}

const page = read("app/(site)/ai-saju/chat/[character]/page.tsx");
const clientSource = read("components/ai-saju/chat/chat-room-client.tsx");
const roomSource = read("components/ai-saju/chat/chat-room.tsx");

test("대화 페이지는 쿠키를 읽기 전에 연결을 끊고 세그먼트 설정을 두지 않는다", () => {
  assert.match(page, /<Suspense/);
  assert.match(page, /대화를 준비하고 있어요/);
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(page, /if \(!isSajuChatCharacterKey\(key\)\) notFound\(\)/);
  const route = page.slice(page.indexOf("async function ChatRoute"));
  const connectionAt = route.indexOf("await connection()");
  const loadAt = route.indexOf("loadChatRoom(key)");
  assert.ok(connectionAt >= 0 && loadAt > connectionAt);
  assert.equal(
    /\bexport const (dynamic|revalidate|runtime|fetchCache|dynamicParams|preferredRegion|maxDuration)\b/.test(
      page,
    ),
    false,
  );
  assert.equal(page.includes("inputDisabled"), false);
  assert.equal(page.includes("1/31 열려요"), false);
  assert.match(clientSource, /useTransition\(/);
  assert.match(clientSource, /sendChatQuestionAction/);
  assert.match(clientSource, /startChatThreadAction/);
  assert.match(roomSource, /scrollIntoView\(\{ block: "end" \}\)/);
});

test("잠긴 말풍선은 이유를 숨기고 회원 여부에 따라 버튼을 가른다", () => {
  const guest = markup(
    room({
      state: "free_used",
      isMember: false,
      messages: lockedMessages(),
    }),
  );
  assert.match(guest, /이어서 답변 받기/);
  assert.match(guest, /href="\/login\?next=\/ai-saju\/chat\/mago"/);
  assert.equal(
    new URL(
      "/login?next=/ai-saju/chat/mago",
      "https://angelsaju.com",
    ).searchParams.get("next"),
    "/ai-saju/chat/mago",
  );
  assert.equal(guest.includes(hiddenReason), false);
  assert.equal(guest.includes("가을은 아직 이르다."), false);
  assert.equal(guest.includes("지금 자리에서 실력을 쌓아라."), false);
  assert.equal(guest.includes("상담권 9,900원"), false);

  const member = markup(
    room({
      state: "free_used",
      isMember: true,
      messages: lockedMessages(),
    }),
  );
  assert.match(member, /이어서 답변 받기/);
  assert.match(member, /상담권 9,900원/);
  assert.equal(member.includes('href="/login?next=/ai-saju/chat/mago"'), false);
  assert.equal(member.includes(hiddenReason), false);
});

test("무료 질문을 쓴 뒤 맨 아래 안내는 회원 여부에 따라 갈린다", () => {
  const loginHref = "/login?next=/ai-saju/chat/mago";
  const guest = markup(
    room({
      state: "free_used",
      isMember: false,
      messages: lockedMessages(),
    }),
  );
  const guestBottom = composerOf(guest);
  assert.match(
    guestBottom,
    /이어지는 답과 질문은 회원 로그인 뒤 상담권으로 볼 수 있어요\./,
  );
  assert.match(guestBottom, /href="\/login\?next=\/ai-saju\/chat\/mago"/);
  assert.match(guestBottom, />로그인</);
  assert.equal(
    new URL(loginHref, "https://angelsaju.com").searchParams.get("next"),
    "/ai-saju/chat/mago",
  );
  assert.equal(guestBottom.includes("상담권 9,900원"), false);

  const member = markup(
    room({
      state: "free_used",
      isMember: true,
      messages: lockedMessages(),
    }),
  );
  const memberBottom = composerOf(member);
  assert.match(memberBottom, /상담권으로 이어서 물어볼 수 있어요\./);
  assert.match(memberBottom, /상담권 9,900원/);
  assert.doesNotMatch(memberBottom, /\sdisabled=""/);
  assert.equal(memberBottom.includes(loginHref), false);
  assert.equal(memberBottom.includes(">로그인<"), false);
});

function composerOf(html) {
  const marker = 'data-chat-composer=""';
  const at = html.indexOf(marker);
  assert.ok(at >= 0);
  return html.slice(at);
}

test("사주 폼은 제출을 받으면 대화 버튼을 켜고 글자 수를 보여 준다", () => {
  const birth = markup(room({ state: "need_birth" }));
  assert.match(birth, /이 사주로 대화하기/);
  assert.equal(birth.includes("1/31 열려요"), false);

  const ready = markup(room());
  assert.equal(ready.includes("0/300"), false);
  assert.match(ready, /질문을 입력해 주세요/);
});

function resetHarness() {
  harness.calls.length = 0;
  harness.requestIds.length = 0;
  harness.sendError = null;
  harness.checkoutRequests.length = 0;
  harness.paymentWindows.length = 0;
  harness.kcpMethod = null;
  harness.kcpOrders.length = 0;
  harness.kcpCheckouts.length = 0;
  harness.formPosts.length = 0;
  harness.kcpOrderResult = { ok: false, error: "order_failed" };
  harness.kcpCheckoutResult = {
    ok: false,
    message: "카드 결제창을 열지 못했어요.",
  };
  harness.sendGate = null;
  harness.startGate = null;
  harness.sendResult = { ok: false, error: "invalid" };
  harness.startResult = { ok: false, error: "invalid" };
  harness.reopenResult = null;
}

async function mount(initial, paymentMethod, prepare) {
  resetHarness();
  prepare?.();
  const document = installClassDom();
  const scrolls = [];
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = createElement(tag);
    element.scrollIntoView = (options) => {
      scrolls.push(options || null);
    };
    element.remove = () => {
      element.parentNode?.removeChild(element);
    };
    if (String(tag).toLowerCase() === "dialog") {
      element.showModal = () => {
        element.open = true;
      };
      element.close = () => {
        element.open = false;
      };
    }
    if (String(tag).toLowerCase() === "form") {
      element.submit = () => {
        harness.formPosts.push({
          action: element.action,
          method: element.method,
          fields: Object.fromEntries(
            (element.childNodes || [])
              .filter((node) => node.tagName === "INPUT")
              .map((node) => [node.name, node.value]),
          ),
        });
      };
    }
    return element;
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const { act } = React;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(ChatRoomClient, { initial, paymentMethod }),
    );
  });
  const labeled = (label) =>
    find(container, (node) => node.getAttribute?.("aria-label") === label);
  const buttonText = (label) =>
    find(
      container,
      (node) => node.tagName === "BUTTON" && textOf(node).includes(label),
    );
  const typeInto = async (node, value) => {
    await act(async () => {
      if (node.tagName === "INPUT" && !node.type) node.type = "text";
      node.value = value;
      node.dispatchEvent({ type: "input", bubbles: true });
      node.dispatchEvent({ type: "change", bubbles: true });
    });
  };
  const submitControl = async (node) => {
    let form = node.parentNode;
    while (form && form.tagName !== "FORM") form = form.parentNode;
    await act(async () => {
      node.dispatchEvent({ type: "click", bubbles: true });
      form?.dispatchEvent({ type: "submit", bubbles: true, cancelable: true });
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  };
  const submitQuestion = async () => {
    const input = labeled("질문 입력");
    let form = input.parentNode;
    while (form && form.tagName !== "FORM") form = form.parentNode;
    await act(async () => {
      form.dispatchEvent({ type: "submit", bubbles: true, cancelable: true });
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  };
  return {
    act,
    container,
    scrolls,
    labeled,
    buttonText,
    typeInto,
    submitQuestion,
    submitControl,
    text: () => textOf(container),
    async click(node) {
      await act(async () => {
        node.dispatchEvent({ type: "click", bubbles: true });
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

test("질문 오류 코드는 문구와 버튼을 보여주고 실패하면 질문을 되돌린다", async () => {
  const cases = [
    {
      error: "need_login",
      isMember: false,
      text: "이어지는 답은 회원 로그인 뒤 상담권으로 볼 수 있어요.",
      login: "/login?next=/ai-saju/chat/mago",
    },
    {
      error: "free_used",
      isMember: true,
      text: "상담권으로 이어서 물어볼 수 있어요.",
      pass: true,
    },
    {
      error: "pass_empty",
      isMember: true,
      text: "상담권 질문을 모두 썼어요.",
      pass: true,
      consult: true,
    },
    {
      error: "invalid",
      isMember: true,
      text: "질문은 1~300자로 적어 주세요.",
      typed: "가".repeat(301),
    },
    {
      error: "disabled",
      isMember: true,
      text: "지금은 대화를 쓸 수 없어요.",
    },
    {
      error: "ai_failed",
      isMember: true,
      text: "답을 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요.",
      restore: true,
    },
    {
      error: "thread_unavailable",
      isMember: true,
      text: "이 대화방에 질문을 보낼 수 없어요. 대화방을 다시 열어 주세요.",
      restore: true,
    },
  ];

  for (const item of cases) {
    const view = await mount(room({ isMember: item.isMember }));
    harness.sendResult = { ok: false, error: item.error };
    const typed = item.typed || question;
    if (item.typed) {
      await view.typeInto(view.labeled("질문 입력"), typed);
      await view.submitQuestion();
    } else {
      await view.click(view.buttonText(question));
    }
    assert.equal(harness.calls.length, 1, item.error);
    assert.equal(harness.calls[0].text, typed, item.error);
    assert.equal(harness.calls[0].characterKey, "mago");
    assert.equal(harness.calls[0].threadId, threadId);
    const html = view.text();
    assert.ok(html.includes(item.text), `${item.error} :: ${html}`);
    if (item.login) {
      const link = find(
        view.container,
        (node) =>
          node.tagName === "A" && node.getAttribute?.("href") === item.login,
      );
      assert.ok(link, item.error);
      assert.equal(
        new URL(item.login, "https://angelsaju.com").searchParams.get("next"),
        "/ai-saju/chat/mago",
      );
    }
    if (item.pass) {
      const pass = view.buttonText("상담권 9,900원");
      assert.equal(pass.disabled, false, item.error);
    }
    if (item.consult) {
      const consult = find(
        view.container,
        (node) =>
          node.tagName === "A" && node.getAttribute?.("href") === "/consult",
      );
      assert.ok(consult, item.error);
    }
    if (item.restore) {
      assert.equal(view.labeled("질문 입력").value, typed);
    }
    assert.equal(html.includes("생각하는 중"), false, item.error);
    await view.unmount();
  }
});

test("열린 상담권 대화방에서 소진이나 환불 응답을 받으면 질문 입력을 닫는다", async () => {
  const cases = [
    ["pass_empty", "상담권이 끝났어요"],
    ["free_used", "상담권으로 이어서 물어볼 수 있어요."],
  ];
  for (const [error, notice] of cases) {
    const history = "기존 대화입니다.";
    const view = await mount(
      room({
        state: "pass_active",
        passRemaining: 2,
        messages: [{ id: "previous", role: "user", text: history }],
      }),
    );
    try {
      const input = view.labeled("질문 입력");
      assert.equal(input.disabled, false, error);
      assert.ok(view.text().includes("남은 질문 2개"), error);

      harness.sendResult = { ok: false, error };
      await view.typeInto(input, question);
      await view.submitQuestion();

      const text = view.text();
      assert.ok(text.includes(notice), error);
      assert.ok(text.includes(history), error);
      assert.ok(!text.includes("남은 질문"), error);
      assert.ok(!view.labeled("질문 입력"), error);
      assert.equal(harness.calls.length, 1, error);
    } finally {
      await view.unmount();
    }
  }
});

test("방을 다시 열어도 작성한 질문은 남고 새로 눌러야 전송한다", async () => {
  const view = await mount(room());
  const draft = `  ${question}  `;
  harness.sendResult = { ok: false, error: "thread_unavailable" };
  await view.typeInto(view.labeled("질문 입력"), draft);
  await view.submitQuestion();
  assert.equal(view.labeled("질문 입력").value, draft);
  assert.equal(view.labeled("보내기").disabled, true);
  await view.submitQuestion();
  assert.equal(harness.calls.length, 1);

  harness.reopenResult = {
    ok: true,
    room: room({ threadId: reopenedThreadId }),
  };
  await view.click(view.buttonText("대화방 다시 열기"));
  assert.equal(view.labeled("질문 입력").value, draft);
  assert.equal(view.labeled("보내기").disabled, false);
  assert.deepEqual(harness.calls, [
    { type: "send", characterKey: "mago", threadId, text: question },
    { type: "reopen", characterKey: "mago" },
  ]);

  harness.sendResult = { ok: true, room: room({ threadId: reopenedThreadId }) };
  await view.submitQuestion();
  assert.deepEqual(harness.calls[2], {
    type: "send",
    characterKey: "mago",
    threadId: reopenedThreadId,
    text: question,
  });
  assert.equal(view.labeled("질문 입력").value, "");
  await view.unmount();
});

test("상담권 결제 취소 후 같은 주문으로 다시 열고 일치하는 ID로 복귀한다", async () => {
  const view = await mount(room({ state: "free_used" }), "portone_test");
  const navigations = [];
  const originalLocation = window.location;
  window.location = {
    origin: "https://example.test",
    assign: (url) => navigations.push(url.toString()),
  };
  try {
    const buttons = [];
    walk(view.container, (node) => {
      if (
        node.tagName === "BUTTON" &&
        textOf(node).includes("상담권 9,900원")
      ) {
        buttons.push(node);
      }
    });
    assert.equal(buttons.length, 2);
    await view.act(async () => {
      for (const button of buttons) {
        button.dispatchEvent({ type: "click", bubbles: true });
      }
    });
    assert.equal(harness.checkoutRequests.length, 1);
    assert.equal(harness.paymentWindows.length, 1);
    assert.ok(buttons.every((button) => button.disabled));

    const [first] = harness.paymentWindows;
    const redirectUrl =
      "https://example.test/ai-saju/chat/pay/return?character=mago";
    assert.deepEqual(first.input, {
      paymentId: `mock-${harness.checkoutRequests[0]}`,
      orderName: "AI 사주 대화 상담권",
      amount: 9876,
      redirectUrl,
    });
    await view.act(async () =>
      first.respond({ ok: false, reason: "cancelled" }),
    );
    assert.match(view.text(), /결제를 취소했어요/);
    assert.ok(buttons.every((button) => !button.disabled));

    await view.click(buttons[1]);
    const second = harness.paymentWindows[1];
    assert.deepEqual(second.input, first.input);
    assert.equal(harness.checkoutRequests[1], harness.checkoutRequests[0]);
    await view.act(async () =>
      second.respond({ ok: true, paymentId: "other" }),
    );
    assert.deepEqual(navigations, []);
    assert.match(view.text(), /결제 정보를 확인하지 못했어요/);

    await view.click(buttons[0]);
    await view.act(async () =>
      harness.paymentWindows[2].respond({
        ok: true,
        paymentId: first.input.paymentId,
      }),
    );
    assert.deepEqual(navigations, [
      `${redirectUrl}&paymentId=${first.input.paymentId}`,
    ]);
  } finally {
    window.location = originalLocation;
    await view.unmount();
  }
});

test("무료 질문 하루 제한은 안내와 버튼을 보여주고 질문을 입력창에 남긴다", async () => {
  const copy =
    "이 네트워크에서 최근 24시간 무료 질문이 많아요. 00시 08분부터 다시 쓸 수 있어요.";
  const error = { code: "free_limit", retryAt: "2026-12-04T15:08:00.000Z" };
  const loginHref = "/login?next=/ai-saju/chat/mago";
  const collapsed = (text) => text.replace(/\s+/g, " ");

  const guest = await mount(room({ isMember: false }));
  harness.sendResult = { ok: false, error };
  await guest.click(guest.buttonText(question));
  const guestText = guest.text();
  assert.ok(collapsed(guestText).includes(copy), guestText);
  const link = find(
    guest.container,
    (node) => node.tagName === "A" && node.getAttribute?.("href") === loginHref,
  );
  assert.ok(link);
  assert.match(textOf(link), /로그인/);
  assert.equal(
    new URL(loginHref, "https://angelsaju.com").searchParams.get("next"),
    "/ai-saju/chat/mago",
  );
  assert.equal(guest.labeled("질문 입력").value, question);
  assert.equal(guestText.includes("상담권 9,900원"), false);
  assert.equal(guestText.includes("생각하는 중"), false);
  await guest.unmount();

  const member = await mount(room({ isMember: true }));
  harness.sendResult = { ok: false, error };
  await member.click(member.buttonText(question));
  const memberText = member.text();
  assert.ok(collapsed(memberText).includes(copy), memberText);
  const pass = member.buttonText("상담권 9,900원");
  assert.equal(pass.disabled, false);
  assert.equal(member.labeled("질문 입력").value, question);
  const memberLink = find(
    member.container,
    (node) => node.tagName === "A" && node.getAttribute?.("href") === loginHref,
  );
  assert.equal(memberLink, null);
  assert.equal(memberText.includes("로그인"), false);
  assert.equal(memberText.includes("생각하는 중"), false);
  await member.unmount();
});

test("보내는 동안 질문과 생각을 보여주고 입력과 버튼을 막는다", async () => {
  let release;
  const view = await mount(room());
  harness.sendGate = new Promise((resolve) => {
    release = resolve;
  });
  harness.sendResult = {
    ok: true,
    room: room({
      threadId: "thread-1",
      messages: [
        {
          id: "user-1",
          role: "user",
          text: question,
          locked: false,
          createdAt: "2026-12-04T00:00:00.000Z",
        },
        {
          id: "assistant-1",
          role: "assistant",
          conclusion: "올해는 서두르지 않는 편이 좋아요",
          reason: "이유는 따로 있다",
          locked: false,
          createdAt: "2026-12-04T00:00:01.000Z",
        },
      ],
    }),
  };
  const beforeScroll = view.scrolls.length;
  await view.click(view.buttonText(question));
  assert.match(view.text(), new RegExp(question));
  assert.match(view.text(), /생각하는 중…/);
  assert.equal(view.labeled("질문 입력").disabled, true);
  assert.equal(view.buttonText(question).disabled, true);
  assert.equal(view.labeled("보내기").disabled, true);
  await view.act(async () => {
    release();
    await harness.sendGate;
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  assert.equal(view.text().includes("생각하는 중"), false);
  assert.match(view.text(), /올해는 서두르지 않는 편이 좋아요/);
  assert.equal(view.labeled("질문 입력").disabled, false);
  assert.ok(view.scrolls.length > beforeScroll);
  assert.ok(view.scrolls.every((item) => item && item.block === "end"));
  await view.unmount();
});

test("네트워크 실패는 ID를 유지하고 차감이 복구됐으면 다음 전송에 새 ID를 쓴다", async () => {
  const view = await mount(room({ state: "pass_active", passRemaining: 2 }));
  try {
    harness.sendError = new Error("network");
    await view.typeInto(view.labeled("질문 입력"), question);
    await view.submitQuestion();
    assert.equal(view.labeled("질문 입력").value, question);
    assert.match(view.text(), /답을 만들지 못했어요/);
    const [first] = harness.requestIds;
    assert.match(first, /^[0-9a-f-]{36}$/);

    harness.sendError = null;
    harness.sendResult = { ok: false, error: "released" };
    await view.submitQuestion();
    assert.equal(harness.requestIds[1], first);
    assert.match(
      view.text(),
      /질문권은 차감되지 않았어요\. 다시 보내 주세요\./,
    );

    harness.sendResult = {
      ok: true,
      room: room({ state: "pass_active", passRemaining: 1 }),
    };
    await view.submitQuestion();
    assert.notEqual(harness.requestIds[2], first);
    assert.equal(view.labeled("질문 입력").value, "");
  } finally {
    await view.unmount();
  }
});

test("빈 질문은 보내지 않는다", async () => {
  const view = await mount(room());
  await view.typeInto(view.labeled("질문 입력"), "   ");
  await view.submitQuestion();
  assert.equal(harness.calls.length, 0);
  assert.equal(view.labeled("보내기").disabled, true);
  await view.typeInto(view.labeled("질문 입력"), "안녕");
  assert.equal(view.text().includes("2/300"), false);
  await view.unmount();
});

test("사주 등록이 되면 방을 바꾸고 실패 문구를 보여 준다", async () => {
  const view = await mount(room({ state: "need_birth", isMember: false }));
  const fields = [
    ["년", "1992"],
    ["월", "8"],
    ["일", "15"],
    ["시", "14"],
    ["분", "30"],
  ];
  for (const [label, value] of fields) {
    await view.typeInto(view.labeled(label), value);
  }
  const female = find(
    view.container,
    (node) =>
      node.tagName === "INPUT" &&
      (node.name === "gender" || node.getAttribute?.("name") === "gender") &&
      (node.value === "female" || node.getAttribute?.("value") === "female"),
  );
  assert.ok(female, view.text());
  female.checked = true;
  await view.click(female);
  harness.startResult = {
    ok: true,
    room: room({ state: "ready", threadId: "thread-1" }),
  };
  await view.submitControl(view.buttonText("이 사주로 대화하기"));
  assert.equal(harness.calls.length, 1, view.text());
  assert.equal(harness.calls[0].type, "start");
  assert.equal(harness.calls[0].gender, "female");
  assert.deepEqual(harness.calls[0].birth, {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
  });
  assert.equal(view.text().includes("이 사주로 대화하기"), false);
  assert.equal(
    view.labeled("질문 입력").getAttribute("placeholder"),
    "질문을 입력해 주세요",
  );
  await view.unmount();

  const failed = await mount(room({ state: "need_birth" }));
  harness.startResult = { ok: false, error: "disabled" };
  for (const [label, value] of fields) {
    await failed.typeInto(failed.labeled(label), value);
  }
  const male = find(
    failed.container,
    (node) =>
      node.tagName === "INPUT" &&
      (node.name === "gender" || node.getAttribute?.("name") === "gender") &&
      (node.value === "male" || node.getAttribute?.("value") === "male"),
  );
  assert.ok(male, failed.text());
  male.checked = true;
  await failed.click(male);
  await failed.submitControl(failed.buttonText("이 사주로 대화하기"));
  assert.match(failed.text(), /지금은 대화를 쓸 수 없어요/);
  await failed.unmount();
});

test("KCP가 없으면 상담권 버튼은 무통장 주문만 연다", async () => {
  const view = await mount(room({ state: "free_used" }));
  await view.click(view.buttonText("상담권 9,900원"));
  assert.match(view.text(), /상담권 무통장입금 주문/);
  assert.equal(view.text().includes("카드 결제"), false);
  assert.deepEqual(harness.kcpOrders, []);
  await view.unmount();
});

test("KCP 상담권은 카드 결제창으로만 보내고 무통장 주문 창을 같이 열지 않는다", async () => {
  const orderId = "10000000-0000-4000-8000-000000000009";
  const orderNo = `c${orderId.replaceAll("-", "")}`;
  const view = await mount(room({ state: "free_used" }), undefined, () => {
    harness.kcpMethod = "kcp_test";
    harness.kcpOrderResult = {
      ok: true,
      orderId,
      orderNo,
      amount: 9900,
      productName: "AI 사주 대화 상담권",
    };
    harness.kcpCheckoutResult = {
      ok: true,
      payUrl: "https://test-brpay.kcp.co.kr/mock",
      fields: {
        approval_key: "fixture-approval",
        ordr_idxx: orderNo,
        shop_user_id: "member",
      },
    };
  });
  window.matchMedia = () => ({
    matches: false,
    media: "",
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  try {
    await view.click(view.buttonText("상담권 9,900원"));
    assert.match(view.text(), /상담권 결제/);
    assert.match(view.text(), /카드 결제/);
    assert.match(view.text(), /무통장입금/);
    assert.match(view.text(), /테스트 결제 · 실제 청구 없음/);
    assert.equal(view.text().includes("상담권 무통장입금 주문"), false);

    await view.click(view.buttonText("카드 결제"));
    assert.equal(harness.kcpOrders.length, 1);
    assert.deepEqual(harness.kcpCheckouts, [{ orderId, device: "mobile" }]);
    assert.equal(view.text().includes("상담권 무통장입금 주문"), false);
    assert.equal(view.text().includes("무통장입금"), false);
    assert.deepEqual(harness.formPosts, [
      {
        action: "https://test-brpay.kcp.co.kr/mock",
        method: "POST",
        fields: {
          approval_key: "fixture-approval",
          ordr_idxx: orderNo,
          shop_user_id: "member",
        },
      },
    ]);
  } finally {
    await view.unmount();
  }
});
