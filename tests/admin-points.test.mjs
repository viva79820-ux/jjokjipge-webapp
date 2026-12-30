import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";

const memberId = "11111111-0000-4000-8000-000000000001";
const adminId = "11111111-0000-4000-8000-000000000002";
const accountId = "11111111-0000-4000-8000-000000000003";
const requestKey = "11111111-0000-4000-8000-000000000004";
const transactionId = "11111111-0000-4000-8000-000000000005";
const email = "fixture-member@example.invalid";
const admin = { userId: adminId };
const signIn = new Error("로그인 화면으로 이동");
const previous = { success: false, message: "" };

function compile(file, ...globals) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  return new Function(
    "require",
    "exports",
    "Date",
    ...globals,
    ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  );
}

const runDetails = compile("lib/admin/points.ts");
const runMemberPoints = compile("lib/points/member.ts");
const runActions = compile("lib/admin/point-actions.ts");
const runAdjustmentForm = compile(
  "app/admin/(panel)/points/adjustment-form.tsx",
  "FormData",
  "window",
);
const runValidation = compile("lib/member-auth/validation.ts");
const inquiryValidation = {};
compile("lib/inquiries/validation.ts")(
  () => assert.fail("unexpected inquiry validation import"),
  inquiryValidation,
  Date,
);
const validation = {};
runValidation(
  (name) => {
    assert.equal(name, "@/lib/inquiries/validation");
    return inquiryValidation;
  },
  validation,
  Date,
);

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const adjustment = (values = {}) =>
  form({
    userId: memberId,
    operation: "grant",
    amount: "300",
    reason: "  검수 지급  ",
    requestKey,
    ...values,
  });

function mockPoints() {
  const state = {
    session: admin,
    now: "2028-02-28T15:15:00.000Z",
    calls: [],
    free: 500,
    paid: 1000,
    hasAccount: true,
    match: true,
    ledger: new Map(),
    history: Array.from({ length: 41 }, (_, index) => {
      const type = ["grant", "spend", "restore", "revoke", "expire"][index % 5];
      return {
        id: `row-${index + 1}`,
        type,
        paid_amount: 0,
        free_amount: index + 1,
        reason:
          type === "spend" || type === "expire"
            ? "fixed_code"
            : `사유 ${index + 1}`,
        created_at: "2026-12-29T04:00:00Z",
      };
    }),
  };
  const apiError = (message, status = 400) =>
    Response.json({ message }, { status });
  const options = {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        const endpoint = url.pathname.split("/").at(-1);
        const body = init.body ? JSON.parse(init.body) : undefined;
        const call = {
          endpoint,
          authorization: new Headers(init.headers).get("authorization"),
          method: init.method,
          params: url.searchParams,
          body,
        };
        state.calls.push(call);
        if (state.failed === endpoint) return apiError("fixture failure", 500);
        if (url.pathname === `/auth/v1/admin/users/${memberId}`) {
          return state.match
            ? Response.json({ id: memberId, email })
            : apiError("not found", 404);
        }
        switch (endpoint) {
          case "profiles":
            return Response.json(state.match ? [{ name: "검수 회원" }] : []);
          case "find_point_member":
            return Response.json(
              state.match && body.p_email === email
                ? [{ user_id: memberId }]
                : [],
            );
          case "get_point_summary":
            return Response.json(
              state.summaryMissing
                ? null
                : {
                    paid_balance: state.paid,
                    free_balance: state.free,
                    expiring_amount: state.free,
                    next_expires_at: null,
                  },
            );
          case "point_accounts":
            return Response.json(state.hasAccount ? [{ id: accountId }] : []);
          case "point_transactions": {
            const offset = Number(call.params.get("offset"));
            const limit = Number(call.params.get("limit"));
            return Response.json(state.history.slice(offset, offset + limit));
          }
          case "grant_points":
          case "revoke_points": {
            if (state.rpcError) return apiError(state.rpcError);
            const comparable = { ...body };
            delete comparable.p_expires_at;
            const signature = JSON.stringify([endpoint, comparable]);
            const prior = state.ledger.get(body.p_request_key);
            if (prior) {
              return prior === signature
                ? Response.json(transactionId)
                : apiError("POINT_REQUEST_CONFLICT");
            }
            if (endpoint === "revoke_points" && body.p_amount > state.free)
              return apiError("POINT_BALANCE_INSUFFICIENT");
            state.free +=
              endpoint === "grant_points" ? body.p_amount : -body.p_amount;
            state.ledger.set(body.p_request_key, signature);
            return Response.json(transactionId);
          }
          default:
            return apiError("unexpected fixture endpoint", 400);
        }
      },
    },
  };
  const sessionDb = createClient(
    "http://mock.invalid",
    "fixture-session",
    options,
  );
  const serviceDb = createClient(
    "http://mock.invalid",
    "fixture-service",
    options,
  );
  const details = {};
  const memberPoints = {};
  const actions = {};
  const modules = {
    "server-only": {},
    "next/cache": {
      revalidatePath: (path) =>
        state.calls.push({ endpoint: "revalidate", path }),
    },
    "next/navigation": {
      redirect: (path) => {
        state.calls.push({ endpoint: "redirect", path });
        throw new Error(path);
      },
    },
    "./auth": {
      requireAdmin: async () => {
        state.calls.push({ endpoint: "auth" });
        if (state.session === undefined) throw signIn;
        return state.session;
      },
    },
    "./points": details,
    "@/lib/member-auth/validation": validation,
    "@/lib/points/member": memberPoints,
    "@/lib/supabase/admin": {
      createAdminClient: () => {
        state.calls.push({ endpoint: "service-client" });
        return serviceDb;
      },
    },
    "@/lib/supabase/server": {
      createClient: async () => {
        state.calls.push({ endpoint: "session-client" });
        return sessionDb;
      },
    },
  };
  const resolveModule = (name) => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  };
  class FixtureDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [state.now]));
    }
  }
  runMemberPoints(resolveModule, memberPoints, FixtureDate);
  runDetails(resolveModule, details, FixtureDate);
  runActions(resolveModule, actions, FixtureDate);
  return { state, ...details, ...actions };
}

