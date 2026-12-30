import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { installClassDom, textOf } from "./classes-dom.mjs";

installClassDom();
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { createRoot } = require("react-dom/client");
const { act, createElement: h } = React;

const memberId = "315e69ec-ec02-4ee4-b1f8-34391de605dd";
const expiresAt = "2027-01-12T03:30:00Z";
const pointPrice = 9_900;

function load(path, imports) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name.startsWith("react")) return require(name);
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  }, exports);
  return exports;
}

function actions({
  points = true,
  chat = true,
  user = { id: memberId },
  authError = null,
  summary = { ok: true, data: { totalBalance: 15_000 } },
  rpcError = null,
  rpcRows = [
    {
      order_id: randomUUID(),
      pass_id: randomUUID(),
      expires_at: expiresAt,
      replayed: true,
    },
  ],
} = {}) {
  const calls = [];
  return {
    calls,
    ...load("lib/ai-saju/chat/point-pass-actions.ts", {
      "server-only": {},
      "next/cache": {
        revalidatePath: (...args) => calls.push(["revalidate", ...args]),
      },
      "@/lib/ai-saju/feature": { isAiSajuChatEnabled: () => chat },
      "@/lib/points/feature": { isPointsEnabled: () => points },
      "@/lib/points/member": {
        getMemberPointSummary: async (id) => {
          calls.push(["summary", id]);
          return summary;
        },
      },
      "@/lib/supabase/server": {
        createClient: async () => ({
          auth: {
            getUser: async () => {
              calls.push(["auth"]);
              return { data: { user }, error: authError };
            },
          },
        }),
      },
      "@/lib/supabase/admin": {
        createAdminClient: () => ({
          rpc: async (name, args) => {
            calls.push([name, args]);
            return { data: rpcRows, error: rpcError };
          },
        }),
      },
      "./pass-history": {
        loadChatPassHistory: async () => ({
          kind: user ? "list" : "login",
          items: [{ remaining: 3 }, { remaining: 10 }, { remaining: 0 }],
        }),
      },
    }),
  };
}

test("포인트 또는 대화 스위치가 꺼지면 세션과 DB를 조회하지 않는다", async () => {
  for (const flags of [{ points: false }, { chat: false }]) {
    const api = actions(flags);
    assert.equal(await api.getChatPassPointOption(), null);
    assert.equal(await api.getChatPassRemainingBeforeFreeQuestion(), null);
    assert.deepEqual(await api.createSajuChatPointPass(randomUUID()), {
      ok: false,
      error: "disabled",
    });
    assert.deepEqual(api.calls, []);
  }
});

test("비로그인·익명·인증 실패는 잔액 조회와 포인트 주문을 막는다", async () => {
  for (const session of [
    { user: null },
    { user: { id: memberId, is_anonymous: true } },
    { authError: { message: "mock failure" } },
  ]) {
    const api = actions(session);
    assert.equal(await api.getChatPassPointOption(), null);
    assert.deepEqual(await api.createSajuChatPointPass(randomUUID()), {
      ok: false,
      error: "login_required",
    });
    assert.deepEqual(api.calls, [["auth"], ["auth"]]);
  }
});

test("잔액에 총 포인트를 쓰고, 0은 결제 선택을 표시하되 조회 실패는 숨긴다", async () => {
  for (const balance of [15_000, 900, 0]) {
    const api = actions({
      summary: { ok: true, data: { totalBalance: balance } },
    });
    assert.deepEqual(await api.getChatPassPointOption(), {
      balance,
      price: pointPrice,
    });
    assert.deepEqual(api.calls, [["auth"], ["summary", memberId]]);
  }
  assert.equal(
    await actions({ summary: { ok: false } }).getChatPassPointOption(),
    null,
  );
  assert.equal(await actions().getChatPassRemainingBeforeFreeQuestion(), 13);
});

test("UUID만 받고 세션 ID로 차감한 뒤 만료 시각을 돌려준다", async () => {
  const api = actions({
    summary: { ok: true, data: { totalBalance: 0 } },
  });
  for (const invalid of [
    "123",
    randomUUID() + "\n",
    null,
    { id: randomUUID() },
  ]) {
    assert.deepEqual(await api.createSajuChatPointPass(invalid), {
      ok: false,
      error: "invalid_request",
    });
  }
  assert.deepEqual(api.calls, []);
  const key = randomUUID();
  assert.deepEqual(
    await api.createSajuChatPointPass(key.toUpperCase(), randomUUID()),
    {
      ok: true,
      expiresAt,
    },
  );
  assert.deepEqual(api.calls, [
    ["auth"],
    [
      "create_point_saju_chat_pass",
      { p_request_key: key, p_user_id: memberId },
    ],
    ["revalidate", "/ai-saju", "layout"],
  ]);
});

test("DB 오류는 정해진 응답으로 바꾸고 실패할 때 화면을 갱신하지 않는다", async () => {
  for (const [message, error] of [
    ["POINT_BALANCE_INSUFFICIENT", "insufficient_points"],
    ["POINT_REQUEST_CONFLICT", "request_conflict"],
    ["POINT_INVALID_INPUT", "invalid_request"],
    ["POINT_MEMBER_NOT_FOUND", "login_required"],
    ["mock failure", "order_failed"],
  ]) {
    const api = actions({ rpcError: { message } });
    assert.deepEqual(await api.createSajuChatPointPass(randomUUID()), {
      ok: false,
      error,
    });
    assert.equal(api.calls.length, 2);
  }
  for (const rpcRows of [null, [], [{ expires_at: "invalid" }]]) {
    const api = actions({ rpcRows });
    assert.deepEqual(await api.createSajuChatPointPass(randomUUID()), {
      ok: false,
      error: "order_failed",
    });
    assert.equal(api.calls.length, 2);
  }
});

