import "server-only";

import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { renderEmailLayout } from "@/lib/email/layout";
import { sendResendMail, type OutboundMail } from "@/lib/email/send-resend";
import { siteConfig } from "@/lib/site-config";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientKeyFromHeaders, hashClientKey } from "./lookup-limit";
import { previewFromFields, type SajuPreview } from "./preview-calculation";
import { getAiSajuProduct } from "./product-detail";
import { reportSummaryText } from "./report/prose";
import { getSajuReportView } from "./report-view";

const sendTable = "saju_email_sends";
const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
const clientLimit = 5;
const recipientLimit = 3;
const orderLimit = 3;
const siteOrigin = "https://angelsaju.com";
const reportSubject = "[쪽집게천사 운세통] 요청하신 결과지 안내";
const previewSubject = "[쪽집게천사 운세통] 요청하신 무료 풀이";
const guestNotice =
  "비회원은 다른 기기에서 열 때 주문할 때 입력한 이름과 휴대폰 번호로 한 번 조회해 주세요.";
const footerNote = "본인이 요청하지 않았다면 이 메일을 무시해 주세요.";

export const sajuEmailLimitMessage = "잠시 후 다시 시도해 주세요.";
export const sajuEmailSuccessMessage =
  "메일을 보냈어요. 안 보이면 스팸함도 확인해 주세요.";
export const sajuEmailFailureMessage =
  "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.";
const consentMessage = "이메일 이용에 동의해 주세요.";
const emailMessage = "올바른 이메일 주소를 입력해 주세요.";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const slugPattern = /^[a-z0-9-]{1,50}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type SajuEmailFormState = {
  ok: boolean;
  message: string;
};

type SendKind = "report" | "preview";

function logCode(code: string) {
  const safe = /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown";
  console.error("saju_email_send", safe);
}

function errorCode(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code)
  ) {
    return error.code;
  }
  return "unknown";
}

function fail(): SajuEmailFormState {
  return { ok: false, message: sajuEmailFailureMessage };
}

function oneField(form: FormData, key: string) {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") return "";
  return values[0];
}

function emailConsented(form: FormData) {
  const values = form.getAll("emailConsent");
  return values.length === 1 && (values[0] === "on" || values[0] === "true");
}

function plainLine(value: string, maximum: number) {
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (text === "" || Array.from(text).length > maximum) return null;
  return text;
}

function accessSecret() {
  const value = process.env.SAJU_ACCESS_SECRET;
  if (typeof value === "string" && value.trim() !== "") return value;
  return null;
}

/**
 * 앞뒤 공백을 지우고 소문자로 바꾼 주소. 254자 이하의 간단한 형식만 받는다.
 * 받은 원문은 돌려주지 않고, 호출하는 쪽도 저장하지 않는다.
 */
export function normalizeRecipientEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!emailPattern.test(email)) return null;
  return email;
}

/**
 * hashClientKey와 같은 HMAC이다. 구분 문자열만 email-recipient로 다르다.
 */
export function hashEmailRecipient(email: string) {
  const secret = accessSecret();
  if (!secret) return null;
  const key = createHmac("sha256", secret).update("email-recipient").digest();
  return createHmac("sha256", key).update(email).digest("hex");
}

function isoBefore(now: Date, milliseconds: number) {
  return new Date(now.getTime() - milliseconds).toISOString();
}

function readCount(count: number | null, error: { code?: string } | null) {
  if (error) {
    logCode(errorCode(error));
    return null;
  }
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    logCode("count");
    return null;
  }
  return count;
}

async function deleteExpired(now: Date) {
  const { error } = await createAdminClient()
    .from(sendTable)
    .delete()
    .lt("created_at", isoBefore(now, dayMs));
  if (error) logCode(errorCode(error));
}

async function countWhere(
  column: string,
  value: string,
  since: string,
  kind?: SendKind,
) {
  let query = createAdminClient()
    .from(sendTable)
    .select("id", { count: "exact", head: true })
    .eq(column, value)
    .gte("created_at", since);
  if (kind) query = query.eq("kind", kind);
  const { count, error } = await query;
  return readCount(count, error);
}

function reportEmail(input: {
  orderId: string;
  productName: string;
  summary: string;
}): Omit<OutboundMail, "to"> {
  const href = `${siteOrigin}/ai-saju/report/${input.orderId}`;
  const text = [
    input.productName,
    input.summary,
    "",
    href,
    guestNotice,
    footerNote,
    `대표번호: ${siteConfig.phone}`,
  ].join("\n");
  const html = renderEmailLayout({
    title: reportSubject,
    heading: "요청하신 결과지 안내",
    body: `${input.summary} ${guestNotice}`,
    details: [{ label: "상품", value: input.productName }],
    action: { label: "결과지 열기", href },
    phone: siteConfig.phone,
  });
  return { subject: reportSubject, html, text };
}

/**
 * 화면에 보이는 풀이 문장만 고른다. 생년월일·시각 줄은 넣지 않는다.
 */
export function previewReadingLines(preview: SajuPreview) {
  const { text } = preview;
  const lines: string[] = [];
  if (text.newYear) {
    const year = text.newYear;
    lines.push(year.headline, year.overview);
    for (const field of year.fields) {
      lines.push(`${field.label} ${field.text}`);
    }
    lines.push(`상반기(2~7월) ${year.firstHalf}`);
    lines.push(`하반기(8월~이듬해 1월) ${year.secondHalf}`);
    lines.push(year.reportTeaser);
  } else if (text.traditional) {
    const reading = text.traditional;
    lines.push(reading.headline);
    lines.push(`${reading.birthSeason} ${text.distribution}`);
    lines.push(...reading.strengths, ...reading.fatigue);
    for (const field of reading.fields) {
      lines.push(`${field.label} ${field.text}`);
    }
  } else {
    lines.push(text.dayMaster, text.distribution, text.example);
  }
  if (text.zeroExplanation) lines.push(text.zeroExplanation);
  lines.push(text.dailyAction);
  return lines.filter((line) => line.trim() !== "");
}