test("비로그인과 일반 회원은 데이터 조회와 두 서버 액션에서 권한 확인 뒤 중단한다", async () => {
  const fixture = mockPoints();
  for (const call of [
    () => fixture.getAdminPointDetails(memberId),
    () => fixture.findPointMember(previous, form({ email })),
    () => fixture.adjustMemberPoints(adjustment()),
    () => fixture.adjustMemberPoints(adjustment({ operation: "revoke" })),
  ]) {
    fixture.state.calls.length = 0;
    fixture.state.session = undefined;
    await assert.rejects(call, signIn);
    assert.deepEqual(fixture.state.calls, [{ endpoint: "auth" }]);
    fixture.state.calls.length = 0;
    fixture.state.session = null;
    const result = await call();
    assert.ok(
      result === null ||
        (!result.success && /관리자 권한/.test(result.message)),
    );
    assert.deepEqual(fixture.state.calls, [{ endpoint: "auth" }]);
  }
});

test("회원 찾기는 이메일 전체를 POST 본문에 보내고 회원 ID만으로 이동한다", async () => {
  const { state, findPointMember } = mockPoints();
  assert.match(
    (await findPointMember(previous, form({ email: "fixture-member" })))
      .message,
    /주소 전체/,
  );
  assert.deepEqual(state.calls, [{ endpoint: "auth" }]);
  const target = `/admin/points?member=${memberId}`;
  await assert.rejects(
    () =>
      findPointMember(
        previous,
        form({ email: " FIXTURE-MEMBER@EXAMPLE.INVALID " }),
      ),
    { message: target },
  );
  const rpc = state.calls.find((call) => call.endpoint === "find_point_member");
  assert.equal(rpc.authorization, "Bearer fixture-service");
  assert.equal(rpc.method, "POST");
  assert.equal(rpc.params.toString(), "");
  assert.deepEqual(rpc.body, { p_email: email });
  assert.deepEqual(state.calls.at(-1), { endpoint: "redirect", path: target });
  state.match = false;
  assert.match(
    (await findPointMember(previous, form({ email }))).message,
    /일치하는 회원/,
  );
  state.failed = "find_point_member";
  assert.match(
    (await findPointMember(previous, form({ email }))).message,
    /조회하지 못했습니다/,
  );
});

