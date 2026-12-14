import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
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

const gayeonId = "25d711a6-c911-463a-ae71-fb9e389fd471";
const unconfirmedId = "00000000-0000-4000-8000-000000000000";

function phoneModule() {
  const config = load("../lib/site-config.ts");
  const rules = load("../lib/counselors/rules.ts");
  const phones = load("../lib/counselors/direct-phone.ts", {
    "@/lib/site-config": config,
    "@/lib/counselors/rules": rules,
  });
  return { config, phones };
}

test("가연 승인 번호만 직통으로 열고 대표번호와 구분한다", () => {
  const { config, phones } = phoneModule();
  const gayeon = phones.counselorDirectPhone(gayeonId);
  const copy = phones.counselorDirectCallCopy("가연", gayeon);
  assert.equal(gayeon.status, "approved");
  assert.equal(gayeon.phone, "010-2285-5475");
  assert.equal(gayeon.telHref, "tel:01022855475");
  assert.equal(copy.title, "가연 선생님에게 전화하기");
  assert.equal(copy.guidance, "가연에게 연결되는 번호입니다.");
  assert.equal(copy.phone, "010-2285-5475");
  assert.equal(copy.telHref, "tel:01022855475");
  assert.equal(
    copy.telHref.includes(config.siteConfig.phone.replace(/\D/g, "")),
    false,
  );

  const unconfirmed = phones.counselorDirectPhone(unconfirmedId);
  const missing = phones.counselorDirectCallCopy("청남", unconfirmed);
  assert.equal(unconfirmed.status, "unconfirmed");
  assert.equal(unconfirmed.phone, undefined);
  assert.equal(unconfirmed.telHref, undefined);
  assert.equal(missing.phone, null);
  assert.equal(missing.telHref, null);
  assert.match(missing.guidance, /대표 문의/);
  assert.equal(missing.guidance.includes("010"), false);
  assert.equal(missing.guidance.includes("0507"), false);
  assert.equal(
    phones.counselorDirectPhone("not-a-counselor").status,
    "unconfirmed",
  );
  assert.equal(
    phones.directPhoneFromApproved(config.siteConfig.phone).status,
    "unconfirmed",
  );
  assert.equal(
    phones.directPhoneFromApproved("050714980232").status,
    "unconfirmed",
  );
  assert.equal(
    phones.directPhoneFromApproved("010-0000-0000").status,
    "unconfirmed",
  );
  assert.equal(phones.directPhoneFromApproved("12345").status, "unconfirmed");
  assert.equal(phones.directPhoneFromApproved(undefined).status, "unconfirmed");
});

test("문쌤과 신광 승인 번호를 직통으로 연다", () => {
  const { phones } = phoneModule();
  const moon = phones.counselorDirectPhone(
    "75f08ddd-e1dc-4c6b-a162-81b8c6774557",
  );
  const singwang = phones.counselorDirectPhone(
    "e3a86418-a1eb-4e17-a0ec-8624e8770916",
  );
  assert.equal(moon.status, "approved");
  assert.equal(moon.phone, "010-5520-3969");
  assert.equal(moon.telHref, "tel:01055203969");
  assert.equal(singwang.status, "approved");
  assert.equal(singwang.phone, "010-9667-7689");
  assert.equal(singwang.telHref, "tel:01096677689");
});

test("상담사 상세 전화하기는 승인 번호만 쓰고 예약과 대표번호는 유지한다", () => {
  const page = read("app/(site)/consult/[id]/page.tsx");
  const call = read("components/counselor/direct-call.tsx");
  const menu = read("components/counselor/counselor-menu.tsx");
  const bottom = read("components/bottom-tabs.tsx");
  const phones = read("lib/counselors/direct-phone.ts");
  assert.match(page, /CounselorDirectCall/);
  assert.match(page, /counselorId=\{counselor\.id\}/);
  assert.match(page, /name=\{counselor\.name\}/);
  assert.match(
    page,
    /예약한 시간에 선생님이 쪽집게천사 매장 전화로 먼저 연락드려요\. 개인\n\s*번호는 쓰지 않아요\./,
  );
  assert.equal(page.includes("010-2285-5475"), false);
  assert.equal(page.includes("tel:"), false);
  assert.match(call, /전화하기/);
  assert.match(call, /copy\.guidance/);
  assert.equal(call.includes("siteConfig"), false);
  assert.equal(call.includes("010-2285-5475"), false);
  assert.equal(call.includes("0507-1498-0232"), false);
  assert.match(call, /href=\{copy\.telHref\}/);
  assert.match(call, /data-counselor-call-link/);
  assert.match(call, /pc:hidden/);
  assert.match(call, /hidden text-label text-muted pc:block/);
  assert.match(call, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.match(call, /data-counselor-call="unconfirmed"/);
  assert.match(call, /data-counselor-call="approved"/);
  assert.match(menu, /전화상담 예약하기/);
  assert.equal(menu.includes("010-2285-5475"), false);
  assert.equal(menu.includes("counselorDirectPhone"), false);
  assert.match(bottom, /title="쪽집게천사에 전화하기"/);
  assert.match(bottom, /href=\{representativeCallHref\}/);
  assert.match(
    bottom,
    /const representativeCallHref = `tel:\$\{siteConfig\.phone\.replace\(\/\\D\/g, ""\)\}`;/,
  );
  assert.equal(bottom.includes("010-2285-5475"), false);
  assert.match(phones, /25d711a6-c911-463a-ae71-fb9e389fd471/);
  assert.match(phones, /010-2285-5475/);
  assert.equal(phones.includes("0507-1498-0232"), false);
});
