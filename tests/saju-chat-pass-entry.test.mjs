import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { installClassDom, textOf } = require("./classes-dom.mjs");
// 텍스트 input의 onChange는 클라이언트가 문서를 처음 볼 때 input 이벤트를
// 지원한다고 판단해야 동작한다. 문서 모형은 그 판단보다 먼저 둔다.
installClassDom();
const { createRoot } = require("react-dom/client");
const { act } = React;

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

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

const orders = [];
const pointActions = { getChatPassPointOption: async () => null };
const text = load("../components/ai-saju/me/me-text.ts");
const ui = load("../components/ai-saju/chat/chat-pass-purchase-entry.tsx", {
  "@/lib/ai-saju/chat/point-pass-actions": pointActions,
  "next/navigation": {
    useRouter: () => ({ push() {} }),
  },
  "@/lib/ai-saju/chat/pass-order-actions": {
    async createSajuChatBankPassOrder() {
      throw new Error("static render should not order");
    },
    async createSajuChatKcpPassOrder() {
      throw new Error("static render should not order");
    },
  },
  "@/lib/ai-saju/chat/kcp-checkout-actions": {
    async getSajuChatKcpCheckoutMethod() {
      return null;
    },
    async startSajuChatKcpCheckout() {
      throw new Error("static render should not checkout");
    },
  },
});
const { ChatPassPurchaseEntry } = ui;
const options = [
  { key: "mago", name: "마고할머니" },
  { key: "seonnyeo", name: "선녀보살" },
];
const sharedPassNote =
  "상담권은 모든 상담사와의 대화에 쓸 수 있어요. 주문 후 이 상담사 방으로 안내해요.";

function entry(props) {
  return renderToStaticMarkup(
    React.createElement(ChatPassPurchaseEntry, {
      characterKey: "seonnyeo",
      characterOptions: options,
      passLabel: null,
      ...props,
    }),
  );
}

test("상담권은 최근 대화 상담사를 기본으로 하고 없으면 공개 목록의 첫 상담사다", () => {
  const keys = ["mago", "seonnyeo", "todak"];
  assert.equal(text.defaultChatPassCharacter("seonnyeo", keys), "seonnyeo");
  assert.equal(text.defaultChatPassCharacter(null, keys), "mago");
  assert.equal(text.defaultChatPassCharacter(undefined, keys), "mago");
  assert.equal(text.defaultChatPassCharacter("없는상담사", keys), "mago");
  assert.match(
    read("app/(site)/ai-saju/me/page.tsx"),
    /defaultChatPassCharacter/,
  );
  assert.match(
    read("app/(site)/ai-saju/chat/page.tsx"),
    /defaultChatPassCharacter/,
  );
});

test("비회원·무통장 아님·대화 꺼짐에는 상담권 구매 버튼이 없다", () => {
  const member = {
    placement: "banner",
    isMember: true,
    paymentMethod: text.chatRoomPaymentMethod,
    chatEnabled: true,
    passLabel: {
      headline: "상담권 1장 · 남은 질문 7개 · 12월 20일까지",
      hint: "상담권 1장으로 질문 10개를 할 수 있어요",
    },
  };
  const bought = entry(member);
  assert.match(bought, /상담권 구매/);
  assert.match(bought, /남은 질문 7개/);
  assert.equal(
    entry({ ...member, isMember: false }).includes("상담권 구매"),
    false,
  );
  assert.match(
    entry({ ...member, isMember: false }),
    /로그인하면 상담권으로 이어서 물어볼 수 있어요/,
  );
  assert.match(
    entry({ ...member, isMember: false }),
    /href="\/login\?next=\/ai-saju\/chat"/,
  );
  assert.equal(entry({ ...member, paymentMethod: "portone_test" }), "");
  assert.equal(entry({ ...member, chatEnabled: false }), "");
  assert.equal(entry({ ...member, placement: "button", isMember: false }), "");
  assert.equal(
    entry({ ...member, placement: "button", paymentMethod: "portone_test" }),
    "",
  );
  assert.equal(
    entry({ ...member, placement: "button", chatEnabled: false }),
    "",
  );
  assert.match(
    entry({ ...member, placement: "button", passLabel: null }),
    /상담권 구매/,
  );
  assert.equal(text.chatRoomPaymentMethod, "bank_transfer");
  assert.match(
    read("components/ai-saju/chat/chat-room-client.tsx"),
    /paymentMethod = "bank_transfer"/,
  );
});

