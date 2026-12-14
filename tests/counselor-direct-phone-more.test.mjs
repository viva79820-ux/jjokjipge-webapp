import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");

function load(file, adapters = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    assert.ok(name in adapters, name);
    return adapters[name];
  }, exports);
  return exports;
}

function phoneModule() {
  const config = load("../lib/site-config.ts");
  const rules = load("../lib/counselors/rules.ts");
  return load("../lib/counselors/direct-phone.ts", {
    "@/lib/site-config": config,
    "@/lib/counselors/rules": rules,
  });
}

const approved = [
  ["db5580e4-cffb-4b0e-8bec-5d012c06f9f7", "010-5553-0120", "tel:01055530120"],
  ["339746a5-3059-41fa-ad3b-205fe08d858d", "010-2652-6751", "tel:01026526751"],
  ["844985b4-cae5-4f06-84b1-0cf200698ab4", "010-3370-3388", "tel:01033703388"],
  ["17ef0e63-60b6-4762-a48f-96e4c59a1643", "010-5918-6808", "tel:01059186808"],
  ["0e05a4a0-1743-4c32-8965-d44a265ef2a8", "010-2834-4984", "tel:01028344984"],
];

test("청남 소천 세은 신우 서현 승인 번호를 직통으로 연다", () => {
  const phones = phoneModule();
  for (const [id, phone, telHref] of approved) {
    const call = phones.counselorDirectPhone(id);
    assert.equal(call.status, "approved");
    assert.equal(call.phone, phone);
    assert.equal(call.telHref, telHref);
  }
});
