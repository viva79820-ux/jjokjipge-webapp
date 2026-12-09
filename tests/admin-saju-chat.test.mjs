import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) =>
  readFileSync(new URL(file, root), "utf8").replace(/\r\n/g, "\n");

function load(file, adapters = {}) {
  const exports = {};
  const output = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "exports", output)((name) => {
    assert.ok(name in adapters, `${file}: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

function functionBody(source, name) {
  const start = source.search(
    new RegExp(`(?:export\\s+)?async function ${name}\\b`),
  );
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

const orderRules = load("lib/admin/saju-order-rules.ts");
const { verifySajuChatFullRefund } = load("lib/payments/portone.ts", {
  "server-only": {},
});
const chat = load("lib/admin/saju-chat.ts", {
  "server-only": {},
  "@/lib/supabase/server": {
    async createClient() {
      throw new Error("createClient");
    },
  },
  "@/lib/supabase/admin": {
    createAdminClient() {
      throw new Error("createAdminClient");
    },
  },
  "./auth": {
    async requireAdmin() {
      throw new Error("requireAdmin");
    },
  },
  "./saju-order-rules": orderRules,
});

const now = new Date("2026-12-04T04:00:00.000Z");

function pass(overrides) {
  return {
    questions_used: 1,
    questions_total: 10,
    expires_at: "2026-12-11T04:00:00.000Z",
    ...overrides,
  };
}

test("관리자가 아니면 상담권 주문, 상담권 목록과 대화방 요약을 읽지 않는다", async () => {
  const calls = [];
  const guarded = load("lib/admin/saju-chat.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      async createClient() {
        calls.push("client");
        return {
          from(table) {
            calls.push(table);
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return null;
      },
    },
    "./saju-order-rules": orderRules,
  });
  assert.equal(
    await guarded.getSajuChatPassList({ status: "", page: 1 }),
    null,
  );
  assert.equal(await guarded.getSajuChatThreadSummary(now), null);
  assert.equal(
    await guarded.getSajuChatOrder("10000000-0000-4000-8000-000000000001"),
    null,
  );
  assert.deepEqual(calls, ["admin", "admin", "admin"]);
});

test("주문 UUID와 포트원 결제 ID로 정확히 일치하는 주문을 찾고 발급 여부를 구분한다", async () => {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const paymentId = `saju-chat-${id}`;
  const order = {
    id,
    payment_id: paymentId,
    payment_status: "paid",
    amount: 9900,
    currency: "KRW",
    paid_at: "2026-12-08T13:00:00+09:00",
    saju_chat_passes: null,
  };
  const dbUrl = "https://admin-chat.example.test";
  const calls = [];
  const db = createClient(dbUrl, "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
        assert.equal(init.method, "GET");
        assert.equal(
          url.searchParams.get("select"),
          "id,payment_id,payment_status,amount,currency,paid_at,saju_chat_passes(payment_status,questions_used,questions_total)",
        );
        const filters = [...url.searchParams].filter(
          ([key]) => key !== "select",
        );
        assert.equal(filters.length, 1);
        const [[column, expression]] = filters;
        calls.push([column, expression]);
        const expected =
          column === "id" ? `eq.${id.toUpperCase()}` : `eq.${paymentId}`;
        return Response.json(expression === expected ? [order] : []);
      },
    },
  });
  const { getSajuChatOrder } = load("lib/admin/saju-chat.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      createClient() {
        assert.fail("주문 조회에서 회원용 클라이언트를 호출했습니다.");
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
        return db;
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return { userId: "admin" };
      },
    },
    "./saju-order-rules": orderRules,
  });
  assert.deepEqual(await getSajuChatOrder(` ${id.toUpperCase()} `), {
    status: "found",
    query: id.toUpperCase(),
    order: { ...order, saju_chat_passes: null },
  });
  order.saju_chat_passes = {
    payment_status: "paid",
    questions_used: 3,
    questions_total: 10,
  };
  assert.deepEqual(await getSajuChatOrder(paymentId), {
    status: "found",
    query: paymentId,
    order,
  });
  const unmatched = `saju-chat-${id.toUpperCase()}`;
  assert.deepEqual(await getSajuChatOrder(unmatched), {
    status: "not_found",
    query: unmatched,
  });
  assert.deepEqual(await getSajuChatOrder([id, paymentId]), {
    status: "invalid",
  });
  assert.deepEqual(await getSajuChatOrder(paymentId.slice(0, -1)), {
    status: "invalid",
  });
  assert.deepEqual(calls, [
    "admin",
    "service",
    ["id", `eq.${id.toUpperCase()}`],
    "admin",
    "service",
    ["payment_id", `eq.${paymentId}`],
    "admin",
    "service",
    ["payment_id", `eq.${unmatched}`],
    "admin",
    "admin",
  ]);
});

test("상담권 목록의 연결 주문 링크는 필터와 페이지를 유지한다", () => {
  const id = "abcdef00-0000-4000-8000-000000000001";
  assert.equal(
    chat.sajuChatListUrl({ status: "paid", page: 2 }, 2, id),
    `/admin/saju-chat?status=paid&page=2&order=${id}`,
  );
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(
    page,
    /row\.orderId \? \([\s\S]*연결 주문 열기[\s\S]*연결 주문 없음/,
  );
  assert.match(page, /pass \? "발급 완료" : "미발급"/);
});

test("상담권 상태 이름표는 결제 대기·결제 완료·취소·환불이다", () => {
  assert.equal(chat.sajuChatPaymentStatusLabels.pending, "결제 대기");
  assert.equal(chat.sajuChatPaymentStatusLabels.paid, "결제 완료");
  assert.equal(chat.sajuChatPaymentStatusLabels.cancelled, "취소");
  assert.equal(chat.sajuChatPaymentStatusLabels.refunded, "환불");
  assert.deepEqual(chat.sajuChatStatusFilters, [
    "paid",
    "pending",
    "cancelled",
    "refunded",
  ]);
  assert.equal(chat.sajuChatPaymentStatusLabel("paid"), "결제 완료");
  assert.equal(chat.sajuChatPaymentStatusLabel("other"), "알 수 없음");
});

test("남은 상태는 소진을 먼저 보고 만료 시각이 지금과 같거나 이르면 기한 지남이다", () => {
  assert.equal(chat.sajuChatAvailabilityLabels.used_up, "소진");
  assert.equal(chat.sajuChatAvailabilityLabels.expired, "기한 지남");
  assert.equal(chat.sajuChatAvailabilityLabels.usable, "사용 가능");
  assert.equal(
    chat.sajuChatAvailability(pass({ questions_used: 10 }), now),
    "used_up",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({
        questions_used: 10,
        expires_at: "2026-12-01T00:00:00.000Z",
      }),
      now,
    ),
    "used_up",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T04:00:00.000Z" }),
      now,
    ),
    "expired",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T03:59:59.000Z" }),
      now,
    ),
    "expired",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T04:00:00.001Z" }),
      now,
    ),
    "usable",
  );
  assert.equal(
    chat.sajuChatAvailability(pass({ expires_at: null }), now),
    "usable",
  );
});

test("user_id가 없으면 탈퇴 회원이고 있으면 이름 또는 이메일이다", () => {
  assert.equal(
    chat.sajuChatMemberLabel(null, {
      name: "회원 A",
      email: "a@example.invalid",
    }),
    "탈퇴 회원",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", {
      name: "  회원 A  ",
      email: "a@example.invalid",
    }),
    "회원 A",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", {
      name: "  ",
      email: " a@example.invalid ",
    }),
    "a@example.invalid",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", { name: null, email: null }),
    "등록된 이름이 없어요.",
  );
});

test("상담권 번호는 아이디 앞 8자이고 페이지 크기는 사주 주문과 같다", () => {
  assert.equal(
    chat.sajuChatPassNo("12345678-1111-4111-8111-111111111111"),
    "12345678",
  );
  assert.equal(chat.SAJU_CHAT_PAGE_SIZE, orderRules.SAJU_ORDER_PAGE_SIZE);
  assert.equal(chat.sajuChatRecentSince(now), "2026-11-27T04:00:00.000Z");
});

test("대화 메시지와 사주·생년월일은 조회하지 않는다", () => {
  const source = read("lib/admin/saju-chat.ts");
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  const screen = `${source}\n${page}`;
  assert.equal(screen.includes('from("saju_chat_messages")'), false);
  assert.equal(screen.includes("from('saju_chat_messages')"), false);
  assert.equal(source.includes("saju_chat_messages"), false);
  assert.equal(source.includes("birth_input"), false);
  assert.equal(source.includes("guest_key_hash"), false);
  assert.equal(source.includes("gender"), false);
  assert.match(source, /\.select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(source, /from\("profiles"\)\s*\.select\("id,name"\)/);
  for (const name of ["getSajuChatPassList", "getSajuChatThreadSummary"]) {
    const body = functionBody(source, name);
    const guard = body.search(/requireAdmin\s*\(/);
    const query = body.search(/createClient\s*\(|\.from\s*\(/);
    assert.ok(guard >= 0, name);
    assert.ok(query > guard, name);
  }
  assert.match(source, /getUserById/);
  assert.equal(
    /export const (dynamic|revalidate|runtime|instant|maxDuration)/.test(page),
    false,
  );
});

test("관리자 메뉴에 AI 대화가 AI 사용량 옆에 있다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  const entries = [...source.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map(
    (match) => [match[1], match[2]],
  );
  const labels = entries.map(([label]) => label);
  const usage = labels.indexOf("AI 사용량");
  const chatMenu = labels.indexOf("AI 대화");
  assert.equal(chatMenu, usage + 1);
  assert.deepEqual(entries[chatMenu], ["AI 대화", "/admin/saju-chat"]);
  assert.equal(labels.filter((label) => label === "AI 대화").length, 1);
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(page, /getSajuCharacterNames\(\)/);
  assert.match(page, /name=\{names\[row\.characterKey\]\}/);
  const labelsSource = read("lib/admin/saju-product-rules.ts");
  assert.match(labelsSource, /mago: "마고할머니"/);
  assert.match(labelsSource, /seonnyeo: "선녀보살"/);
  assert.match(labelsSource, /todak: "토닥이\(마음천사\)"/);
  assert.equal(page.includes("환불 처리"), false);
  assert.equal(page.includes("수정"), false);
});

function refundFixture({
  admin = true,
  orderOverrides = {},
  issued = true,
  portoneOverrides = {},
  readError = false,
  portoneError = false,
  lock = false,
} = {}) {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const paymentId = `saju-chat-${id}`;
  const order = {
    payment_id: paymentId,
    payment_status: "paid",
    amount: 9_900,
    currency: "KRW",
    ...orderOverrides,
  };
  const pass = issued ? { payment_status: order.payment_status } : null;
  const calls = [];
  let writes = 0;
  const db = createClient("https://refund-db.example.test", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        if (init.method === "GET") {
          calls.push("order");
          assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
          assert.equal(url.searchParams.get("id"), `eq.${id}`);
          assert.equal(
            url.searchParams.get("select"),
            "payment_id,payment_status,amount,currency",
          );
          return readError
            ? Response.json({ code: "42501" }, { status: 403 })
            : Response.json([order]);
        }

        calls.push("rpc");
        assert.equal(init.method, "POST");
        assert.equal(url.pathname, "/rest/v1/rpc/apply_saju_chat_full_refund");
        assert.deepEqual(JSON.parse(init.body), {
          p_order_id: id,
          p_payment_id: paymentId,
          p_refunded_amount: 9_900,
        });
        if (lock) {
          lock = false;
          return Response.json({ code: "55P03" }, { status: 409 });
        }
        for (const row of [order, pass]) {
          if (row?.payment_status !== "paid") continue;
          row.payment_status = "refunded";
          writes++;
        }
        return new Response(null, { status: 204 });
      },
    },
  });
  const { reflectSajuChatFullRefund } = load(
    "lib/admin/saju-chat-refund-actions.ts",
    {
      "next/cache": {
        revalidatePath(path) {
          assert.equal(path, "/admin/saju-chat");
          calls.push("refresh");
        },
      },
      "@/lib/payments/portone": {
        verifySajuChatFullRefund: (storedId) =>
          verifySajuChatFullRefund(storedId, {
            env: { PORTONE_API_SECRET: "fixture-portone" },
            async fetchImpl(url, init) {
              calls.push("portone");
              assert.equal(url, `https://api.portone.io/payments/${paymentId}`);
              assert.equal(init.method, "GET");
              return portoneError
                ? new Response(null, { status: 503 })
                : Response.json({
                    id: paymentId,
                    status: "CANCELLED",
                    currency: "KRW",
                    amount: { total: 9_900, cancelled: 9_900 },
                    ...portoneOverrides,
                  });
            },
          }),
      },
      "@/lib/supabase/admin": {
        createAdminClient() {
          calls.push("service");
          return db;
        },
      },
      "./auth": {
        async requireAdmin() {
          calls.push("admin");
          return admin ? { userId: "admin" } : null;
        },
      },
      "./saju-order-rules": orderRules,
    },
  );
  return {
    calls,
    order,
    pass,
    get writes() {
      return writes;
    },
    run(value = id) {
      const form = new FormData();
      form.set("orderId", value);
      form.set("payment_id", "untrusted-payment-id");
      form.set("amount", "1");
      return reflectSajuChatFullRefund({ success: false, message: "" }, form);
    },
  };
}

