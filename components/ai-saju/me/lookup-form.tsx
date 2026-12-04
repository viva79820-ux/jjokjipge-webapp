"use client";

import { useEffect, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Lock } from "lucide-react";
import {
  formatMobileInput,
  nextMobileDigits,
} from "@/components/ai-saju/phone-input";
import { lookupSajuOrders } from "@/lib/ai-saju/lookup-actions";
import type { SajuLookupState } from "@/lib/ai-saju/lookup-actions";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { OrderList } from "./order-list";
import {
  isLookupLockedMessage,
  listHeading,
  lookupLockMessage,
  reportPath,
} from "./me-text";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const fieldClass = `h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:bg-background ${focus}`;

function ChatTicket() {
  return (
    <section className="flex items-center justify-between gap-3 rounded-card border border-dashed border-border bg-surface px-4 py-3.5">
      <p className="min-w-0 text-body font-bold text-muted">대화 상담권</p>
      <span className="shrink-0">
        <Chip>1/31 열려요</Chip>
      </span>
    </section>
  );
}

export function LookupForm({
  phone,
  initialState = null,
  now,
}: {
  phone: string;
  initialState?: SajuLookupState | null;
  now?: number;
}) {
  const [state, formAction, pending] = useActionState(
    lookupSajuOrders,
    initialState,
  );
  const [phoneDigits, setPhoneDigits] = useState("");
  const [listedAt, setListedAt] = useState<number | null>(now ?? null);
  const router = useRouter();
  const orders = state?.ok ? state.orders : null;
  const singleId = orders?.length === 1 ? orders[0].id : null;
  const path = singleId ? reportPath(singleId) : null;

  useEffect(() => {
    if (!path) return;
    router.push(path);
  }, [path, router]);

  const listing = orders && orders.length > 1 ? orders : null;
  const clock = now ?? listedAt;
  const moving = Boolean(path);
  const failure = state && !state.ok ? state.message : null;
  const locked = failure !== null && isLookupLockedMessage(failure);
  const showForm = !listing && !moving;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-caption font-extrabold text-brand">내 정보</p>
        <h1 className="text-display font-extrabold">
          {listing ? listHeading(listing.length) : "결과지 다시 보기"}
        </h1>
        <p className="text-label text-muted">
          {listing
            ? "1건이면 목록 없이 바로 결과지가 열려요."
            : "결제할 때 입력한 이름과 휴대폰 번호로 찾아요."}
        </p>
      </div>
      {listing && clock != null ? (
        <OrderList orders={listing} now={clock} />
      ) : null}
      {showForm ? (
        <form
          action={formAction}
          autoComplete="off"
          onSubmit={() => {
            setListedAt(now ?? Date.now());
          }}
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
            결과지 찾기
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
      {!failure && !moving ? <ChatTicket /> : null}
    </div>
  );
}