function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.childNodes ?? []) {
    const result = find(child, predicate);
    if (result) return result;
  }
  return null;
}

async function mount(
  t,
  pointOption,
  onPointOrder = async () => ({ ok: true, expiresAt }),
) {
  const document = installClassDom();
  const rootNode = document.createElement("div");
  document.body.appendChild(rootNode);
  const root = createRoot(rootNode);
  t.after(() => act(async () => root.unmount()));
  const calls = { point: [], bank: [], push: [] };
  const { BankPassOrderForm } = load(
    "components/ai-saju/chat/bank-pass-order-form.tsx",
    {
      "next/navigation": {
        useRouter: () => ({ push: (href) => calls.push.push(href) }),
      },
      "@/components/ui/modal": {
        Modal: ({ title, children, footer }) =>
          h("section", null, h("h2", null, title), children, footer),
      },
      "@/lib/ai-saju/chat/character-key": {
        isSajuChatCharacterKey: (key) => key === "mago" || key === "seonnyeo",
      },
      "@/lib/ai-saju/chat/pass-order-actions": {
        createSajuChatBankPassOrder: async (key) => {
          calls.bank.push(key);
          return { ok: false, error: "order_failed" };
        },
      },
      "@/lib/ai-saju/chat/point-pass-actions": {
        createSajuChatPointPass: async (key) => {
          calls.point.push(key);
          return onPointOrder(key);
        },
      },
    },
  );
  async function render(open, option = pointOption) {
    await act(async () =>
      root.render(
        h(BankPassOrderForm, {
          characterKey: "mago",
          characterOptions: [
            { key: "mago", name: "마고할머니" },
            { key: "seonnyeo", name: "선녀보살" },
          ],
          open,
          pointOption: option,
          onClose() {},
        }),
      ),
    );
  }
  const tag = (name) => find(rootNode, (node) => node.tagName === name);
  const select = async (label, value) =>
    act(async () => {
      const field = find(
        rootNode,
        (node) =>
          node.tagName === "SELECT" &&
          find(
            rootNode,
            (labelNode) =>
              labelNode.tagName === "LABEL" &&
              labelNode.getAttribute("for") === node.id &&
              textOf(labelNode) === label,
          ),
      );
      assert.ok(field, label);
      field.value = value;
      field.dispatchEvent({ type: "change", bubbles: true });
    });
  const submit = (count = 1) =>
    act(async () => {
      const form = tag("FORM");
      for (let index = 0; index < count; index++) {
        form.dispatchEvent({ type: "submit", bubbles: true, cancelable: true });
      }
    });
  await render(true);
  return {
    calls,
    text: () => textOf(rootNode),
    render,
    select,
    submit,
    submitButton: () =>
      find(
        rootNode,
        (node) => node.tagName === "BUTTON" && node.type === "submit",
      ),
  };
}

test("포인트 조회가 안 되면 기존 무통장 창, 포인트가 부족하면 안내와 제출 차단", async (t) => {
  const form = await mount(t, null);
  assert.match(form.text(), /상담권 무통장입금 주문/);
  assert.match(form.text(), /입금 기한.*입금자명/);
  assert.doesNotMatch(form.text(), /결제 방법|포인트/);

  await form.render(true, { price: pointPrice, balance: 8_000 });
  assert.match(form.text(), /무통장입금 주문하기/);
  await form.select("결제 방법", "points");
  assert.doesNotMatch(form.text(), /입금 기한|입금자명|충전/);
  assert.match(form.text(), /9,900포인트.*8,000포인트.*결제 뒤 남는 포인트/);
  assert.match(form.text(), /포인트가 1,900 부족해요/);
  assert.match(
    form.text(),
    /14일 동안 질문 10개.*환불.*쓴 포인트로 돌려드려요/,
  );
  assert.equal(form.submitButton().disabled, true);
  await form.submit();
  assert.deepEqual(form.calls.point, []);
});

test("무통장 키와 분리하고, 두 번 눌러도 한 번만 요청하며, 응답 유실과 추가 구매를 구분한다", async (t) => {
  const balance = { price: pointPrice, balance: pointPrice };
  const lost = Promise.withResolvers();
  const issued = new Set();
  const form = await mount(t, balance, async (key) => {
    issued.add(key);
    if (form.calls.point.length === 1) return lost.promise;
    return { ok: true, expiresAt };
  });
  await form.submit();
  await form.select("결제 방법", "points");
  await form.select("대화할 상담사", "seonnyeo");
  assert.match(form.text(), /결제 뒤 남는 포인트0포인트/);
  await form.submit(2);
  assert.equal(form.calls.point.length, 1);
  assert.equal(form.submitButton().disabled, true);
  assert.notEqual(form.calls.bank[0], form.calls.point[0]);
  await act(async () => lost.reject(new Error("response lost")));
  assert.match(form.text(), /결제 결과를 확인하지 못했어요/);

  await form.render(false);
  await form.render(true, { ...balance, balance: 0 });
  await form.select("결제 방법", "points");
  assert.match(form.text(), /결제 확인하기/);
  await form.submit();
  assert.equal(form.calls.point[1], form.calls.point[0]);
  assert.equal(issued.size, 1);
  assert.deepEqual(form.calls.push, ["/ai-saju/chat/seonnyeo"]);

  await form.render(false);
  await form.render(true);
  await form.select("결제 방법", "points");
  await form.submit();
  assert.notEqual(form.calls.point[2], form.calls.point[1]);
  assert.equal(issued.size, 2);
});