test("선택한 회원의 잔액·30일 내 만료분과 최신순 내역을 20건씩 읽고 고정 사유는 숨긴다", async () => {
  const { state, getAdminPointDetails } = mockPoints();
  const first = await getAdminPointDetails(memberId);
  assert.deepEqual(first.member, { id: memberId, name: "검수 회원", email });
  assert.deepEqual(
    Object.fromEntries(
      state.calls
        .filter(({ authorization }) => authorization)
        .map(({ endpoint, authorization }) => [endpoint, authorization]),
    ),
    {
      profiles: "Bearer fixture-session",
      [memberId]: "Bearer fixture-service",
      get_point_summary: "Bearer fixture-service",
      point_accounts: "Bearer fixture-service",
      point_transactions: "Bearer fixture-service",
    },
  );
  assert.deepEqual(first.summary, {
    paid_balance: 1000,
    free_balance: 500,
    expiring_amount: 500,
    next_expires_at: null,
  });
  assert.equal(first.history.length, 20);
  assert.deepEqual(
    first.history.slice(0, 5).map((row) => row.reason),
    ["사유 1", null, "사유 3", "사유 4", null],
  );
  assert.equal(first.hasNext, true);
  const second = await getAdminPointDetails(memberId, "2");
  assert.equal(second.history.length, 20);
  assert.equal(second.history[0].id, "row-21");
  assert.equal(second.hasNext, true);
  const last = await getAdminPointDetails(memberId, "3");
  assert.equal(last.history.length, 1);
  assert.equal(last.hasNext, false);
  const queries = state.calls.filter(
    (call) => call.endpoint === "point_transactions",
  );
  for (const [index, call] of queries.entries()) {
    assert.equal(call.params.get("account_id"), `eq.${accountId}`);
    assert.equal(call.params.get("order"), "created_at.desc,id.asc");
    assert.equal(call.params.get("offset"), String(index * 20));
    assert.equal(call.params.get("limit"), "21");
    assert.equal(
      call.params.get("select"),
      "id,type,paid_amount,free_amount,reason,created_at",
    );
  }
  assert.deepEqual(
    state.calls.find((call) => call.endpoint === "get_point_summary").body,
    {
      p_user_id: memberId,
    },
  );
});

test("관리자 내역에 충전 환불과 환불 취소의 이름·부호를 표시한다", async () => {
  const { state, getAdminPointDetails } = mockPoints();
  state.history = [
    ...["refund", "refund_cancel"].map((type, index) => ({
      ...state.history[index + 1],
      type,
      paid_amount: 30_000,
      free_amount: 900,
      reason: index === 0 ? "관리자 전용 환불 사유" : "포인트 충전 환불 취소",
    })),
    state.history[0],
  ];
  const empty = () => null;
  const page = {};
  const imports = {
    "react/jsx-runtime": jsxRuntime,
    react: { Suspense: "div" },
    "@/components/admin/access-denied": { AdminAccessDenied: empty },
    "@/components/admin/admin-skeleton": {
      AdminPageSkeleton: empty,
      gateAdminPage: async () => true,
    },
    "@/components/ui/button": { Button: empty },
    "@/lib/admin/points": { getAdminPointDetails, pointHistoryPageSize: 20 },
    "@/lib/admin/reservation-rules": { formatTime: (value) => value },
    "./adjustment-form": { PointAdjustmentForm: empty },
    "./member-search": { PointMemberSearch: empty },
  };
  compile("app/admin/(panel)/points/page.tsx")(
    (name) => {
      assert.ok(Object.hasOwn(imports, name), name);
      return imports[name];
    },
    page,
    Date,
  );
  const content = page.default({
    searchParams: Promise.resolve({ member: memberId }),
  }).props.children;
  const html = renderToStaticMarkup(await content.type(content.props));
  assert.match(html, />충전 환불<\/p>/);
  assert.match(html, />환불 취소<\/p>/);
  assert.match(html, />지급<\/p>/);
  assert.match(html, /충전 −30,000 포인트/);
  assert.match(html, /무료 −900 포인트/);
  assert.match(html, /충전 \+30,000 포인트/);
  assert.match(html, /무료 \+900 포인트/);
  assert.match(html, /관리자 전용 환불 사유/);
  assert.match(html, /포인트 충전 환불 취소/);
});

test("정말 모르는 거래 종류는 관리자 내역의 조회 오류로 표시한다", async () => {
  const { state, getAdminPointDetails } = mockPoints();
  for (const type of ["future_transaction", "constructor"]) {
    state.history[1].type = type;
    assert.deepEqual(await getAdminPointDetails(memberId), { status: "error" });
  }
});