function previewEmail(input: {
  slug: string;
  productName: string;
  lines: string[];
}): Omit<OutboundMail, "to"> {
  const href = `${siteOrigin}/ai-saju/start/${input.slug}`;
  const text = [
    input.productName,
    ...input.lines,
    "",
    href,
    footerNote,
    `대표번호: ${siteConfig.phone}`,
  ].join("\n");
  const html = renderEmailLayout({
    title: previewSubject,
    heading: "요청하신 무료 풀이",
    body: input.lines.join(" "),
    details: [{ label: "상품", value: input.productName }],
    action: { label: "정식 결과지 안내", href },
    phone: siteConfig.phone,
  });
  return { subject: previewSubject, html, text };
}

async function reserveAndSend(input: {
  kind: SendKind;
  orderId: string | null;
  email: string;
  mail: Omit<OutboundMail, "to">;
}) {
  const now = new Date();
  let headerStore: Headers;
  try {
    headerStore = await headers();
  } catch {
    logCode("headers");
    return fail();
  }
  const clientHash = hashClientKey(clientKeyFromHeaders(headerStore));
  const recipientHash = hashEmailRecipient(input.email);
  if (!clientHash || !recipientHash) {
    logCode("secret");
    return fail();
  }

  try {
    await deleteExpired(now);
    const hourAgo = isoBefore(now, hourMs);
    const dayAgo = isoBefore(now, dayMs);
    const clientCount = await countWhere(
      "client_key_hash",
      clientHash,
      hourAgo,
    );
    const recipientCount = await countWhere(
      "recipient_hash",
      recipientHash,
      dayAgo,
    );
    const orderCount =
      input.kind === "report" && input.orderId
        ? await countWhere("order_id", input.orderId, dayAgo, "report")
        : 0;
    if (
      clientCount === null ||
      recipientCount === null ||
      orderCount === null
    ) {
      return fail();
    }
    if (
      clientCount >= clientLimit ||
      recipientCount >= recipientLimit ||
      orderCount >= orderLimit
    ) {
      return { ok: false, message: sajuEmailLimitMessage };
    }

    const inserted = await createAdminClient().from(sendTable).insert({
      kind: input.kind,
      order_id: input.orderId,
      client_key_hash: clientHash,
      recipient_hash: recipientHash,
      created_at: now.toISOString(),
    });
    if (inserted.error) {
      logCode(errorCode(inserted.error));
      return fail();
    }

    const sent = await sendResendMail({
      ...input.mail,
      to: input.email,
    });
    if (!sent.ok) {
      logCode(sent.reason);
      return fail();
    }
    return { ok: true, message: sajuEmailSuccessMessage };
  } catch {
    logCode("send");
    return fail();
  }
}

export async function deliverSajuReportEmail(
  form: FormData,
): Promise<SajuEmailFormState> {
  if (!(form instanceof FormData)) return fail();
  if (!emailConsented(form)) {
    return { ok: false, message: consentMessage };
  }
  const email = normalizeRecipientEmail(oneField(form, "email"));
  if (!email) return { ok: false, message: emailMessage };

  const orderId = oneField(form, "orderId").trim().toLowerCase();
  if (!uuidPattern.test(orderId)) return fail();
  let viewResult: Awaited<ReturnType<typeof getSajuReportView>>;
  try {
    viewResult = await getSajuReportView(orderId);
  } catch {
    logCode("report");
    return fail();
  }
  if (
    !viewResult.ok ||
    viewResult.view.reportStatus !== "ready" ||
    viewResult.view.report == null
  ) {
    return fail();
  }

  const productName = plainLine(viewResult.view.productName, 100);
  const summary = plainLine(
    reportSummaryText(viewResult.view.report.summary),
    600,
  );
  if (!productName || !summary || !uuidPattern.test(viewResult.view.orderId)) {
    return fail();
  }
  const mail = reportEmail({
    orderId: viewResult.view.orderId,
    productName,
    summary,
  });
  return reserveAndSend({
    kind: "report",
    orderId: viewResult.view.orderId,
    email,
    mail,
  });
}

export async function deliverSajuPreviewEmail(
  form: FormData,
): Promise<SajuEmailFormState> {
  if (!(form instanceof FormData)) return fail();
  if (!emailConsented(form)) {
    return { ok: false, message: consentMessage };
  }
  const email = normalizeRecipientEmail(oneField(form, "email"));
  if (!email) return { ok: false, message: emailMessage };

  const preview = previewFromFields(form);
  if (!preview.ok) return fail();
  const slug = preview.preview.productSlug;
  if (!slugPattern.test(slug)) return fail();
  const lines = previewReadingLines(preview.preview)
    .map((line) => plainLine(line, 2000))
    .filter((line): line is string => line !== null);
  if (lines.length < 1) return fail();

  let productName: string | null = null;
  try {
    const product = await getAiSajuProduct(slug);
    productName = product ? plainLine(product.displayName, 120) : null;
  } catch {
    logCode("product");
    return fail();
  }
  if (!productName) return fail();

  return reserveAndSend({
    kind: "preview",
    orderId: null,
    email,
    mail: previewEmail({ slug, productName, lines }),
  });
}
