"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Lock } from "lucide-react";
import {
  formatMobileInput,
  nextMobileDigits,
} from "@/components/ai-saju/phone-input";
import { lookupSajuOrders } from "@/lib/ai-saju/lookup-actions";
import type { SajuLookupState } from "@/lib/ai-saju/lookup-actions";
import {
  savedBirthLabel,
  type SavedBirth,
} from "@/components/ai-saju/birth-date-fields";
import { ChatPassPurchaseEntry } from "@/components/ai-saju/chat/chat-pass-purchase-entry";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import { MemberSajuProfilePanel } from "./member-saju-profile-panel";
import { OrderList } from "./order-list";
import {
  automaticReportPath,
  isLookupLockedMessage,
  listHeading,
  lookupLockMessage,
  showsMemberChatPassPurchase,
} from "./me-text";

type ChatPassPurchase = {
  isMember: boolean;
  paymentMethod: string;
  chatEnabled: boolean;
  characterKey: SajuChatCharacterKey;
  characterOptions: { key: SajuChatCharacterKey; name: string }[];
};

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const fieldClass = `h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:bg-background ${focus}`;

function ChatTicket({
  passLabel,
  purchase,
  chatEnabled,
  member,
}: {
  passLabel: { headline: string; hint: string } | null;
  purchase: ChatPassPurchase | null;
  chatEnabled: boolean;
  member: boolean;
}) {
  const canBuy = purchase ? showsMemberChatPassPurchase(purchase) : false;
  const guestLogin = !member && chatEnabled;
  return (
    <section
      data-chat-pass-ticket=""
      className="flex flex-col gap-1 rounded-card border border-dashed border-border bg-surface px-4 py-3.5"
    >
      <p className="text-body font-bold text-muted">대화 상담권</p>
      {passLabel ? (
        <>
          <p className="text-caption font-bold text-brand-deep">
            {passLabel.headline}
          </p>
          <p className="text-caption text-muted">{passLabel.hint}</p>
        </>
      ) : guestLogin ? (
        <>
          <p className="text-label">
            로그인하면 상담권으로 이어서 물어볼 수 있어요
          </p>
          <Button href="/login?next=/ai-saju/me" className="mt-2 self-start">
            로그인
          </Button>
        </>
      ) : canBuy ? null : (
        <span>
          <Chip>준비 중</Chip>
        </span>
      )}
      {purchase ? (
        <ChatPassPurchaseEntry placement="button" {...purchase} />
      ) : null}
    </section>
  );
}

