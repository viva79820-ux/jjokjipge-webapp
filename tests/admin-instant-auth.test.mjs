import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(name)) found.push(path);
  }
  return found;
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

function assertGuarded(file, name, callees) {
  const body = functionBody(read(file), name);
  const guard = body.search(/gateAdminPage\s*\(|requireAdmin\s*\(/);
  assert.ok(guard >= 0, `${file} ${name} has no admin check`);
  for (const callee of callees) {
    const call = body.search(new RegExp(`<${callee}\\b|\\b${callee}\\s*\\(`));
    assert.ok(call >= 0, `${file} ${name} does not call ${callee}`);
    assert.ok(guard < call, `${file} ${name} calls ${callee} before the check`);
  }
}

const pageGates = [
  ["app/admin/(panel)/page.tsx", "Dashboard", ["getDashboard"]],
  ["app/admin/(panel)/orders/page.tsx", "Orders", ["getOrderList"]],
  ["app/admin/(panel)/orders/[id]/page.tsx", "Detail", ["getOrderDetail"]],
  [
    "app/admin/(panel)/reservations/page.tsx",
    "Reservations",
    ["getReservationList"],
  ],
  [
    "app/admin/(panel)/reservations/[id]/page.tsx",
    "Detail",
    ["getReservationDetail"],
  ],
  [
    "app/admin/(panel)/lectures/page.tsx",
    "LectureModeration",
    ["readLectureStorageForAdmin", "listLecturesForAdmin"],
  ],
  [
    "app/admin/(panel)/lectures/[id]/page.tsx",
    "LectureDetail",
    ["readLectureDetailForAdmin"],
  ],
  [
    "app/admin/(panel)/teachers/page.tsx",
    "TeachersPage",
    ["lookupMember", "listTeachers"],
  ],
  ["app/admin/(panel)/reviews/page.tsx", "Body", ["AdminReviewsPage"]],
  ["app/admin/(panel)/support/page.tsx", "Entry", ["redirect"]],
  ["app/admin/(panel)/support/inquiries/page.tsx", "Body", ["SupportList"]],
  [
    "app/admin/(panel)/support/inquiries/[id]/page.tsx",
    "Body",
    ["SupportDetail"],
  ],
  ["app/admin/(panel)/support/faqs/page.tsx", "Body", ["SupportList"]],
  ["app/admin/(panel)/support/faqs/new/page.tsx", "Body", ["SupportDetail"]],
  ["app/admin/(panel)/support/faqs/[id]/page.tsx", "Body", ["SupportDetail"]],
  ["app/admin/(panel)/stores/page.tsx", "Body", ["StoreAdminListPage"]],
  ["app/admin/(panel)/stores/new/page.tsx", "Body", ["StoreEditorPage"]],
  ["app/admin/(panel)/stores/[id]/page.tsx", "Body", ["StoreEditorPage"]],
  ["app/admin/(panel)/shop-products/page.tsx", "Body", ["ProductListPage"]],
  [
    "app/admin/(panel)/shop-products/new/page.tsx",
    "Body",
    ["ProductEditorPage"],
  ],
  [
    "app/admin/(panel)/shop-products/[id]/page.tsx",
    "Body",
    ["ProductEditorPage"],
  ],
  ["app/admin/(panel)/notices/page.tsx", "Body", ["NoticeListPage"]],
  ["app/admin/(panel)/notices/new/page.tsx", "Body", ["NoticeEditorPage"]],
  ["app/admin/(panel)/notices/[id]/page.tsx", "Body", ["NoticeEditorPage"]],
  ["app/admin/(panel)/counselors/page.tsx", "Body", ["CounselorAdminListPage"]],
  [
    "app/admin/(panel)/counselors/new/page.tsx",
    "Body",
    ["CounselorEditorPage"],
  ],
  [
    "app/admin/(panel)/counselors/[id]/page.tsx",
    "Body",
    ["CounselorEditorPage"],
  ],
  [
    "app/admin/(panel)/counselors/[id]/products/page.tsx",
    "Body",
    ["ProductListPage"],
  ],
  [
    "app/admin/(panel)/counselors/[id]/products/new/page.tsx",
    "Body",
    ["ProductEditorPage"],
  ],
  [
    "app/admin/(panel)/counselors/[id]/products/[productId]/page.tsx",
    "Body",
    ["ProductEditorPage"],
  ],
  ["app/admin/(panel)/contents/page.tsx", "Body", ["AdminContentListPage"]],
  [
    "app/admin/(panel)/contents/new/page.tsx",
    "Body",
    ["AdminContentEditorPage"],
  ],
  [
    "app/admin/(panel)/contents/[id]/page.tsx",
    "Body",
    ["AdminContentEditorPage"],
  ],
  ["app/admin/(panel)/classes/page.tsx", "Body", ["ClassListPage"]],
  ["app/admin/(panel)/classes/new/page.tsx", "Body", ["ClassEditorPage"]],
  ["app/admin/(panel)/classes/[id]/page.tsx", "Body", ["ClassEditorPage"]],
];

const componentGates = [
  ["components/admin/reviews-page.tsx", "AdminReviewsPage", ["adminReviewList"]],
  [
    "components/admin/support-list.tsx",
    "SupportList",
    ["getFaqList", "getInquiryList"],
  ],
  [
    "components/admin/support-detail.tsx",
    "SupportDetail",
    ["getFaqDetail", "getInquiryDetail"],
  ],
  [
    "components/admin/stores/pages.tsx",
    "StoreAdminListPage",
    ["storeAdminList"],
  ],
  [
    "components/admin/stores/pages.tsx",
    "StoreEditorPage",
    ["storeAdminDetail"],
  ],
  ["components/products/pages.tsx", "ProductListPage", ["adminProductList"]],
  [
    "components/products/editor-page.tsx",
    "ProductEditorPage",
    ["adminProductDetail"],
  ],
  ["components/notices/pages.tsx", "NoticeListPage", ["noticeList"]],
  ["components/notices/editor-page.tsx", "NoticeEditorPage", ["noticeDetail"]],
  [
    "components/admin/counselors/pages.tsx",
    "CounselorAdminListPage",
    ["counselorAdminList"],
  ],
  [
    "components/admin/counselors/pages.tsx",
    "CounselorEditorPage",
    ["adminStores", "counselorAdminDetail"],
  ],
  [
    "components/admin/counselor-products/pages.tsx",
    "ProductListPage",
    ["counselorProductAdminList"],
  ],
  [
    "components/admin/counselor-products/pages.tsx",
    "ProductEditorPage",
    ["counselorProductAdminContext"],
  ],
  [
    "components/contents/pages.tsx",
    "AdminContentListPage",
    ["adminContentList"],
  ],
  [
    "components/contents/editor-page.tsx",
    "AdminContentEditorPage",
    ["adminContent"],
  ],
  ["components/classes/pages.tsx", "ClassListPage", ["adminClassList"]],
  [
    "components/classes/editor-page.tsx",
    "ClassEditorPage",
    ["adminClassDetail"],
  ],
];

const dataFns = [
  ["lib/admin/dashboard.ts", "getDashboard"],
  ["lib/admin/orders.ts", "getOrderList"],
  ["lib/admin/orders.ts", "getOrderDetail"],
  ["lib/admin/reservations.ts", "getReservationList"],
  ["lib/admin/reservations.ts", "getReservationDetail"],
  ["lib/lectures/admin-read.ts", "readLectureStorageForAdmin"],
  ["lib/lectures/admin-read.ts", "readLectureDetailForAdmin"],
  ["lib/lectures/admin.ts", "listLecturesForAdmin"],
  ["lib/lectures/admin.ts", "lookupMember"],
  ["lib/lectures/admin.ts", "listTeachers"],
  ["lib/reviews/data.ts", "adminReviewList"],
  ["lib/admin/support-data.ts", "getFaqList"],
  ["lib/admin/support-data.ts", "getInquiryList"],
  ["lib/admin/support-data.ts", "getFaqDetail"],
  ["lib/admin/support-data.ts", "getInquiryDetail"],
  ["lib/stores/data.ts", "storeAdminList"],
  ["lib/stores/data.ts", "storeAdminDetail"],
  ["lib/products/data.ts", "adminProductList"],
  ["lib/products/data.ts", "adminProductDetail"],
  ["lib/notices/data.ts", "noticeList"],
  ["lib/notices/data.ts", "noticeDetail"],
  ["lib/counselors/data.ts", "counselorAdminList"],
  ["lib/counselors/data.ts", "counselorAdminDetail"],
  ["lib/counselors/data.ts", "adminStores"],
  ["lib/counselor-products/data.ts", "counselorProductAdminList"],
  ["lib/counselor-products/data.ts", "counselorProductAdminContext"],
  ["lib/classes/data.ts", "adminClassList"],
  ["lib/classes/data.ts", "adminClassDetail"],
  ["lib/contents/data.ts", "adminContentList"],
  ["lib/contents/data.ts", "adminContent"],
];

test("관리자 화면은 조회 함수보다 먼저 권한을 확인한다", () => {
  for (const [file, name, callees] of pageGates)
    assertGuarded(file, name, callees);
  for (const [file, name, callees] of componentGates)
    assertGuarded(file, name, callees);
  for (const [file, name] of dataFns) {
    const body = functionBody(read(file), name);
    const guard = body.search(/requireAdmin\s*\(/);
    const query = body.search(
      /\.from\s*\(|createClient\s*\(|createAdminClient\s*\(|\bfetch\s*\(|findAuthUser\s*\(|queryReviewPage\s*\(|readAuthUser\s*\(/,
    );
    assert.ok(guard >= 0, `${file} ${name}`);
    if (query >= 0) assert.ok(guard < query, `${file} ${name} queries first`);
    assert.equal(body.includes('"use cache"'), false, file);
    assert.equal(body.includes("'use cache'"), false, file);
  }
});

test("관리자 껍질은 권한 확인을 기다리지 않고 메뉴는 껍질만 미리 받는다", () => {
  const layout = read("app/admin/(panel)/layout.tsx");
  assert.match(layout, /export default function PanelLayout/);
  assert.match(
    layout,
    /<main className="p-4 @3xl\/app:p-6 desk:p-0!">\{children\}<\/main>/,
  );
  const account = layout.slice(layout.indexOf("async function AdminAccount"));
  assert.equal(account.includes("children"), false);
  assert.equal(layout.includes("export const instant"), false);
  assert.match(layout, /<Suspense fallback=\{<AdminMenuFallback \/>\}>/);
  assert.match(layout, /<AdminMenuTabs \/>/);
  const shell = layout.slice(0, layout.indexOf("async function AdminAccount"));
  assert.equal(shell.includes("admin.email"), false);
  assert.match(account, /admin\.email/);
  const menu = read("components/admin/menu-tabs.tsx");
  assert.match(menu, /router\.prefetch\(href\)/);
  assert.equal(menu.includes("prefetch={true}"), false);
  assert.equal(menu.includes('prefetch="true"'), false);
  const instant = walk(join(root, "app", "admin")).filter((file) =>
    readFileSync(file, "utf8").replace(/\r\n/g, "\n").includes("export const instant"),
  );
  assert.deepEqual(instant, []);
  const login = read("app/admin/login/page.tsx");
  assert.match(login, /await navigation\(\)/);
  assert.match(login, /getAdmin\(\)/);
  assert.equal(login.includes("getOrderList"), false);
});

function loadDenied(file) {
  const hits = [];
  const compiled = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  const require = (name) => {
    if (name === "server-only") return {};
    if (name === "react") return { cache: (fn) => fn };
    if (name === "./auth" || name.endsWith("/auth")) {
      return {
        requireAdmin: async () => null,
        getAdmin: async () => null,
      };
    }
    if (name.includes("supabase")) {
      return {
        async createClient() {
          hits.push("createClient");
          throw new Error("db");
        },
        createPublicClient() {
          hits.push("public");
          throw new Error("db");
        },
        createAdminClient() {
          hits.push("admin");
          throw new Error("db");
        },
      };
    }
    return new Proxy(function unused() {}, {
      get() {
        return () => {
          hits.push(name);
          throw new Error(name);
        };
      },
    });
  };
  new Function("require", "exports", "module", compiled)(require, exports, {
    exports,
  });
  return { exports, hits };
}

const probes = [
  ["lib/admin/dashboard.ts", "getDashboard", []],
  ["lib/admin/orders.ts", "getOrderList", [{}]],
  ["lib/admin/orders.ts", "getOrderDetail", ["not-an-id"]],
  ["lib/admin/reservations.ts", "getReservationList", [{}]],
  ["lib/admin/reservations.ts", "getReservationDetail", ["not-an-id"]],
  ["lib/lectures/admin-read.ts", "readLectureStorageForAdmin", []],
  ["lib/lectures/admin-read.ts", "readLectureDetailForAdmin", ["not-an-id"]],
  ["lib/lectures/admin.ts", "listLecturesForAdmin", []],
  ["lib/lectures/admin.ts", "lookupMember", ["person@example.invalid"]],
  ["lib/lectures/admin.ts", "listTeachers", []],
  ["lib/reviews/data.ts", "adminReviewList", [1, ""]],
  ["lib/admin/support-data.ts", "getFaqList", [{}]],
  ["lib/admin/support-data.ts", "getInquiryList", [{}]],
  ["lib/admin/support-data.ts", "getFaqDetail", ["not-an-id"]],
  ["lib/admin/support-data.ts", "getInquiryDetail", ["not-an-id"]],
  ["lib/stores/data.ts", "storeAdminList", [1, ""]],
  ["lib/stores/data.ts", "storeAdminDetail", ["not-an-id"]],
  ["lib/products/data.ts", "adminProductList", [1, ""]],
  ["lib/products/data.ts", "adminProductDetail", ["not-an-id"]],
  ["lib/notices/data.ts", "noticeList", [1, "", true]],
  ["lib/notices/data.ts", "noticeDetail", ["not-an-id", true]],
  ["lib/counselors/data.ts", "counselorAdminList", [1, ""]],
  ["lib/counselors/data.ts", "counselorAdminDetail", ["not-an-id"]],
  ["lib/counselors/data.ts", "adminStores", []],
  [
    "lib/counselor-products/data.ts",
    "counselorProductAdminList",
    ["not-an-id", 1, ""],
  ],
  [
    "lib/counselor-products/data.ts",
    "counselorProductAdminContext",
    ["not-an-id", null],
  ],
  ["lib/classes/data.ts", "adminClassList", [1, ""]],
  ["lib/classes/data.ts", "adminClassDetail", ["not-an-id"]],
  ["lib/contents/data.ts", "adminContentList", [1, ""]],
  ["lib/contents/data.ts", "adminContent", ["not-an-id"]],
];

test("권한 없는 요청은 관리자 조회 함수가 데이터베이스를 부르지 않는다", async () => {
  const original = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    throw new Error("fetch");
  };
  try {
    for (const [file, name, args] of probes) {
      const { exports, hits } = loadDenied(file);
      const result = await exports[name](...args);
      assert.deepEqual(hits, [], `${file} ${name}`);
      assert.equal(Array.isArray(result) ? result.length : 0, 0, name);
      if (result && typeof result === "object" && "data" in result) {
        assert.fail(`${name} returned rows`);
      }
    }
    assert.deepEqual(fetched, []);
  } finally {
    globalThis.fetch = original;
  }
});

test("같은 요청의 관리자 확인은 프로필을 한 번만 읽는다", async () => {
  let profiles = 0;
  const compiled = ts.transpileModule(read("lib/admin/auth.ts"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", "module", compiled)(
    (name) => {
      if (name === "server-only") return {};
      if (name === "react") {
        return {
          cache(fn) {
            let slot;
            let ready = false;
            return (...args) => {
              if (!ready) {
                slot = fn(...args);
                ready = true;
              }
              return slot;
            };
          },
        };
      }
      if (name === "next/headers") {
        return { headers: async () => ({ get: () => "/admin" }) };
      }
      if (name === "next/navigation") return { redirect() {} };
      if (name === "@/lib/supabase/server") {
        return {
          createClient: async () => ({
            auth: {
              getClaims: async () => ({
                data: {
                  claims: {
                    sub: "11111111-1111-4111-8111-111111111111",
                    email: "admin@example.invalid",
                  },
                },
                error: null,
              }),
            },
            from(table) {
              assert.equal(table, "profiles");
              profiles += 1;
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { role: "admin" },
                      error: null,
                    }),
                  }),
                }),
              };
            },
          }),
        };
      }
      if (name === "./rules") return { getAdminNext: () => "/admin" };
      throw new Error(name);
    },
    exports,
    { exports },
  );
  const first = await exports.getAdmin();
  const second = await exports.requireAdmin();
  assert.equal(first.email, "admin@example.invalid");
  assert.equal(second.email, "admin@example.invalid");
  assert.equal(profiles, 1);
});
