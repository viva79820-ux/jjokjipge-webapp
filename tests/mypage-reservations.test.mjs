import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const memberId = "22222222-2222-4222-8222-222222222222";

function load(specifier, adapters) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (
          name === "react" ||
          name === "react/jsx-runtime" ||
          name === "react-dom/server"
        )
          return require(name);
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

function harness(response) {
  const calls = [];
  const query = {
    select(columns) {
      calls.push(["select", columns]);
      return query;
    },
    eq(column, value) {
      calls.push(["eq", column, value]);
      return query;
    },
    order(column, options) {
      calls.push(["order", column, options]);
      return query;
    },
    async returns() {
      calls.push(["returns"]);
      return response;
    },
  };
  const reservationsModule = load("../lib/member-auth/reservations.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      createClient: async () => ({
        from(table) {
          calls.push(["from", table]);
          return query;
        },
      }),
    },
  });
  return { ...reservationsModule, calls };
}

test("member reservations select only display fields and filter by session member id", async () => {
  const row = {
    id: "11111111-1111-4111-8111-111111111111",
    reservation_no: "R-20261125-0001",
    status: "confirmed",
    starts_at: "2026-11-25T03:00:00.000Z",
    ends_at: "2026-11-25T03:30:00.000Z",
    product_name: "테스트 상담",
    counselors: { name: "상담사 A" },
  };
  const h = harness({ data: [row], error: null });

  assert.deepEqual(await h.getMemberReservations(memberId), [row]);
  assert.deepEqual(h.calls, [
    ["from", "reservations"],
    [
      "select",
      "id,reservation_no,status,cancel_reason,starts_at,ends_at,product_name,counselors(name)",
    ],
    ["eq", "user_id", memberId],
    ["order", "starts_at", { ascending: false }],
    ["order", "id", { ascending: false }],
    ["returns"],
  ]);
});

test("member reservation failures stay generic", async () => {
  const h = harness({
    data: null,
    error: { code: "42501", details: "private" },
  });
  await assert.rejects(
    () => h.getMemberReservations(memberId),
    /회원 예약 내역을 불러오지 못했습니다/,
  );
});

test("mypage renders status, schedule, counselor, product and an empty state", () => {
  const page = readFileSync(
    new URL("../app/(site)/mypage/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const shell = readFileSync(
    new URL("../components/member-auth/mypage-skeleton.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const component = readFileSync(
    new URL(
      "../components/member-auth/reservation-history.tsx",
      import.meta.url,
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const data = readFileSync(
    new URL("../lib/member-auth/reservations.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const migration = readFileSync(
    new URL(
      "../supabase/migrations/20261102035714_reservations_schema.sql",
      import.meta.url,
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");

  assert.match(page, /getMemberReservations\(member\.id\)/);
  assert.match(shell, /회원 계정으로 예약한 내역만 보여요/);
  assert.match(component, /예약·상담 내역/);
  assert.match(component, /StatusBadge/);
  assert.match(component, /상담사/);
  assert.match(component, /상담 상품/);
  assert.match(component, /상담 일시/);
  assert.match(component, /회원 계정으로 예약한 내역이 없어요/);
  assert.doesNotMatch(data, /createAdminClient|SUPABASE_SECRET_KEY/);
  assert.match(data, /cancel_reason/);
  assert.doesNotMatch(data, /customer_(?:name|phone|email)|depositor_name/);
  assert.match(
    migration,
    /create policy reservations_select_own_or_admin on public\.reservations for select to authenticated using \(user_id = \(select auth\.uid\(\)\) or \(select private\.is_admin\(\)\)\);/,
  );
  assert.match(component, /cancelReason=\{reservation\.cancel_reason\}/);
});

test("member history labels a deposit expiry apart from a normal cancellation", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { ReservationHistory } = load(
    "../components/member-auth/reservation-history.tsx",
    {
      "next/link": {
        __esModule: true,
        default: (props) => React.createElement("a", props),
      },
    },
  );
  const shared = {
    starts_at: "2026-11-25T03:00:00.000Z",
    ends_at: "2026-11-25T03:30:00.000Z",
    product_name: "테스트 상담",
    counselors: { name: "상담사 A" },
  };
  const html = renderToStaticMarkup(
    React.createElement(ReservationHistory, {
      reservations: [
        {
          ...shared,
          id: "10000000-0000-4000-8000-000000000001",
          reservation_no: "R-20261125-0001",
          status: "cancelled",
          cancel_reason: "입금 기한 경과",
        },
        {
          ...shared,
          id: "10000000-0000-4000-8000-000000000002",
          reservation_no: "R-20261125-0002",
          status: "cancelled",
          cancel_reason: "고객 요청",
        },
        {
          ...shared,
          id: "10000000-0000-4000-8000-000000000003",
          reservation_no: "R-20261125-0003",
          status: "confirmed",
          cancel_reason: null,
        },
        {
          ...shared,
          id: "10000000-0000-4000-8000-000000000004",
          reservation_no: "R-20261125-0004",
          status: "pending_payment",
          cancel_reason: null,
        },
      ],
      reviewedReservationIds: new Set(),
      reviewsReady: false,
    }),
  );
  const list = html.slice(0, html.indexOf("</ol>"));
  const badges = [
    ...list.matchAll(
      /data-reservation-status="([^"]+)" class="([^"]*)">([^<]*)</g,
    ),
  ].map((match) => ({
    status: match[1],
    className: match[2],
    label: match[3],
  }));
  assert.deepEqual(
    badges.map((badge) => [badge.status, badge.label]),
    [
      ["cancelled", "입금 기한 경과로 취소"],
      ["cancelled", "예약 취소"],
      ["confirmed", "예약 확정"],
      ["pending_payment", "입금 대기"],
    ],
  );
  assert.equal(badges[0].className, badges[1].className);
  assert.match(badges[0].className, /rounded-full/);
  assert.match(badges[0].className, /bg-border/);
  assert.match(badges[0].className, /text-foreground/);
  assert.match(badges[2].className, /bg-brand/);
  assert.match(badges[2].className, /text-on-brand/);
  assert.match(badges[3].className, /bg-halo/);
  assert.match(badges[3].className, /text-foreground/);
});