test("조회 실패는 0포인트나 빈 내역으로 바뀌지 않고 거래 없는 회원만 빈 내역을 받는다", async () => {
  const { state, getAdminPointDetails } = mockPoints();
  for (const endpoint of [
    "profiles",
    memberId,
    "get_point_summary",
    "point_accounts",
    "point_transactions",
  ]) {
    state.failed = endpoint;
    assert.deepEqual(await getAdminPointDetails(memberId), { status: "error" });
  }
  state.failed = undefined;
  state.summaryMissing = true;
  assert.deepEqual(await getAdminPointDetails(memberId), { status: "error" });
  state.summaryMissing = false;
  state.calls.length = 0;
  assert.deepEqual(await getAdminPointDetails(email), { status: "invalid" });
  assert.deepEqual(await getAdminPointDetails(memberId, ["1", "2"]), {
    status: "invalid",
  });
  assert.deepEqual(
    state.calls.map(({ endpoint }) => endpoint),
    ["auth", "auth"],
  );
  state.match = false;
  assert.deepEqual(await getAdminPointDetails(memberId), {
    status: "not_found",
  });
  state.match = true;
  state.hasAccount = false;
  state.free = 0;
  state.paid = 0;
  state.calls.length = 0;
  const empty = await getAdminPointDetails(memberId);
  assert.equal(empty.status, "found");
  assert.equal(empty.summary.paid_balance, 0);
  assert.deepEqual(empty.history, []);
  assert.equal(
    state.calls.some(({ endpoint }) => endpoint === "point_transactions"),
    false,
  );
});

test("잘못된 금액·빈 사유·회원 ID·요청 키·처리 종류는 장부에 보내지 않는다", async () => {
  const { state, adjustMemberPoints } = mockPoints();
  for (const amount of [
    "",
    "0",
    "-1",
    "1.5",
    "1e2",
    "1000001",
    "1,000",
    " 3 ",
  ]) {
    assert.match(
      (await adjustMemberPoints(adjustment({ amount }))).message,
      /정수/,
    );
  }
  for (const operation of ["grant", "revoke"]) {
    assert.match(
      (await adjustMemberPoints(adjustment({ operation, reason: " \t\n " })))
        .message,
      /사유/,
    );
  }
  for (const values of [
    { userId: email },
    { requestKey: "" },
    { operation: "paid" },
  ]) {
    assert.match(
      (await adjustMemberPoints(adjustment(values))).message,
      /입력값/,
    );
  }
  assert.ok(state.calls.every(({ endpoint }) => endpoint === "auth"));
});

test("서버는 세션 관리자 ID와 무료 종류만 보내고 같은 키를 두 번 써도 한 번만 지급한다", async () => {
  const { state, adjustMemberPoints } = mockPoints();
  const submitted = adjustment({
    p_kind: "paid",
    p_admin_id: memberId,
    p_expires_at: "2099-01-01",
  });
  assert.equal((await adjustMemberPoints(submitted)).success, true);
  state.now = "2028-02-28T15:16:00.000Z";
  assert.equal((await adjustMemberPoints(submitted)).success, true);
  assert.equal(state.free, 800);
  assert.equal(state.paid, 1000);
  const grants = state.calls.filter((call) => call.endpoint === "grant_points");
  assert.ok(
    grants.every(
      ({ authorization }) => authorization === "Bearer fixture-service",
    ),
  );
  assert.deepEqual(grants[0].body, {
    p_user_id: memberId,
    p_amount: 300,
    p_reason: "검수 지급",
    p_request_key: requestKey,
    p_admin_id: adminId,
    p_kind: "free",
    p_expires_at: "2029-02-27T15:15:00.000Z",
  });
  assert.deepEqual(grants[1].body, {
    ...grants[0].body,
    p_expires_at: "2029-02-27T15:16:00.000Z",
  });
  assert.match(
    (await adjustMemberPoints(adjustment({ amount: "301" }))).message,
    /다른 내용/,
  );
  assert.equal(state.free, 800);
  assert.deepEqual(
    state.calls
      .filter(({ endpoint }) => endpoint === "revalidate")
      .map(({ path }) => path),
    ["/admin/points", "/admin/points"],
  );
});

