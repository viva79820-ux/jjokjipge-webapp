import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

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

test("관리자가 아니면 상담권 목록과 대화방 요약을 막는다", async () => {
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
  assert.deepEqual(calls, ["admin", "admin"]);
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
  assert.match(page, /sajuCharacterLabels\[row\.characterKey\]/);
  const labelsSource = read("lib/admin/saju-product-rules.ts");
  assert.match(labelsSource, /mago: "마고할머니"/);
  assert.match(labelsSource, /seonnyeo: "선녀보살"/);
  assert.match(labelsSource, /todak: "토닥이\(마음천사\)"/);
  assert.equal(page.includes("환불 처리"), false);
  assert.equal(page.includes("수정"), false);
});
