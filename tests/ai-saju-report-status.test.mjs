import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

const text = load("components/ai-saju/report/report-status-text.ts");
const view = read("components/ai-saju/report/report-status.tsx");
const page = read("app/(site)/ai-saju/report/[orderId]/page.tsx");
const siteConfig = read("lib/site-config.ts");

test("상태와 지난 시간으로 준비 중·지연·실패를 가른다", () => {
  assert.equal(text.reportStatusPhase("generating", 0), "preparing");
  assert.equal(text.reportStatusPhase("generating", 179_999), "preparing");
  assert.equal(text.reportStatusPhase("failed", 0), "failed");
  assert.equal(text.reportStatusPhase("failed", 180_000), "failed");
  assert.equal(text.reportStatusPhase("generating", 180_000), "delayed");
  assert.equal(text.reportStatusPhase("none", 180_000), "preparing");
});

test("확인 간격과 지연 한계는 상수다", () => {
  assert.equal(text.REPORT_STATUS_POLL_MS, 5_000);
  assert.equal(text.REPORT_STATUS_DELAY_MS, 180_000);
  assert.match(view, /REPORT_STATUS_POLL_MS/);
  assert.match(view, /REPORT_STATUS_DELAY_MS/);
  assert.equal(view.includes("setInterval"), true);
  assert.equal(view.includes("setTimeout"), true);
});

test("만들기가 시작되지 않았을 때 다시 만들기는 한 번만 잠근다", () => {
  const lock = { current: false };
  assert.equal(text.claimReportRetry(lock), true);
  assert.equal(text.claimReportRetry(lock), false);
  assert.equal(lock.current, true);
  assert.match(view, /claimReportRetry\(retryClaimed\)/);
  assert.match(view, /retryFlight\.current/);
  assert.equal(view.includes("retryClaimed.current = false"), false);
  assert.equal(view.split("retrySajuReport(").length, 2);
  assert.match(view, /result\.refunded/);
  assert.match(view, /router\.refresh\(\)/);
});

test("화면을 떠나면 타이머를 정리한다", () => {
  assert.match(view, /clearInterval/);
  assert.match(view, /clearTimeout/);
  assert.match(
    view,
    /return \(\) => \{[\s\S]*clearInterval\(intervalId\);[\s\S]*clearTimeout\(timeoutId\);/,
  );
});

test("환불 문의 번호는 대표번호이고 전화 링크다", () => {
  assert.match(siteConfig, /phone: "0507-1498-0232"/);
  assert.equal(text.refundInquiryTel("0507-1498-0232"), "tel:050714980232");
  assert.equal(
    text.refundInquiryLabel("0507-1498-0232"),
    "환불 문의 0507-1498-0232",
  );
  assert.match(view, /from "@\/lib\/site-config"/);
  assert.match(view, /refundInquiryTel\(siteConfig\.phone\)/);
  assert.match(view, /refundInquiryLabel\(siteConfig\.phone\)/);
  assert.equal(view.includes("0507-1498-0232"), false);
  assert.equal(view.includes("localStorage"), false);
  assert.equal(view.includes("sessionStorage"), false);
  assert.equal(view.includes("document.cookie"), false);
});

test("상태 화면 문구와 결과지 페이지 연결", () => {
  assert.equal(
    text.reportStatusCopy.preparing.title.replaceAll("\n", " "),
    "결과지를 만들고 있어요",
  );
  assert.equal(
    text.reportStatusCopy.preparing.body.replaceAll("\n", " "),
    "이 화면을 닫아도 내 정보에서 확인할 수 있어요.",
  );
  assert.equal(
    text.reportStatusCopy.delayed.title.replaceAll("\n", " "),
    "결과지가 조금 늦어지고 있어요",
  );
  assert.equal(
    text.reportStatusCopy.delayed.body,
    "결제가 완료됐어요. 다시 결제할 필요 없이 결과지 상태를 확인해 주세요.",
  );
  assert.equal(text.reportStatusCheckLabel, "결과지 상태 확인");
  assert.equal(
    text.reportStatusCopy.failed.title.replaceAll("\n", " "),
    "결과지를 만들지 못했어요",
  );
  assert.equal(
    text.reportStatusCopy.failed.body,
    "결제는 그대로 남아 있어요. 다시 만들거나 환불을 문의할 수 있어요.",
  );
  assert.equal(
    text.reportStatusCopy.failed.hint,
    "문의할 때 주문번호를 알려 주시면 빨리 확인할 수 있어요.",
  );
  assert.equal(text.reportStatusRetryLabel, "다시 만들기 · 추가 결제 없음");
  assert.equal(text.reportStatusPaymentNote, "테스트 결제 · 실제 청구 없음");
  assert.equal(
    text.reportPaymentNote("kcp_test"),
    text.reportStatusPaymentNote,
  );
  for (const method of ["kcp_live", "portone_test", "portone_live"]) {
    assert.equal(text.reportPaymentNote(method), "결제 완료");
    assert.doesNotMatch(text.reportStatusBody("delayed", method), /테스트/);
  }
  assert.equal(text.reportPaymentNote("bank_transfer"), "입금 확인 완료");
  assert.equal(
    text.reportStatusBody("delayed", "portone_test"),
    text.reportStatusCopy.delayed.body,
  );
  assert.match(text.reportStatusBody("delayed", "bank_transfer"), /입금 확인/);
  assert.match(text.reportStatusBody("failed", "bank_transfer"), /입금 확인/);
  assert.equal(
    text.reportStatusOrderLine("A-20261231-0001"),
    "주문번호 A-20261231-0001",
  );
  assert.equal(text.reportStatusLaterLabel, "나중에 내 정보에서 보기");
  assert.equal(text.reportStatusLaterHref, "/ai-saju/me");
  assert.equal(text.reportStatusStillMaking, "아직 만들고 있어요.");
  assert.equal(
    existsSync(
      new URL("components/ai-saju/report/report-status-placeholder.tsx", root),
    ),
    false,
  );
  assert.match(
    page,
    /import \{ ReportStatus \} from "@\/components\/ai-saju\/report\/report-status"/,
  );
  assert.equal(page.includes("ReportStatusPlaceholder"), false);
  assert.match(page, /orderNo=\{view\.orderNo\}/);
  assert.match(page, /paymentMethod=\{view\.paymentMethod\}/);
  assert.match(page, /reportProductLabel\(/);
  assert.match(view, /export function ReportStatusView\(/);
  assert.match(view, /export function ReportStatus\(/);
});
