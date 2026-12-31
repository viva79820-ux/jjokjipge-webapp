import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const require = createRequire(import.meta.url);
const ts = require("typescript");

class HTMLInputElement {
  constructor(type) {
    this.type = type;
  }
}
class HTMLTextAreaElement {}
class HTMLSelectElement {}

function load(file, { react, document, window } = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "document",
    "window",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )(
    (name) => {
      if (name === "react" && react) return react;
      if (name === "react" || name === "react/jsx-runtime")
        return require(name);
      throw new Error(`unexpected import: ${name}`);
    },
    exports,
    HTMLInputElement,
    HTMLTextAreaElement,
    HTMLSelectElement,
    document,
    window,
  );
  return exports;
}

const {
  initialOrderBarMotion,
  isAiSajuField,
  scrollIsAtBottom,
  stepOrderBarMotion,
} = load("components/ai-saju/shell/use-ai-saju-bottom-chrome.ts");

test("키보드가 올라오는 입력 칸만 하단 막대를 숨긴다", () => {
  for (const type of [
    "text",
    "tel",
    "email",
    "number",
    "search",
    "url",
    "password",
  ]) {
    assert.equal(isAiSajuField(new HTMLInputElement(type)), true, type);
  }
  for (const type of [
    "checkbox",
    "radio",
    "button",
    "submit",
    "hidden",
    "date",
  ]) {
    assert.equal(isAiSajuField(new HTMLInputElement(type)), false, type);
  }
  assert.equal(isAiSajuField(new HTMLTextAreaElement()), true);
  assert.equal(isAiSajuField(new HTMLSelectElement()), false);
  assert.equal(isAiSajuField(null), false);
});

test("터치 입력 초점이 풀린 뒤 하단 탭을 400ms 후에 복원한다", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners = new Map();
  const root = { dataset: {} };
  const document = {
    documentElement: root,
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name) => listeners.delete(name),
  };
  const window = new EventTarget();
  window.setTimeout = (...args) => setTimeout(...args);
  window.clearTimeout = (timer) => clearTimeout(timer);
  let cleanup;
  const { useAiSajuBottomChrome } = load(
    "components/ai-saju/shell/use-ai-saju-bottom-chrome.ts",
    {
      react: { useEffect: (start) => (cleanup = start()) },
      document,
      window,
    },
  );
  useAiSajuBottomChrome();
  const focus = (name, target) => listeners.get(name)({ target });
  const text = new HTMLInputElement("text");
  const textarea = new HTMLTextAreaElement();
  const flag = () => root.dataset.aiSajuFieldFocus;

  focus("focusin", text);
  focus("focusout", text);
  t.mock.timers.tick(399);
  assert.equal(flag(), "1");
  t.mock.timers.tick(1);
  assert.equal(flag(), undefined);

  focus("focusin", text);
  focus("focusout", text);
  focus("focusin", textarea);
  t.mock.timers.tick(400);
  assert.equal(flag(), "1");

  for (const control of [
    new HTMLInputElement("checkbox"),
    new HTMLInputElement("radio"),
    new HTMLSelectElement(),
  ]) {
    focus("focusout", textarea);
    focus("focusin", control);
    assert.equal(flag(), undefined);
    focus("focusin", textarea);
    t.mock.timers.tick(400);
    assert.equal(flag(), "1");
  }

  focus("focusout", textarea);
  cleanup();
  assert.equal(flag(), undefined);
  root.dataset.aiSajuFieldFocus = "1";
  t.mock.timers.tick(400);
  assert.equal(flag(), "1");
});