test("비관리자와 잘못된 주문 UUID는 주문을 조회하지 않는다", async () => {
  const nonAdmin = refundFixture({ admin: false });
  assert.match((await nonAdmin.run()).message, /관리자 권한/);
  assert.deepEqual(nonAdmin.calls, ["admin"]);
  assert.equal(nonAdmin.writes, 0);

  const invalid = refundFixture();
  assert.match((await invalid.run("not-a-uuid")).message, /주문 UUID/);
  assert.deepEqual(invalid.calls, ["admin"]);
  assert.equal(invalid.writes, 0);
});

test("미결제·부분 환불·금액이나 통화 불일치·조회 오류는 변경 0건이다", async (t) => {
  const blocked = [
    ["미결제", { orderOverrides: { payment_status: "pending" } }, /결제 완료/],
    ["취소", { orderOverrides: { payment_status: "cancelled" } }, /결제 완료/],
    ["주문 금액 불일치", { orderOverrides: { amount: 8_900 } }, /주문 금액/],
    ["주문 통화 불일치", { orderOverrides: { currency: "USD" } }, /통화/],
    ["주문 조회 오류", { readError: true }, /주문을 불러오지 못했습니다/],
    [
      "부분 환불",
      { portoneOverrides: { status: "PARTIAL_CANCELLED" } },
      /전액이 취소/,
    ],
    [
      "포트원 취소 금액 불일치",
      { portoneOverrides: { amount: { total: 9_900, cancelled: 8_900 } } },
      /전액이 취소/,
    ],
    ["포트원 조회 오류", { portoneError: true }, /포트원 결제 정보/],
  ];
  for (const [name, options, expected] of blocked) {
    await t.test(name, async () => {
      const fixture = refundFixture(options);
      const result = await fixture.run();
      assert.equal(result.success, false);
      assert.match(result.message, expected);
      assert.deepEqual(fixture.calls.slice(0, 3), [
        "admin",
        "service",
        "order",
      ]);
      assert.equal(fixture.calls.includes("rpc"), false);
      assert.equal(fixture.calls.includes("refresh"), false);
      assert.equal(fixture.writes, 0);
    });
  }
});