test("회수는 무료 잔액만 쓰며 잔액 부족과 DB 오류를 이름별로 안내한다", async () => {
  const { state, adjustMemberPoints } = mockPoints();
  const over = await adjustMemberPoints(
    adjustment({ operation: "revoke", amount: "501" }),
  );
  assert.deepEqual(over, {
    success: false,
    message: "회수할 수 있는 무료 포인트가 부족합니다.",
  });
  assert.equal(state.free, 500);
  assert.equal(state.paid, 1000);
  for (const [name, message] of [
    ["POINT_INVALID_INPUT", /입력값/],
    ["POINT_MEMBER_NOT_FOUND", /일치하는 회원/],
    ["POINT_REQUEST_CONFLICT", /다른 내용/],
    ["unrecognized details", /같은 요청으로/],
  ]) {
    state.rpcError = name;
    assert.match((await adjustMemberPoints(adjustment())).message, message);
  }
  assert.equal(
    state.calls.some(({ endpoint }) => endpoint === "revalidate"),
    false,
  );
  state.rpcError = undefined;
  assert.equal(
    (await adjustMemberPoints(adjustment({ operation: "revoke", amount: "1" })))
      .success,
    true,
  );
  assert.deepEqual(
    state.calls.findLast(({ endpoint }) => endpoint === "revoke_points").body,
    {
      p_user_id: memberId,
      p_amount: 1,
      p_reason: "검수 지급",
      p_request_key: requestKey,
      p_admin_id: adminId,
    },
  );
  assert.equal(state.free, 499);
  assert.equal(state.paid, 1000);
});

test("지급 상한인 1,000,000포인트를 처리한다", async () => {
  const { state, adjustMemberPoints } = mockPoints();
  const result = await adjustMemberPoints(adjustment({ amount: "1000000" }));
  assert.equal(result.success, true);
  assert.equal(state.free, 1_000_500);
});

test("결과 불명 상태로 닫을 때만 폼을 비우고 최신 내역을 다시 읽는다", async () => {
  const { state, adjustMemberPoints } = mockPoints();
  const route = `/admin/points?member=${memberId}`;
  const routeCalls = [];
  let draft = {};
  const fields = { reset: () => (draft = {}) };
  class FixtureFormData extends FormData {
    constructor(formElement) {
      super();
      if (formElement === fields) {
        for (const [name, value] of Object.entries(draft))
          this.set(name, value);
      }
    }
  }
  let slot;
  let transition;
  const hooks = [];
  const useSlot = (initial) => {
    const index = slot++;
    if (!(index in hooks)) hooks[index] = initial;
    return [hooks[index], (value) => (hooks[index] = value)];
  };
  const Modal = () => null;
  const modules = {
    "react/jsx-runtime": jsxRuntime,
    react: {
      useId: () => "fixture-id",
      useRef: (initial) => useSlot({ current: initial ?? fields })[0],
      useState: useSlot,
      useTransition: () => [false, (run) => (transition = run())],
    },
    "next/navigation": {
      useRouter: () => ({
        refresh: () => routeCalls.push("refresh"),
        replace: (url) => routeCalls.push(url),
      }),
    },
    "@/components/ui/button": { Button: () => null },
    "@/components/ui/modal": { Modal },
    "@/lib/admin/point-actions": { adjustMemberPoints },
  };
  const exports = {};
  runAdjustmentForm((name) => modules[name], exports, Date, FixtureFormData, {
    location: { href: `http://mock.invalid${route}&page=2` },
  });
  const { PointAdjustmentForm } = exports;
  const parts = () => {
    slot = 0;
    return PointAdjustmentForm({ member: { id: memberId, email } }).props
      .children;
  };
  const review = () =>
    parts()
      .find((node) => node?.type === "form")
      .props.onSubmit({
        preventDefault() {},
        currentTarget: fields,
      });
  const dialog = () => parts().find((node) => node?.type === Modal)?.props;
  const confirm = async () => {
    dialog().footer.props.children[1].props.onClick();
    await transition;
  };

  draft = { operation: "revoke", amount: "501", reason: "검수 회수" };
  review();
  await confirm();
  assert.equal(dialog().footer.props.children[0].props.children, "수정하기");
  dialog().onClose();
  assert.equal(draft.amount, "501");
  assert.deepEqual(routeCalls, []);

  state.rpcError = "fixture transport failure";
  draft = { operation: "grant", amount: "300", reason: "검수 지급" };
  review();
  await confirm();
  assert.equal(dialog().footer.props.children[0].props.children, "닫기");
  await confirm();
  const writes = state.calls.filter(
    ({ endpoint }) => endpoint === "grant_points",
  );
  assert.equal(writes.length, 2);
  assert.equal(writes[0].body.p_request_key, writes[1].body.p_request_key);
  dialog().onClose();
  assert.deepEqual(routeCalls, [route, "refresh"]);
  assert.deepEqual(draft, {});
  assert.equal(
    parts().find((node) => node?.props.role === "status")?.props.children,
    "처리됐는지 최근 내역을 먼저 확인해 주세요.",
  );
  review();
  assert.equal(dialog(), undefined);
  assert.equal(
    state.calls.filter(({ endpoint }) => endpoint === "grant_points").length,
    2,
  );
});