function find(node, match) {
  if (match(node)) return node;
  for (const child of node.childNodes || []) {
    const found = find(child, match);
    if (found) return found;
  }
  return null;
}

async function renderForm(props) {
  orders.length = 0;
  const document = installClassDom();
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const element = createElement(tag);
    if (tag === "dialog") {
      element.showModal = () => {};
      element.close = () => {};
    }
    return element;
  };
  const { BankPassOrderForm } = load(
    "../components/ai-saju/chat/bank-pass-order-form.tsx",
    {
      "@/lib/ai-saju/chat/point-pass-actions": pointActions,
      "next/navigation": {
        useRouter: () => ({
          push(href) {
            orders.push({ href });
          },
        }),
      },
      "@/lib/ai-saju/chat/pass-order-actions": {
        async createSajuChatBankPassOrder(
          requestKey,
          depositorName,
          characterKey,
        ) {
          orders.push({ requestKey, depositorName, characterKey });
          return {
            ok: true,
            orderId: "10000000-0000-4000-8000-000000000009",
            depositDueAt: "2026-12-15T00:00:00.000Z",
          };
        },
      },
    },
  );
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const rootNode = createRoot(container);
  await act(async () => {
    rootNode.render(
      React.createElement(BankPassOrderForm, {
        open: true,
        onClose() {},
        ...props,
      }),
    );
  });
  return { container, document };
}