test("동시 요청과 이미 반영된 주문은 같은 성공 결과를 반환한다", async () => {
  const fixture = refundFixture();
  const [first, duplicate] = await Promise.all([fixture.run(), fixture.run()]);
  assert.equal(first.success, true);
  assert.deepEqual(duplicate, first);
  assert.equal(fixture.calls.filter((call) => call === "rpc").length, 2);
  assert.equal(fixture.order.payment_status, "refunded");
  assert.equal(fixture.pass.payment_status, "refunded");
  assert.equal(fixture.writes, 2);

  fixture.calls.length = 0;
  assert.deepEqual(await fixture.run(), first);
  assert.deepEqual(fixture.calls, ["admin", "service", "order", "refresh"]);
  assert.equal(fixture.writes, 2);
});

test("55P03은 변경 없이 재시도를 안내하고 재시도하면 반영한다", async () => {
  const fixture = refundFixture({ lock: true });
  const locked = await fixture.run();
  assert.equal(locked.success, false);
  assert.match(locked.message, /잠시 후 다시 시도/);
  assert.equal(fixture.writes, 0);
  assert.equal(fixture.calls.includes("refresh"), false);

  assert.equal((await fixture.run()).success, true);
  assert.equal(fixture.writes, 2);
});

test("결제 완료·미발급 주문은 발급 없이 주문에만 환불을 반영한다", async () => {
  const fixture = refundFixture({ issued: false });
  assert.equal((await fixture.run()).success, true);
  assert.deepEqual(fixture.calls, [
    "admin",
    "service",
    "order",
    "portone",
    "rpc",
    "refresh",
  ]);
  assert.equal(fixture.order.payment_status, "refunded");
  assert.equal(fixture.pass, null);
  assert.equal(fixture.writes, 1);
});
