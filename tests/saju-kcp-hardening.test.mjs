import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(file, dependencies, logs) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../lib/ai-saju/${file}`, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  );
  const exports = {};
  new Function("require", "exports", "process", "console", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
    exports,
    { env: { SAJU_ACCESS_SECRET: "fixture-lookup-key" } },
    { error: (...args) => logs.push(args) },
  );
  return exports;
}

for (const [label, read, loggedCode] of [
  ["저장소 오류", () => ({ error: { code: "42501" } }), "42501"],
  ["누락된 횟수", () => ({ error: null, count: null }), "unknown"],
  [
    "통신 오류",
    () => {
      throw new Error("내부 오류 원문");
    },
    "unknown",
  ],
]) {
  test(`비회원 조회: ${label}이면 주문을 읽거나 열람권을 발급하지 않는다`, async () => {
    const calls = [];
    const logs = [];
    const db = {
      createAdminClient: () => ({
        from(table) {
          calls.push(table);
          const query = { select: () => query, eq: () => query, gte: read };
          return query;
        },
      }),
    };
    const limit = load(
      "lookup-limit.ts",
      {
        "server-only": {},
        "node:crypto": crypto,
        "@/lib/supabase/admin": db,
      },
      logs,
    );
    const { lookupSajuOrders } = load(
      "lookup-actions.ts",
      {
        "server-only": {},
        "next/headers": { headers: async () => new Headers() },
        "@/lib/supabase/admin": db,
        "@/lib/payments/bank-account": {},
        "./access": { grantSajuAccess: () => calls.push("grant") },
        "./lookup-limit": limit,
        "./order-rules": {
          parseLookupForm: () => {
            calls.push("parse");
            return { ok: true, value: {} };
          },
        },
        "./report-view": { getSajuSessionUserId: async () => null },
      },
      logs,
    );

    assert.deepEqual(await lookupSajuOrders(null, new FormData()), {
      ok: false,
      message: "잠시 뒤 다시 시도해 주세요.",
    });
    assert.deepEqual(calls, ["saju_lookup_attempts"]);
    assert.deepEqual(logs, [["saju-lookup", loggedCode]]);
  });
}
