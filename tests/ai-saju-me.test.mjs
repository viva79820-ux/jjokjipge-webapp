import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

function load(file) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(() => {
    throw new Error("unexpected import");
  }, exports);
  return exports;
}

const text = load("components/ai-saju/me/me-text.ts");
const form = read("components/ai-saju/me/lookup-form.tsx");
const list = read("components/ai-saju/me/order-list.tsx");
const page = read("app/(site)/ai-saju/me/page.tsx");
const rules = read("lib/ai-saju/order-rules.ts");
const meFiles = readdirSync(new URL("components/ai-saju/me", root)).map(
  (name) => read(`components/ai-saju/me/${name}`),
);

const readyUntil = "2027-12-31T14:59:59.000Z";
const now = Date.parse("2026-12-03T00:00:00.000Z");
const orderId = "11111111-1111-4111-8111-111111111111";

test("조회 폼 이름은 name과 phone뿐이고 parseLookupForm과 같다", () => {
  const names = [...form.matchAll(/\bname="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(names, ["name", "phone"]);
  const parsed = rules.slice(rules.indexOf("export function parseLookupForm"));
  assert.match(parsed, /raw\.name/);
  assert.match(parsed, /raw\.phone/);
  assert.equal(parsed.includes("raw.email"), false);
  assert.equal(form.includes("localStorage"), false);
});

test("상태별 문구와 버튼 글자를 고른다", () => {
  assert.equal(
    text.orderStatusLine({ reportStatus: "ready", expiresAt: readyUntil }, now),
    "2027년 12월 31일까지 볼 수 있어요",
  );
  assert.equal(
    text.orderStatusLine({ reportStatus: "none", expiresAt: readyUntil }, now),
    "만드는 중이에요",
  );
  assert.equal(
    text.orderStatusLine(
      { reportStatus: "generating", expiresAt: readyUntil },
      now,
    ),
    "만드는 중이에요",
  );
  assert.equal(
    text.orderStatusLine(
      { reportStatus: "failed", expiresAt: readyUntil },
      now,
    ),
    "만들지 못했어요",
  );
  assert.equal(text.orderActionLabel("ready"), "결과지 열기");
  assert.equal(text.orderActionLabel("none"), "만드는 중 · 상태 확인");
  assert.equal(text.orderActionLabel("generating"), "만드는 중 · 상태 확인");
  assert.equal(text.orderActionLabel("failed"), "상태 확인");
  assert.equal(text.orderActionVariant("ready"), "primary");
  assert.equal(text.orderActionVariant("failed"), "secondary");
});

test("결제·만료 날짜는 서울 기준이고 기간이 지나면 안내한다", () => {
  assert.equal(text.formatPaidDate("2026-12-30T15:00:00.000Z"), "2026.12.31");
  assert.equal(
    text.formatExpiresDate("2026-12-30T15:00:00.000Z"),
    "2026년 12월 31일",
  );
  assert.equal(text.formatPaidDate("2026-12-31T15:30:00.000Z"), "2027.01.01");
  assert.equal(
    text.formatExpiresDate("2026-12-31T15:30:00.000Z"),
    "2027년 1월 1일",
  );
  assert.equal(text.paidLine("2026-12-30T15:00:00.000Z"), "· 결제 2026.12.31");
  const expiredAt = "2026-12-01T00:00:00.000Z";
  assert.equal(text.isOrderExpired(expiredAt, Date.parse(expiredAt)), true);
  assert.equal(
    text.isOrderExpired(expiredAt, Date.parse(expiredAt) - 1),
    false,
  );
  for (const status of ["ready", "none", "generating", "failed"]) {
    assert.equal(
      text.orderStatusLine({ reportStatus: status, expiresAt: expiredAt }, now),
      "다시 보기 기간이 끝났어요",
    );
  }
});

test("비회원의 포트원 단건만 바로 열고 무통장 주문은 목록에 남긴다", () => {
  const paid = {
    id: orderId,
    paymentMethod: "portone_test",
    paymentStatus: "paid",
    expiresAt: readyUntil,
  };
  const bank = { ...paid, paymentMethod: "bank_transfer" };
  assert.equal(text.automaticReportPath([paid], now), text.reportPath(orderId));
  assert.equal(text.automaticReportPath([paid, bank], now), null);
  assert.equal(text.automaticReportPath([bank], now), null);
  assert.equal(text.orderReportPath(bank, now), text.reportPath(orderId));
  assert.equal(text.orderReportPath(bank, Date.parse(readyUntil)), null);
  assert.equal(
    text.orderReportPath({ ...bank, paymentStatus: "pending" }, now),
    null,
  );
  assert.equal(
    text.orderReportPath({ ...bank, paymentStatus: "cancelled" }, now),
    null,
  );
  assert.match(form, /result && !member/);
  assert.match(form, /router\.push\(path\)/);
  assert.match(form, /<OrderList/);
  assert.equal(text.listHeading(2), "내 결과지 2건");
  assert.equal(text.reportPath(orderId), `/ai-saju/report/${orderId}`);
  assert.equal(text.reportPath("not-an-id"), null);
  assert.match(list, /orderReportPath\(order, now\)/);
  const pushes = [...form.matchAll(/router\.push\(([^)]*)\)/g)].map(
    (match) => match[1],
  );
  assert.equal(pushes.length, 1);
  for (const push of pushes) {
    assert.equal(push.includes("name"), false);
    assert.equal(push.includes("phone"), false);
    assert.equal(push.includes("?"), false);
    assert.equal(push.includes("#"), false);
  }
});

test("잠금 문구를 가려 내고 대표번호 안내를 붙인다", () => {
  const locked =
    "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요. 잠시 뒤 다시 시도해 주세요.";
  const mismatch =
    "결제할 때 입력한 이름과 번호를 확인해 주세요. (남은 시도 2번)";
  assert.equal(text.isLookupLockedMessage(locked), true);
  assert.equal(text.isLookupLockedMessage(mismatch), false);
  assert.equal(
    text.lookupLockMessage(locked, "0507-1498-0232"),
    `${locked} 급하면 0507-1498-0232로 문의해 주세요.`,
  );
  assert.match(form, /isLookupLockedMessage\(failure\)/);
  assert.match(form, /lookupLockMessage\(failure, phone\)/);
  assert.match(page, /phone=\{siteConfig\.phone\}/);
  assert.equal(form.includes("9분 40초"), false);
});

test("이름과 번호를 저장소나 주소에 남기지 않는다", () => {
  const bundled = [page, ...meFiles].join("\n");
  assert.equal(bundled.includes("localStorage"), false);
  assert.equal(bundled.includes("sessionStorage"), false);
  assert.equal(bundled.includes("document.cookie"), false);
  assert.equal(bundled.includes("location.hash"), false);
  assert.equal(bundled.includes("location.search"), false);
  assert.equal(form.includes("마고할머니"), false);
  assert.equal(form.includes("내 사주 한눈에"), false);
  assert.match(form, /aria-label="내 사주 정보"/);
  assert.match(form, /다른 정보로 새 상담/);
  assert.match(form, /href="\/ai-saju\/chat"/);
  assert.match(
    form,
    /상담사를 고른 뒤 새 정보를 입력하면 다음부터 그 정보로 채워져요/,
  );
  assert.match(form, /기존 대화방은 그대로예요/);
  assert.equal(form.includes("바꾸기"), false);
  assert.match(form, /passLabel/);
  assert.match(form, /준비 중/);
  assert.match(form, /로그인하면 상담권으로 이어서 물어볼 수 있어요/);
  assert.match(form, /href="\/login\?next=\/ai-saju\/me"/);
  assert.match(form, /!member && chatEnabled/);
  assert.match(page, /chatEnabled=\{chatEnabled\}/);
  assert.equal(list.includes("내 사주"), false);
  assert.match(page, /title: `AI 사주 내 정보 \| \$\{siteConfig\.name\}`/);
});

test("스위치가 꺼지면 풀이 탭으로 보낸다", () => {
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
});

function effectBodies(source) {
  const bodies = [];
  const pattern = /useEffect\(\s*\(\)\s*=>\s*\{/g;
  let match = pattern.exec(source);
  while (match) {
    let depth = 1;
    let index = match.index + match[0].length;
    const start = index;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      index += 1;
    }
    bodies.push(source.slice(start, index - 1));
    match = pattern.exec(source);
  }
  return bodies;
}

test("상태와 기한은 서버의 조회 시각을 기준으로 표시한다", () => {
  const bodies = effectBodies(form);
  assert.equal(bodies.length, 1);
  assert.match(bodies[0], /router\.push\(path\)/);
  assert.match(form, /now=\{listing\.checkedAt\}/);
  assert.match(form, /action=\{formAction\}/);
  assert.equal(form.includes("eslint-disable"), false);
});

test("무통장 상태 네 가지와 한국 시간으로 입금 기한을 표시한다", () => {
  const dueAt = "2026-12-31T15:30:00.000Z";
  const bank = { paymentMethod: "bank_transfer" };
  const pending = { ...bank, paymentStatus: "pending", deposit: { dueAt } };
  assert.equal(text.bankPaymentLabel(pending), "입금 대기");
  assert.equal(
    text.bankPaymentLabel({ ...pending, deposit: null }),
    "입금 기한이 지났어요. 이미 입금하셨다면 확인 후 결과지를 만들어 드려요",
  );
  assert.equal(
    text.bankPaymentLabel({ ...bank, paymentStatus: "paid" }),
    "입금 확인 완료",
  );
  assert.equal(
    text.bankPaymentLabel({ ...bank, paymentStatus: "cancelled" }),
    "취소된 주문이에요",
  );
  assert.equal(text.formatDepositDue(dueAt), "2027년 1월 1일 00:30");
});