test("주문 막대는 8px를 넘긴 한 방향에만 숨고 맨 위와 맨 아래에서는 보인다", () => {
  let state = initialOrderBarMotion(0);
  state = stepOrderBarMotion(state, 40, false);
  assert.equal(state.hidden, false);

  state = stepOrderBarMotion(state, 48, false);
  assert.equal(state.hidden, false);
  state = stepOrderBarMotion(state, 49, false);
  assert.equal(state.hidden, true);

  state = stepOrderBarMotion(state, 44, false);
  assert.equal(state.hidden, true);
  state = stepOrderBarMotion(state, 40, false);
  assert.equal(state.hidden, false);

  state = stepOrderBarMotion(state, 200, false);
  assert.equal(state.hidden, true);
  state = stepOrderBarMotion(state, 192, false);
  assert.equal(state.hidden, true);
  state = stepOrderBarMotion(state, 191, false);
  assert.equal(state.hidden, false);

  state = { hidden: false, lastTop: 200, pending: 0 };
  state = stepOrderBarMotion(state, 205, false);
  state = stepOrderBarMotion(state, 202, false);
  state = stepOrderBarMotion(state, 207, false);
  assert.equal(state.hidden, false);
  state = stepOrderBarMotion(state, 216, false);
  assert.equal(state.hidden, true);

  state = stepOrderBarMotion(state, 900, true);
  assert.equal(state.hidden, false);
  state = stepOrderBarMotion(state, 880, false);
  assert.equal(state.hidden, false);

  assert.equal(scrollIsAtBottom(100, 800, 900), true);
  assert.equal(scrollIsAtBottom(90, 800, 900), false);
});

test("하단 탭과 주문 막대는 공통 훅과 CSS로 키보드·스크롤을 나눈다", () => {
  const hook = read("components/ai-saju/shell/use-ai-saju-bottom-chrome.ts");
  const tabs = read("components/ai-saju/shell/ai-saju-tabs.tsx");
  const css = read("components/ai-saju/shell/ai-saju-shell.css");
  const preview = read("components/ai-saju/start/preview-step.tsx");
  const input = read("components/ai-saju/start/input-step.tsx");
  const room = read("components/ai-saju/chat/chat-room.tsx");
  const flow = read("components/ai-saju/start/start-flow.tsx");

  assert.match(hook, /\(hover: hover\) and \(pointer: fine\)/);
  assert.match(hook, /aiSajuFieldFocus/);
  assert.match(hook, /aiSajuOrderHidden/);
  assert.match(tabs, /useAiSajuBottomChrome/);
  assert.match(tabs, /data-ai-saju-tabs/);
  assert.equal(tabs.includes("chatinputfocus"), false);
  assert.equal(tabs.includes("aria-hidden={"), false);

  assert.match(css, /transform: translateY\(100%\)/);
  assert.match(css, /transition: transform 200ms ease/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /transition:\s*none/);
  assert.match(css, /:not\(:focus-within\)/);
  assert.match(
    css,
    /translateY\(calc\(100% \+ 4\.5rem \+ env\(safe-area-inset-bottom\)\)\)/,
  );
  const orderRule = css.slice(
    css.indexOf("data-ai-saju-order-hidden"),
    css.indexOf("data-ai-saju-field-focus"),
  );
  assert.equal(orderRule.includes("data-ai-saju-tabs"), false);
  assert.match(orderRule, /data-ai-saju-bottom-bar="order"/);

  assert.match(preview, /data-ai-saju-bottom-bar="order"/);
  assert.match(preview, /결제 금액 · \{salePrice\}/);
  assert.match(input, /data-ai-saju-bottom-bar="input"/);
  assert.match(flow, /pb-32/);
  assert.equal(room.includes("chatInputFocus"), false);
  assert.match(room, /visualViewport/);
  assert.equal(room.includes("headerHeight"), false);
  assert.match(room, /scrolling\.scrollTop = 0/);
  assert.match(room, /viewport\?\.offsetTop \?\? 0/);
  assert.match(css, /data-chat-composer]:focus-within/);
  assert.match(css, /data-ai-saju-field-focus="1"/);
  const keyboardHeader = css.slice(css.indexOf("data-chat-composer"));
  assert.match(keyboardHeader, /> \[data-site-header\]/);
  assert.match(keyboardHeader, /height:\s*0/);
  assert.equal(
    read("components/home/site-header-space.css").includes(
      "data-ai-saju-field-focus",
    ),
    false,
  );
});
