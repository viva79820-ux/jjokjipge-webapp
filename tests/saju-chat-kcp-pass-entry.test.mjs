import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { installClassDom, textOf } = require("./classes-dom.mjs");
installClassDom();
const { createRoot } = require("react-dom/client");
const { act } = React;

function load(specifier, adapters = {}) {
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
        if (adapters[name]) return adapters[name];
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

const options = [
  { key: "mago", name: "마고할머니" },
  { key: "seonnyeo", name: "선녀보살" },
];
const orderId = "30000000-0000-4000-8000-000000000001";
const payUrl = "https://payment.example.invalid/mock";
const fields = {
  site_cd: "T0000",
  ordr_idxx: `c${orderId.replaceAll("-", "")}`,
  good_mny: "9900",
  good_name: "AI 사주 대화 상담권",
  currency: "410",
  pay_method: "CARD",
  approval_key: "fixture-approval",
  Ret_URL: "https://angelsaju.com/api/kcp/return",
  PayUrl: payUrl,
  shop_name: "쪽집게천사",
};

function find(node, match) {
  if (match(node)) return node;
  for (const child of node.childNodes || []) {
    const found = find(child, match);
    if (found) return found;
  }
  return null;
}

function button(container, label) {
  return find(
    container,
    (node) => node.tagName === "BUTTON" && textOf(node).includes(label),
  );
}

async function renderEntry(placement, checkout) {
  const document = installClassDom();
  const createElement = document.createElement.bind(document);
  const submitted = [];
  document.createElement = (tag) => {
    const element = createElement(tag);
    if (tag === "dialog") {
      element.showModal = () => {};
      element.close = () => {};
    }
    if (tag === "form") {
      element.submit = () => {
        submitted.push({
          action: element.action,
          method: element.method,
        });
      };
    }
    return element;
  };
  globalThis.window = document.defaultView || globalThis.window || {};
  globalThis.window.matchMedia = () => ({ matches: true });
  globalThis.document = document;
  const calls = { method: 0, points: 0, order: 0, start: 0, keys: [] };
  const ui = load("../components/ai-saju/chat/chat-pass-purchase-entry.tsx", {
    "next/navigation": {
      useRouter: () => ({ push() {} }),
    },
    "@/lib/ai-saju/chat/point-pass-actions": {
      async getChatPassPointOption() {
        calls.points += 1;
        if (checkout.pointsError) throw new Error("points lookup failed");
        return checkout.points ?? null;
      },
    },
    "@/lib/ai-saju/chat/pass-order-actions": {
      async createSajuChatBankPassOrder() {
        throw new Error("bank order is not part of this check");
      },
      async createSajuChatKcpPassOrder(requestKey) {
        calls.order += 1;
        calls.keys.push(requestKey);
        if (checkout.orderDelay) {
          await new Promise((resolve) =>
            setTimeout(resolve, checkout.orderDelay),
          );
        }
        return checkout.orderResult;
      },
    },
    "@/lib/ai-saju/chat/kcp-checkout-actions": {
      async getSajuChatKcpCheckoutMethod() {
        calls.method += 1;
        if (checkout.methodError) throw new Error("lookup failed");
        return checkout.method;
      },
      async startSajuChatKcpCheckout() {
        calls.start += 1;
        if (checkout.startDelay) {
          await new Promise((resolve) =>
            setTimeout(resolve, checkout.startDelay),
          );
        }
        return checkout.startResult;
      },
    },
  });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const rootNode = createRoot(container);
  await act(async () => {
    rootNode.render(
      React.createElement(ui.ChatPassPurchaseEntry, {
        placement,
        isMember: checkout.isMember ?? true,
        paymentMethod: "bank_transfer",
        chatEnabled: true,
        passLabel: null,
        characterKey: "mago",
        characterOptions: options,
      }),
    );
  });
  return { container, calls, submitted };
}

async function click(node) {
  await act(async () => {
    node.dispatchEvent({ type: "click", bubbles: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

for (const placement of ["banner", "button"]) {
  test(`${placement} 입구는 카드가 꺼져 있으면 무통장 창을 바로 연다`, async () => {
    const view = await renderEntry(placement, { method: null });
    await click(button(view.container, "상담권 구매"));
    const html = textOf(view.container);
    assert.equal(html.includes("상담권 결제"), false);
    assert.equal(html.includes("카드 결제"), false);
    assert.equal(html.includes("포인트"), false);
    assert.match(html, /상담권 무통장입금 주문/);
    assert.equal(view.calls.order, 0);
  });

  test(`${placement} 입구는 두 조회가 실패해도 무통장 창을 바로 연다`, async () => {
    const view = await renderEntry(placement, {
      methodError: true,
      pointsError: true,
    });
    await click(button(view.container, "상담권 구매"));
    const html = textOf(view.container);
    assert.equal(html.includes("상담권 결제"), false);
    assert.match(html, /상담권 무통장입금 주문/);
  });

  test(`${placement} 입구는 kcp_test면 결제 선택과 시험 안내를 보인다`, async () => {
    const view = await renderEntry(placement, {
      method: "kcp_test",
      orderResult: {
        ok: true,
        orderId,
        orderNo: fields.ordr_idxx,
        amount: 9900,
        productName: "AI 사주 대화 상담권",
      },
      startResult: { ok: true, payUrl, fields },
    });
    await click(button(view.container, "상담권 구매"));
    const html = textOf(view.container);
    assert.match(html, /상담권 결제/);
    assert.match(html, /무통장입금/);
    assert.match(html, /카드 결제/);
    assert.match(html, /테스트 결제 · 실제 청구 없음/);
    assert.equal(html.includes("상담권 무통장입금 주문"), false);
    assert.equal(button(view.container, "포인트"), null);
    await click(button(view.container, "무통장입금"));
    assert.match(textOf(view.container), /상담권 무통장입금 주문/);
  });

  test(`${placement} 입구는 카드가 꺼지고 포인트가 켜지면 주문 창에서 포인트를 고른다`, async () => {
    const view = await renderEntry(placement, {
      method: null,
      points: { balance: 12_000, price: 9_900 },
    });
    await click(button(view.container, "상담권 구매"));
    const html = textOf(view.container);
    assert.doesNotMatch(html, /상담권 결제|카드 결제/);
    assert.match(html, /무통장입금 주문하기/);
    assert.ok(
      find(
        view.container,
        (node) => node.tagName === "SELECT" && textOf(node).includes("포인트"),
      ),
    );
  });

  test(`${placement} 입구는 카드와 포인트를 함께 읽고 포인트를 고르면 포인트 주문으로 연다`, async () => {
    const points = Promise.withResolvers();
    const view = await renderEntry(placement, {
      method: "kcp_live",
      points: points.promise,
    });
    const buy = button(view.container, "상담권 구매");
    await act(async () => {
      buy.dispatchEvent({ type: "click", bubbles: true });
      buy.dispatchEvent({ type: "click", bubbles: true });
    });
    assert.equal(view.calls.method, 1);
    assert.equal(view.calls.points, 1);
    assert.equal(buy.disabled, true);
    assert.doesNotMatch(textOf(view.container), /상담권 결제/);
    await act(async () => points.resolve({ balance: 12_000, price: 9_900 }));
    assert.equal(buy.disabled, false);
    assert.match(textOf(view.container), /상담권 결제/);
    assert.ok(button(view.container, "무통장입금"));
    assert.ok(button(view.container, "카드 결제"));
    await click(button(view.container, "포인트"));
    const html = textOf(view.container);
    assert.doesNotMatch(html, /상담권 결제/);
    assert.match(html, /포인트로 구매하기/);
    assert.match(html, /12,000포인트/);
    assert.equal(
      find(view.container, (node) => node.name === "depositorName"),
      null,
    );
    assert.equal(view.calls.order, 0);
  });

  test(`${placement} 입구는 포인트 조회만 실패해도 무통장과 카드 결제를 유지한다`, async () => {
    const view = await renderEntry(placement, {
      method: "kcp_live",
      pointsError: true,
    });
    await click(button(view.container, "상담권 구매"));
    assert.equal(button(view.container, "포인트"), null);
    assert.ok(button(view.container, "카드 결제"));
    await click(button(view.container, "무통장입금"));
    assert.match(textOf(view.container), /상담권 무통장입금 주문/);
  });

  test(`${placement} 입구는 카드를 두 번 눌러도 주문과 결제창을 한 번만 만든다`, async () => {
    const view = await renderEntry(placement, {
      method: "kcp_test",
      orderDelay: 40,
      startDelay: 40,
      orderResult: {
        ok: true,
        orderId,
        orderNo: fields.ordr_idxx,
        amount: 9900,
        productName: "AI 사주 대화 상담권",
      },
      startResult: { ok: true, payUrl, fields },
    });
    await click(button(view.container, "상담권 구매"));
    const card = button(view.container, "카드 결제");
    await act(async () => {
      card.dispatchEvent({ type: "click", bubbles: true });
      card.dispatchEvent({ type: "click", bubbles: true });
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    assert.equal(view.calls.order, 1);
    assert.equal(view.calls.start, 1);
    assert.equal(view.submitted.length, 1);
    assert.equal(view.submitted[0].action, payUrl);
  });

  test(`${placement} 입구는 주문 실패 이유를 화면에 보인다`, async () => {
    const view = await renderEntry(placement, {
      method: "kcp_live",
      orderResult: { ok: false, error: "order_failed" },
    });
    await click(button(view.container, "상담권 구매"));
    assert.equal(
      textOf(view.container).includes("테스트 결제 · 실제 청구 없음"),
      false,
    );
    await click(button(view.container, "카드 결제"));
    assert.match(
      textOf(view.container),
      /상담권 주문을 준비하지 못했어요\. 다시 시도해 주세요\./,
    );
    assert.equal(view.calls.start, 0);
    assert.equal(view.submitted.length, 0);
  });

  test(`${placement} 입구는 결제창 실패 이유를 화면에 보인다`, async () => {
    const view = await renderEntry(placement, {
      method: "kcp_test",
      orderResult: {
        ok: true,
        orderId,
        orderNo: fields.ordr_idxx,
        amount: 9900,
        productName: "AI 사주 대화 상담권",
      },
      startResult: {
        ok: false,
        message: "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      },
    });
    await click(button(view.container, "상담권 구매"));
    await click(button(view.container, "카드 결제"));
    assert.match(
      textOf(view.container),
      /카드 결제창을 열지 못했어요\. 잠시 뒤 다시 시도해 주세요\./,
    );
    await click(button(view.container, "상담권 구매"));
    await click(button(view.container, "카드 결제"));
    assert.equal(view.calls.order, 2);
    assert.equal(view.calls.keys[1], view.calls.keys[0]);
    assert.equal(view.submitted.length, 0);
  });
}

test("비회원 입구는 카드 결제 선택을 열지 않는다", async () => {
  const banner = await renderEntry("banner", {
    method: "kcp_test",
    isMember: false,
  });
  const bannerText = textOf(banner.container);
  assert.equal(bannerText.includes("상담권 구매"), false);
  assert.equal(bannerText.includes("카드 결제"), false);
  assert.match(bannerText, /로그인하면 상담권으로 이어서 물어볼 수 있어요/);

  const buttonView = await renderEntry("button", {
    method: "kcp_test",
    isMember: false,
  });
  assert.equal(textOf(buttonView.container).includes("상담권 구매"), false);
  assert.equal(buttonView.calls.method, 0);
});
