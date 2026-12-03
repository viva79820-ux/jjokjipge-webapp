/**
 * 결과지 열람 쿠키를 서명하는 키는 SAJU_ACCESS_SECRET이다.
 * 만드는 법: 32자 이상 임의 문자열.
 * 넣을 곳: .env.local, Vercel Production·Preview.
 * 서버에서만 읽는다. 값이 없거나 32자보다 짧으면 쿠키를 주지 않고 열람을 거절한다.
 */
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SAJU_ACCESS_COOKIE = "saju_access";
export const SAJU_ACCESS_HOURS = 24;

const ACCESS_LIMIT = 20;
const hourMs = 60 * 60 * 1000;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type AccessPayload = {
  ids: string[];
  exp: number;
};

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function uniqueIds(values: readonly unknown[]) {
  const ids: string[] = [];
  for (const value of values) {
    const id = readUuid(value);
    if (!id || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length === ACCESS_LIMIT) break;
  }
  return ids;
}

function encode(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function signaturesMatch(actual: string, expected: string) {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function accessSecret() {
  const value = process.env.SAJU_ACCESS_SECRET;
  if (typeof value === "string" && value.length >= 32) return value;
  console.error("saju-access", "missing_secret");
  return null;
}

export function signAccess(payload: AccessPayload, secret: string) {
  const body = encode(
    JSON.stringify({
      ids: uniqueIds(payload.ids),
      exp: payload.exp,
    }),
  );
  const signature = createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

export function verifyAccess(
  value: string,
  secret: string,
  now = Date.now(),
): { ids: string[] } | null {
  if (typeof value !== "string" || typeof secret !== "string") return null;
  if (value.length < 1 || value.length > 4000 || secret.length < 1) return null;
  const dot = value.indexOf(".");
  if (dot <= 0 || dot !== value.lastIndexOf(".")) return null;
  const body = value.slice(0, dot);
  const actual = value.slice(dot + 1);
  const expected = createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  if (!signaturesMatch(actual, expected)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const payload = parsed as Partial<AccessPayload>;
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return null;
  }
  if (payload.exp <= now) return null;
  if (!Array.isArray(payload.ids)) return null;
  const ids = uniqueIds(payload.ids);
  if (ids.length < 1) return null;
  return { ids };
}

/**
 * 이 브라우저가 볼 수 있는 주문 아이디를 24시간 쿠키로 남긴다.
 * 이미 있는 유효한 아이디와 합치고, 최근 20개만 유지한다.
 */
export async function grantSajuAccess(orderIds: string[]): Promise<void> {
  const secret = accessSecret();
  if (!secret) return;
  try {
    const cookieStore = await cookies();
    const current = cookieStore.get(SAJU_ACCESS_COOKIE)?.value;
    const previous =
      typeof current === "string"
        ? (verifyAccess(current, secret)?.ids ?? [])
        : [];
    const ids = uniqueIds([...orderIds, ...previous]);
    if (ids.length < 1) return;
    const exp = Date.now() + SAJU_ACCESS_HOURS * hourMs;
    cookieStore.set(SAJU_ACCESS_COOKIE, signAccess({ ids, exp }, secret), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SAJU_ACCESS_HOURS * 60 * 60,
    });
  } catch {
    console.error("saju-access", "cookie");
  }
}

/**
 * 서명된 쿠키에 이 주문이 있고 만료 전이면 true다.
 */
export async function hasSajuAccess(orderId: string): Promise<boolean> {
  const id = readUuid(orderId);
  if (!id) return false;
  const secret = accessSecret();
  if (!secret) return false;
  try {
    const cookieStore = await cookies();
    const current = cookieStore.get(SAJU_ACCESS_COOKIE)?.value;
    if (typeof current !== "string") return false;
    const access = verifyAccess(current, secret);
    return access?.ids.includes(id) ?? false;
  } catch {
    console.error("saju-access", "cookie");
    return false;
  }
}
