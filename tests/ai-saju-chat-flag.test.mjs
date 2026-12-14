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

function load(specifier, extras = {}) {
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
        if (name === "react" || name === "react/jsx-runtime")
          return require(name);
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
        if (name === "lucide-react") return { Info: () => null };
        if (name === "next/navigation") return extras.navigation;
        if (name === "next/server") return extras.server;
        if (extras.modules && extras.modules[name]) return extras.modules[name];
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

function redirectError(path) {
  const error = new Error(`redirect ${path}`);
  error.redirect = path;
  return error;
}

const navigation = {
  redirect(path) {
    throw redirectError(path);
  },
  notFound() {
    const error = new Error("notFound");
    error.notFound = true;
    throw error;
  },
};

let roomLoads = 0;
const characterNames = {
  mago: "새 마고",
  seonnyeo: "새 선녀",
  todak: "새 토닥",
  cheongnam: "새 청남",
  dosa: "새 도사",
  dasibom: "새 다시봄",
};
const namesModule = { getSajuCharacterNames: async () => characterNames };
const characterPage = load("../app/(site)/ai-saju/chat/[character]/page.tsx", {
  navigation,
  server: { connection: async () => {} },
  modules: {
    "@/lib/ai-saju/character-names": namesModule,
    "@/components/ai-saju/chat/chat-room-client": {
      ChatRoomClient: () => null,
    },
    "@/lib/ai-saju/chat/service": {
      async loadChatRoom(key) {
        roomLoads += 1;
        return { characterKey: key };
      },
    },
  },
});
const chatPage = load("../app/(site)/ai-saju/chat/page.tsx", {
  navigation,
  server: { connection: async () => {} },
  modules: {
    "@/lib/ai-saju/character-names": namesModule,
    "@/lib/ai-saju/chat/pass-history": {
      loadChatPassHistory: async () => ({ kind: "login" }),
    },
    "@/lib/ai-saju/chat/service": {
      loadChatHistory: async () => ({ ok: true, reader: "none", items: [] }),
    },
    "@/components/ai-saju/chat/chat-pass-purchase-entry": {
      ChatPassPurchaseEntry: () => null,
    },
  },
});

let historyLoads = 0;
let historyRoomLoads = 0;
let historyArgs = [];
const historyPage = load("../app/(site)/ai-saju/chat/history/page.tsx", {
  navigation,
  server: { connection: async () => {} },
  modules: {
    "@/lib/ai-saju/character-names": namesModule,
    "@/components/ai-saju/chat/chat-history-view": {
      ChatHistoryView: () => null,
    },
    "@/lib/ai-saju/chat/service": {
      async loadChatHistory(page) {
        historyLoads += 1;
        historyArgs.push(page);
        return { ok: true, reader: "none", items: [] };
      },
      async loadChatHistoryRoom(threadId, page) {
        historyRoomLoads += 1;
        historyArgs.push(threadId, page);
        return { ok: true, reader: "none", room: null };
      },
    },
  },
});

async function withFlags(enabled, chat, run) {
  const previous = process.env.AI_SAJU_ENABLED;
  const previousChat = process.env.AI_SAJU_CHAT_ENABLED;
  if (enabled === undefined) delete process.env.AI_SAJU_ENABLED;
  else process.env.AI_SAJU_ENABLED = enabled;
  if (chat === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
  else process.env.AI_SAJU_CHAT_ENABLED = chat;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.AI_SAJU_ENABLED;
    else process.env.AI_SAJU_ENABLED = previous;
    if (previousChat === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
    else process.env.AI_SAJU_CHAT_ENABLED = previousChat;
  }
}

async function renderChat() {
  try {
    return {
      html: renderToStaticMarkup(await chatPage.default()),
    };
  } catch (error) {
    if (error.redirect) return { redirect: error.redirect };
    throw error;
  }
}

async function openCharacter(character) {
  roomLoads = 0;
  const params = Promise.resolve({ character });
  let element;
  try {
    element = characterPage.default({ params });
  } catch (error) {
    if (error.redirect) return { redirect: error.redirect, loads: roomLoads };
    throw error;
  }
  const child = element.props.children;
  try {
    await child.type(child.props);
  } catch (error) {
    if (error.notFound) return { notFound: true, loads: roomLoads };
    if (error.redirect) return { redirect: error.redirect, loads: roomLoads };
    throw error;
  }
  return { opened: true, loads: roomLoads };
}

async function openHistory(thread, page) {
  historyLoads = 0;
  historyRoomLoads = 0;
  historyArgs = [];
  const search = {};
  if (thread) search.thread = thread;
  if (page != null) search.page = page;
  const searchParams = Promise.resolve(search);
  let element;
  try {
    element = historyPage.default({ searchParams });
  } catch (error) {
    if (error.redirect) {
      return {
        redirect: error.redirect,
        loads: historyLoads,
        roomLoads: historyRoomLoads,
      };
    }
    throw error;
  }
  const child = element.props.children;
  try {
    await child.type(child.props);
  } catch (error) {
    if (error.redirect) {
      return {
        redirect: error.redirect,
        loads: historyLoads,
        roomLoads: historyRoomLoads,
      };
    }
    throw error;
  }
  return {
    opened: true,
    loads: historyLoads,
    roomLoads: historyRoomLoads,
  };
}

test("대화 안내와 대화방 입장은 두 스위치로 갈린다", async () => {
  const picker = read("app/(site)/ai-saju/chat/page.tsx");
  const room = read("app/(site)/ai-saju/chat/[character]/page.tsx");
  const actions = read("lib/ai-saju/chat/actions.ts");
  const route = room.slice(room.indexOf("async function ChatRoute"));
  const chatGate = route.indexOf(
    'if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat")',
  );
  const loadAt = route.indexOf("loadChatRoom(key)");
  assert.ok(chatGate >= 0 && chatGate < loadAt);
  assert.match(picker, /대화 · 준비 중/);
  assert.match(picker, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  for (const name of ["startChatThreadAction", "sendChatQuestionAction"]) {
    const body = actions.slice(actions.indexOf(`function ${name}`));
    const gate = body.indexOf("isAiSajuChatEnabled()");
    const call = body.indexOf(
      name.startsWith("start") ? "openChatThread(" : "askChatQuestion(",
    );
    assert.ok(gate >= 0 && call > gate, name);
  }

  await withFlags(undefined, undefined, async () => {
    assert.deepEqual(await renderChat(), { redirect: "/ai-saju" });
  });
  await withFlags(undefined, "1", async () => {
    assert.deepEqual(await renderChat(), { redirect: "/ai-saju" });
  });
  const reportOnly = await withFlags("1", undefined, () => renderChat());
  assert.match(reportOnly.html, />대화 · 준비 중</);
  assert.match(reportOnly.html, />준비 중</);
  assert.doesNotMatch(reportOnly.html, /1\/31/);
  assert.equal(/>대화</.test(reportOnly.html), false);
  assert.equal(reportOnly.html.includes("/ai-saju/chat/mago"), false);
  assert.equal(reportOnly.html.includes(">대화하기<"), false);
  assert.equal(reportOnly.html.includes("/ai-saju/chat/history"), false);
  assert.equal(reportOnly.html.includes("이전 대화"), false);
  for (const value of ["", "0", "true"]) {
    const { html } = await withFlags("1", value, renderChat);
    assert.match(html, />대화 · 준비 중</);
    assert.equal(/>대화</.test(html), false, value);
    assert.equal(html.includes("/ai-saju/chat/seonnyeo"), false, value);
    assert.equal(html.includes(">대화하기<"), false, value);
    assert.equal(html.includes("/ai-saju/chat/history"), false, value);
    assert.equal(html.includes("이전 대화"), false, value);
  }

  const both = await withFlags("1", "1", () => renderChat());
  assert.match(both.html, /href="\/ai-saju\/chat\/mago"/);
  assert.match(both.html, /href="\/ai-saju\/chat\/seonnyeo"/);
  assert.match(both.html, /href="\/ai-saju\/chat\/todak"/);
  assert.match(both.html, />대화</);
  assert.doesNotMatch(both.html, /준비 중|1\/31/);
  assert.match(both.html, />대화하기</);
  assert.match(both.html, /href="\/ai-saju\/chat\/history"/);
  assert.match(both.html, />이전 대화</);
  for (const [key, name] of Object.entries(characterNames)) {
    assert.equal(both.html.includes(`href="/ai-saju/chat/${key}"`), true);
    assert.ok(both.html.includes(`>${name}<`));
    assert.ok(both.html.includes(`alt="${name} 이미지"`));
    assert.deepEqual(await withFlags("1", "1", () => openCharacter(key)), {
      opened: true,
      loads: 1,
    });
    const metadata = await withFlags("1", "1", () =>
      characterPage.generateMetadata({
        params: Promise.resolve({ character: key }),
      }),
    );
    assert.ok(metadata.title.startsWith(`${name} 대화`));
    assert.deepEqual(await withFlags("1", "0", () => openCharacter(key)), {
      redirect: "/ai-saju/chat",
      loads: 0,
    });
  }

  assert.deepEqual(
    await withFlags(undefined, "1", () => openCharacter("mago")),
    {
      redirect: "/ai-saju",
      loads: 0,
    },
  );
  assert.deepEqual(
    await withFlags("1", undefined, () => openCharacter("mago")),
    {
      redirect: "/ai-saju/chat",
      loads: 0,
    },
  );
  assert.deepEqual(await withFlags("1", "0", () => openCharacter("todak")), {
    redirect: "/ai-saju/chat",
    loads: 0,
  });
  assert.deepEqual(await withFlags("1", "1", () => openCharacter("mago")), {
    opened: true,
    loads: 1,
  });
  assert.deepEqual(await withFlags("1", "1", () => openCharacter("nope")), {
    notFound: true,
    loads: 0,
  });

  const historySource = read("app/(site)/ai-saju/chat/history/page.tsx");
  assert.equal(
    /\bexport const (dynamic|revalidate|runtime|fetchCache)\b/.test(
      historySource,
    ),
    false,
  );
  const historyRoute = historySource.slice(
    historySource.indexOf("async function HistoryRoute"),
  );
  const historyGate = historyRoute.indexOf(
    'if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat")',
  );
  const historyLoad = historyRoute.indexOf("loadChatHistory");
  assert.ok(historyGate >= 0 && historyGate < historyLoad);
  assert.equal(historySource.includes("loadChatRoom"), false);
  assert.equal(historySource.includes("findThread"), false);
  const pickerLink = picker.indexOf('href="/ai-saju/chat/history"');
  assert.ok(pickerLink > 0);
  assert.match(picker.slice(pickerLink - 220, pickerLink), /chatOpen \?/);

  assert.deepEqual(await withFlags(undefined, "1", () => openHistory()), {
    redirect: "/ai-saju",
    loads: 0,
    roomLoads: 0,
  });
  assert.deepEqual(await withFlags("1", undefined, () => openHistory()), {
    redirect: "/ai-saju/chat",
    loads: 0,
    roomLoads: 0,
  });
  assert.deepEqual(await withFlags("1", "0", () => openHistory("thread")), {
    redirect: "/ai-saju/chat",
    loads: 0,
    roomLoads: 0,
  });
  assert.deepEqual(await withFlags("1", "1", () => openHistory()), {
    opened: true,
    loads: 1,
    roomLoads: 0,
  });
  assert.deepEqual(await withFlags("1", "1", () => openHistory("thread-id")), {
    opened: true,
    loads: 0,
    roomLoads: 1,
  });
  assert.deepEqual(historyArgs, ["thread-id", 1]);
  assert.deepEqual(
    await withFlags("1", "1", () => openHistory(undefined, "2")),
    {
      opened: true,
      loads: 1,
      roomLoads: 0,
    },
  );
  assert.deepEqual(historyArgs, [2]);
  assert.deepEqual(
    await withFlags("1", "1", () => openHistory("thread-id", "3")),
    {
      opened: true,
      loads: 0,
      roomLoads: 1,
    },
  );
  assert.deepEqual(historyArgs, ["thread-id", 3]);
  assert.deepEqual(
    await withFlags("1", "1", () => openHistory(undefined, "0")),
    {
      opened: true,
      loads: 0,
      roomLoads: 0,
    },
  );
  assert.deepEqual(historyArgs, []);
});