test("상담사 선택이 없으면 대화방과 같이 넘긴 상담사 키로 주문한다", async () => {
  const { container } = await renderForm({ characterKey: "todak" });
  const html = textOf(container);
  assert.equal(html.includes("대화할 상담사"), false);
  assert.equal(html.includes(sharedPassNote), false);
  assert.equal(html.includes("상담권 무통장입금 주문"), true);
  const input = find(
    container,
    (node) => node.tagName === "INPUT" && node.name === "depositorName",
  );
  const form = find(container, (node) => node.tagName === "FORM");
  await act(async () => {
    input.type = "text";
    input.value = "가상입금";
    input.dispatchEvent({ type: "input", bubbles: true });
    input.dispatchEvent({ type: "change", bubbles: true });
  });
  await act(async () => {
    form.dispatchEvent({ type: "submit", bubbles: true, cancelable: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  assert.equal(orders[0].characterKey, "todak");
  assert.equal(orders[0].depositorName, "가상입금");
  assert.equal(
    orders.at(-1).href,
    "/ai-saju/chat/orders/10000000-0000-4000-8000-000000000009",
  );
});

test("고른 상담사 키로 무통장 주문을 낸다", async () => {
  const { container } = await renderForm({
    characterKey: "seonnyeo",
    characterOptions: options,
  });
  const html = textOf(container);
  assert.match(html, /대화할 상담사/);
  assert.match(html, new RegExp(sharedPassNote));
  const select = find(container, (node) => node.tagName === "SELECT");
  const input = find(
    container,
    (node) => node.tagName === "INPUT" && node.name === "depositorName",
  );
  const form = find(container, (node) => node.tagName === "FORM");
  await act(async () => {
    select.value = "mago";
    select.dispatchEvent({ type: "change", bubbles: true });
  });
  await act(async () => {
    input.type = "text";
    input.value = "가상입금";
    input.dispatchEvent({ type: "input", bubbles: true });
    input.dispatchEvent({ type: "change", bubbles: true });
  });
  await act(async () => {
    form.dispatchEvent({ type: "submit", bubbles: true, cancelable: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  assert.equal(orders[0].characterKey, "mago");
  assert.equal(orders[0].depositorName, "가상입금");
});

const checkoutOrderId = "30000000-0000-4000-8000-000000000001";
const checkoutMember = "30000000-0000-4000-8000-000000000002";
const checkoutOrderNo = `c${checkoutOrderId.replaceAll("-", "")}`;
const checkoutPayUrl = "https://test-brpay.kcp.co.kr/mock";
const checkoutFields = {
  site_cd: "T0000",
  ordr_idxx: checkoutOrderNo,
  good_mny: "9900",
  good_name: "AI 사주 대화 상담권",
  currency: "410",
  pay_method: "CARD",
  approval_key: "fixture-approval",
  Ret_URL: "https://angelsaju.com/api/kcp/return",
  PayUrl: checkoutPayUrl,
  shop_name: "쪽집게천사",
};

function checkoutFixture({
  row = {
    payment_method: "kcp_test",
    payment_status: "pending",
    payment_id: checkoutOrderNo,
    amount: 9900,
    currency: "KRW",
    user_id: checkoutMember,
  },
  user = { id: checkoutMember, is_anonymous: false },
  authError = null,
  mode = "test",
  registration = {
    ok: true,
    payUrl: checkoutPayUrl,
    approvalKey: "fixture-approval",
    fields: checkoutFields,
  },
} = {}) {
  const source = read("lib/ai-saju/chat/kcp-checkout-actions.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const calls = { db: 0, registrations: [], auth: 0 };
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => {
      calls.db += 1;
      return { data: row, error: null };
    },
  };
  const exports = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      const modules = {
        "@/lib/payments/kcp": {
          registerKcpLitePay: async (input) => {
            calls.registrations.push(input);
            return registration;
          },
        },
        "@/lib/site-origin": {
          publicAbsoluteOrigin: () => null,
          productionOrigin: "https://angelsaju.com",
        },
        "@/lib/supabase/admin": {
          createAdminClient: () => ({
            from: (table) => {
              assert.equal(table, "saju_chat_orders");
              return query;
            },
          }),
        },
        "@/lib/supabase/server": {
          createClient: async () => ({
            auth: {
              async getUser() {
                calls.auth += 1;
                return { data: { user }, error: authError };
              },
            },
          }),
        },
      };
      assert.ok(Object.hasOwn(modules, name), name);
      return modules[name];
    },
    exports,
    { env: { KCP_ENV: mode } },
  );
  return { ...exports, calls };
}

test("비회원과 익명 회원은 상담권 결제창을 열지 못한다", async () => {
  for (const user of [null, { id: checkoutMember, is_anonymous: true }]) {
    const { startSajuChatKcpCheckout, calls } = checkoutFixture({ user });
    assert.deepEqual(
      await startSajuChatKcpCheckout({
        orderId: checkoutOrderId,
        device: "web",
      }),
      { ok: false, message: "로그인 상태를 확인한 뒤 다시 시도해 주세요." },
    );
    assert.equal(calls.db, 0);
    assert.deepEqual(calls.registrations, []);
  }
});

test("다른 회원의 상담권 주문은 거래등록하지 않는다", async () => {
  const { startSajuChatKcpCheckout, calls } = checkoutFixture({
    user: { id: "30000000-0000-4000-8000-000000000003" },
  });
  assert.equal(
    (
      await startSajuChatKcpCheckout({
        orderId: checkoutOrderId,
        device: "web",
        amount: 1,
      })
    ).ok,
    false,
  );
  assert.equal(calls.db, 1);
  assert.deepEqual(calls.registrations, []);
});

test("이미 결제된 상담권 주문은 거래등록하지 않는다", async () => {
  const { startSajuChatKcpCheckout, calls } = checkoutFixture({
    row: {
      payment_method: "kcp_test",
      payment_status: "paid",
      payment_id: checkoutOrderNo,
      amount: 9900,
      currency: "KRW",
      user_id: checkoutMember,
    },
  });
  assert.equal(
    (
      await startSajuChatKcpCheckout({
        orderId: checkoutOrderId,
        device: "mobile",
      })
    ).ok,
    false,
  );
  assert.deepEqual(calls.registrations, []);
});

test("상담권 결제창은 저장된 주문 정보로 거래등록하고 같은 값을 돌려준다", async () => {
  const { startSajuChatKcpCheckout, calls } = checkoutFixture();
  assert.deepEqual(
    await startSajuChatKcpCheckout({
      orderId: checkoutOrderId,
      device: "web",
      amount: 1,
      orderNo: "손님 입력",
      productName: "손님 상품",
    }),
    {
      ok: true,
      payUrl: checkoutPayUrl,
      fields: {
        ...checkoutFields,
        shop_user_id: checkoutMember,
      },
    },
  );
  assert.deepEqual(calls.registrations, [
    {
      orderNo: checkoutFields.ordr_idxx,
      amount: Number(checkoutFields.good_mny),
      productName: checkoutFields.good_name,
      payMethod: checkoutFields.pay_method,
      regType: "web",
      returnUrl: checkoutFields.Ret_URL,
      failUrl: `https://angelsaju.com/ai-saju/chat/pay/return?order=${checkoutOrderId}&result=failed&code=approve_failed`,
    },
  ]);
});
