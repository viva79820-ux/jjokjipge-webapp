import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Suspense } = require("react");
const jsxRuntime = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = new Map();
const memberId = "22222222-2222-4222-8222-222222222222";
const refund = "충전 포인트를 먼저 환불받은 뒤 탈퇴해 주세요.";
const forfeiture = "탈퇴하면 남은 무료 포인트는 사라지고 돌려드리지 않아요.";
const readFailure =
  "포인트 잔액을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";

function load(path, imports = {}) {
  if (!compiled.has(path)) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    compiled.set(path, new Function("require", "exports", outputText));
  }
  const exports = {};
  compiled.get(path)((name) => {
    if (name === "react/jsx-runtime") return jsxRuntime;
    assert.ok(Object.hasOwn(imports, name), `예상하지 못한 모듈: ${name}`);
    return imports[name];
  }, exports);
  return exports;
}

const { siteConfig } = load("lib/site-config.ts");

function fixture({ enabled = true, signedIn = true, paid = 0, free = 0 } = {}) {
  const calls = [];
  let result;
  const points = { paid, free, fail: false };
  const member = { id: memberId, email: "member@example.invalid" };
  const session = {
    async getMember() {
      calls.push(["page session"]);
      return signedIn ? member : null;
    },
    async getConfirmedUser() {
      calls.push(["action session"]);
      return signedIn ? { status: "ok", ...member } : { status: "unavailable" };
    },
  };
  const flags = { isPointsEnabled: () => enabled };
  const pointRead = load("lib/points/member.ts", {
    "server-only": {},
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        async rpc(name, args) {
          calls.push([name, args]);
          return points.fail
            ? { data: null, error: { code: "MOCK_FAILURE" } }
            : {
                error: null,
                data: [
                  {
                    paid_balance: points.paid,
                    free_balance: points.free,
                    expiring_amount: 0,
                  },
                ],
              };
        },
      }),
    },
  });
  const navigation = {
    redirect(path) {
      throw new Error(path);
    },
    unstable_rethrow() {},
  };
  const account = load("lib/member-auth/account.ts", {
    "next/cache": {
      revalidatePath(...args) {
        calls.push(["revalidate", ...args]);
      },
    },
    "next/navigation": navigation,
    "@/lib/points/feature": flags,
    "@/lib/points/member": pointRead,
    "@/lib/supabase/server": {
      async createClient() {
        return {
          async rpc(...args) {
            calls.push(args);
            return { error: null };
          },
          auth: {
            async signOut(options) {
              calls.push(["signOut", options]);
              return { error: null };
            },
          },
        };
      },
    },
    "./errors": {
      logAuthFailure(error) {
        assert.fail(error);
      },
      messages: { session: "다시 로그인해 주세요." },
    },
    "./session": session,
    "./validation": {},
  });
  const form = load("components/member-auth/withdraw-form.tsx", {
    react: {
      useActionState: (_action, initial) => [
        result ?? initial,
        () => {},
        false,
      ],
      useEffect() {},
      useRef: () => ({ current: null }),
    },
    "@/components/ui/button": {
      Button: ({ href, ...props }) =>
        jsxRuntime.jsx(href ? "a" : "button", { href, ...props }),
    },
    "@/lib/member-auth/account": account,
    "@/lib/site-config": { siteConfig },
    "./styles": { alertClass: "test-alert" },
  });
  const page = load("app/(site)/mypage/withdraw/page.tsx", {
    react: { Suspense },
    "next/server": { connection: async () => {} },
    "next/navigation": navigation,
    "@/components/member-auth/withdraw-form": form,
    "@/lib/member-auth/session": session,
    "@/lib/points/feature": flags,
    "@/lib/points/member": pointRead,
    "@/lib/site-config": { siteConfig },
  });
  return {
    calls,
    points,
    open: () => page.default().props.children.props.children.type(),
    async submit() {
      const data = new FormData();
      data.set("confirm", "withdraw");
      data.set("user_id", "이 값은 사용하지 않는다");
      result = await account.withdrawAccount({}, data);
      return result;
    },
  };
}