export function LookupForm({
  phone,
  initialState = null,
  savedBirth = null,
  savedProfile = null,
  profileEnabled = false,
  passLabel = null,
  chatEnabled = false,
  passPurchase = null,
}: {
  phone: string;
  initialState?: SajuLookupState | null;
  savedBirth?: SavedBirth | null;
  savedProfile?: SavedBirth | null;
  profileEnabled?: boolean;
  passLabel?: { headline: string; hint: string } | null;
  chatEnabled?: boolean;
  passPurchase?: ChatPassPurchase | null;
}) {
  const [state, formAction, pending] = useActionState(
    lookupSajuOrders,
    initialState,
  );
  const [phoneDigits, setPhoneDigits] = useState("");
  const router = useRouter();
  const member = initialState !== null;
  const result = state?.ok ? state : null;
  const path =
    result && !member
      ? automaticReportPath(result.orders, result.checkedAt)
      : null;

  useEffect(() => {
    if (!path) return;
    router.push(path);
  }, [path, router]);

  const moving = Boolean(path);
  const listing = moving ? null : result;
  const hasBankOrders =
    listing?.orders.some((order) => order.paymentMethod === "bank_transfer") ??
    false;
  const failure = state && !state.ok ? state.message : null;
  const locked = failure !== null && isLookupLockedMessage(failure);
  const showForm = !member && !moving && (!listing || hasBankOrders);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-caption font-extrabold text-brand">내 정보</p>
        <h1 className="text-display font-extrabold">
          {listing?.orders.length
            ? listHeading(listing.orders.length, hasBankOrders)
            : "결과지 다시 보기"}
        </h1>
        {showForm && !listing ? (
          <p className="text-label text-muted">
            주문할 때 입력한 이름과 휴대폰 번호로 찾아요.
          </p>
        ) : null}
      </div>
      {profileEnabled ? (
        <MemberSajuProfilePanel
          key={savedProfile ? savedBirthLabel(savedProfile) : "none"}
          initialProfile={savedProfile}
        />
      ) : savedBirth ? (
        <section
          aria-label="내 사주 정보"
          className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-subtitle">내 사주 정보</h2>
            <Button href="/ai-saju/chat" variant="secondary">
              다른 정보로 새 상담
            </Button>
          </div>
          <p className="text-body">{savedBirthLabel(savedBirth)}</p>
          <p className="text-caption text-muted">
            상담사를 고른 뒤 새 정보를 입력하면 다음부터 그 정보로 채워져요.
            기존 대화방은 그대로예요.
          </p>
        </section>
      ) : null}
      {listing?.orders.length ? (
        <OrderList
          orders={listing.orders}
          now={listing.checkedAt}
          bank={listing.bank}
        />
      ) : null}
      {member ? (
        <form action={formAction} className="flex flex-col gap-3">
          {failure ? (
            <p role="alert" className="text-label text-error">
              {failure}
            </p>
          ) : null}
          {listing?.orders.length === 0 ? (
            <p className="text-label text-muted">
              조회할 수 있는 결과지 주문이 없어요.
            </p>
          ) : null}
          <Button
            type="submit"
            variant="secondary"
            disabled={pending}
            aria-busy={pending}
          >
            주문 상태 새로 확인
          </Button>
        </form>
      ) : null}
      {showForm ? (
        <form
          action={formAction}
          autoComplete="off"
          className="flex flex-col gap-3.5 rounded-card border border-border bg-surface px-4 py-4.5"
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="saju-lookup-name" className="text-label font-bold">
              이름
            </label>
            <input
              id="saju-lookup-name"
              name="name"
              maxLength={30}
              className={fieldClass}
              disabled={pending}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="saju-lookup-phone" className="text-label font-bold">
              휴대폰 번호
            </label>
            <input
              id="saju-lookup-phone"
              name="phone"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={13}
              value={formatMobileInput(phoneDigits)}
              onChange={(event) => {
                const input = event.currentTarget;
                const native = event.nativeEvent;
                const inputType =
                  native instanceof InputEvent ? native.inputType : "";
                setPhoneDigits(
                  nextMobileDigits(
                    phoneDigits,
                    input.value,
                    input.selectionStart ?? input.value.length,
                    inputType,
                  ),
                );
              }}
              onPaste={(event) => {
                event.preventDefault();
                const input = event.currentTarget;
                const start = input.selectionStart ?? 0;
                const end = input.selectionEnd ?? start;
                const merged =
                  input.value.slice(0, start) +
                  event.clipboardData.getData("text") +
                  input.value.slice(end);
                setPhoneDigits(formatMobileInput(merged).replace(/\D/g, ""));
              }}
              className={fieldClass}
              disabled={pending}
            />
            <p className="text-caption text-muted">
              숫자만 입력하면 ‘-’가 자동으로 들어가요
            </p>
          </div>
          <Button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="h-13 w-full disabled:opacity-60"
          >
            {listing ? "다시 조회" : "결과지 찾기"}
          </Button>
          {failure && !locked ? (
            <p
              role="alert"
              className="rounded-xl bg-brand-soft px-3.5 py-3 text-label text-brand-deep"
            >
              <strong className="font-extrabold">
                결과지를 찾지 못했어요.
              </strong>{" "}
              {failure}
            </p>
          ) : null}
        </form>
      ) : null}
      {showForm && !failure ? (
        <p className="flex gap-1.5 text-caption text-muted">
          <Lock size={16} aria-hidden="true" className="mt-px shrink-0" />
          <span className="min-w-0">
            다른 사람의 결과지를 보호하려고, 10분 안에 5번 틀리면 10분 동안
            조회를 멈춰요.
          </span>
        </p>
      ) : null}
      {locked && failure ? (
        <section
          role="alert"
          className="flex gap-2.5 rounded-card border border-border bg-surface p-4 text-label"
        >
          <Clock
            size={20}
            aria-hidden="true"
            className="mt-px shrink-0 text-brand"
          />
          <div className="flex flex-col gap-1">
            <p className="font-extrabold">결과지를 찾지 못했어요.</p>
            <p>{lookupLockMessage(failure, phone)}</p>
          </div>
        </section>
      ) : null}
      {!failure && !moving ? (
        <ChatTicket
          passLabel={passLabel}
          purchase={passPurchase}
          chatEnabled={chatEnabled}
          member={member}
        />
      ) : null}
    </div>
  );
}