const summaryRead = ["get_point_summary", { p_user_id: memberId }];
const allowed = [
  ["delete_own_account"],
  ["signOut", { scope: "local" }],
  ["revalidate", "/", "layout"],
];
const disabled = /<button[^>]*\bdisabled=""/;

for (const [label, enabled, paid, free] of [
  ["스위치 꺼짐", false, 3000, 1000],
  ["포인트 없음", true, 0, 0],
  ["무료만", true, 0, 1000],
  ["충전만", true, 3000, 0],
  ["무료와 충전 모두", true, 3000, 1000],
]) {
  test(`${label}: 잔액 표시와 탈퇴 가능 여부`, async () => {
    const f = fixture({ enabled, paid, free });
    const page = await f.open();
    const html = renderToStaticMarkup(page);
    const mustRefund = enabled && paid > 0;
    const showFree = enabled && free > 0;
    assert.equal(disabled.test(html), mustRefund);
    assert.equal(html.includes("남은 충전 포인트: 3,000포인트"), mustRefund);
    assert.equal(html.includes(refund), mustRefund);
    assert.equal(html.includes(siteConfig.phone), mustRefund);
    assert.equal(html.includes("남은 무료 포인트: 1,000포인트"), showFree);
    assert.equal(html.includes(forfeiture), showFree);

    if (mustRefund) {
      assert.deepEqual(await f.submit(), {
        points: { paidBalance: paid, freeBalance: free },
      });
    } else {
      await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
    }
    const reads = enabled ? [summaryRead] : [];
    assert.deepEqual(f.calls, [
      ["page session"],
      ...reads,
      ["action session"],
      ...reads,
      ...(mustRefund ? [] : allowed),
    ]);
  });
}

test("조회에 실패하면 처음부터 막고, 제출 중 실패하면 재시도할 수 있다", async () => {
  const f = fixture();
  f.points.fail = true;
  const initialFailure = renderToStaticMarkup(await f.open());
  assert.match(initialFailure, disabled);
  assert.ok(initialFailure.includes(readFailure));

  f.points.fail = false;
  const openPage = await f.open();
  f.points.fail = true;
  assert.deepEqual(await f.submit(), { points: "unavailable" });
  const failedSubmit = renderToStaticMarkup(openPage);
  assert.doesNotMatch(failedSubmit, disabled);
  assert.ok(failedSubmit.includes(readFailure));
  assert.equal(
    f.calls.some(([name]) => name === "delete_own_account"),
    false,
  );
  f.points.fail = false;
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls.slice(-3), allowed);
});

test("열어 둔 화면에 충전 포인트가 생기면 새 잔액으로 환불 안내를 보여 준다", async () => {
  const f = fixture({ free: 500 });
  const openPage = await f.open();
  assert.doesNotMatch(renderToStaticMarkup(openPage), disabled);
  f.points.paid = 7000;
  f.points.free = 1200;
  await f.submit();
  const html = renderToStaticMarkup(openPage);
  assert.match(html, disabled);
  assert.ok(html.includes("남은 충전 포인트: 7,000포인트"));
  assert.ok(html.includes("남은 무료 포인트: 1,200포인트"));
  assert.ok(html.includes(refund));
  assert.ok(html.includes(siteConfig.phone));
  assert.deepEqual(f.calls, [
    ["page session"],
    summaryRead,
    ["action session"],
    summaryRead,
  ]);
});

test("화면을 연 뒤 무료 포인트만 바뀌면 탈퇴를 막지 않는다", async () => {
  const f = fixture({ free: 500 });
  await f.open();
  f.points.free = 1200;
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls, [
    ["page session"],
    summaryRead,
    ["action session"],
    summaryRead,
    ...allowed,
  ]);
});

test("비로그인은 화면과 액션에서 모두 포인트 조회나 삭제를 하지 않는다", async () => {
  const f = fixture({ signedIn: false, paid: 3000 });
  await assert.rejects(() => f.open(), { message: "/login" });
  assert.deepEqual(await f.submit(), { message: "다시 로그인해 주세요." });
  assert.deepEqual(f.calls, [["page session"], ["action session"]]);
});
