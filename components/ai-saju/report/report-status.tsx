"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { appFixedBarClass } from "@/lib/app-frame";
import {
  getSajuReportStatus,
  retrySajuReport,
} from "@/lib/ai-saju/report-actions";
import type { SajuPaymentMethod } from "@/lib/ai-saju/report-view";
import { siteConfig } from "@/lib/site-config";
import type { ReportCharacterKey } from "@/components/ai-saju/report/report-text";
import {
  REPORT_STATUS_DELAY_MS,
  REPORT_STATUS_POLL_MS,
  claimReportRetry,
  refundInquiryLabel,
  refundInquiryTel,
  reportPaymentNote,
  reportStatusBody,
  reportStatusCheckLabel,
  reportStatusCopy,
  reportStatusHeading,
  reportStatusLaterHref,
  reportStatusLaterLabel,
  reportStatusMakingLabel,
  reportStatusOrderLine,
  reportStatusPhase,
  reportStatusRetryLabel,
  reportStatusStillMaking,
  type ReportStatusPhase,
  type ReportStatusValue,
} from "@/components/ai-saju/report/report-status-text";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const primaryButton = `inline-flex h-13 w-full items-center justify-center rounded-full bg-brand px-5 text-label font-bold text-on-brand ${focus} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50`;

const secondaryButton = `inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-full border border-brand bg-surface px-5 text-label font-bold text-brand ${focus} cursor-pointer`;

export type ReportStatusViewProps = {
  phase: ReportStatusPhase;
  paymentMethod: SajuPaymentMethod;
  productLabel: string;
  orderNo: string;
  characterKey: ReportCharacterKey;
  characterName: string;
  message?: string;
  busy?: boolean;
  onCheck?: () => void;
  onRetry?: () => void;
};

export type ReportStatusProps = {
  orderId: string;
  paymentMethod: SajuPaymentMethod;
  reportStatus: ReportStatusValue;
  productSlug: string;
  characterKey: ReportCharacterKey;
  characterName: string;
  orderNo: string;
  productLabel: string;
};

function StatusText({ text }: { text: string }) {
  const lines = text.split("\n");
  return lines.map((line, index) => (
    <span key={line}>
      {index > 0 ? <br /> : null}
      {line}
    </span>
  ));
}

export function ReportStatusView({
  phase,
  paymentMethod,
  productLabel,
  orderNo,
  characterKey,
  characterName,
  message,
  busy = false,
  onCheck,
  onRetry,
}: ReportStatusViewProps) {
  const appearance = phase === "failed" && busy ? "preparing" : phase;
  const copy = reportStatusCopy[appearance];
  const hint = appearance === "failed" ? reportStatusCopy.failed.hint : null;
  const refundHref = refundInquiryTel(siteConfig.phone);

  return (
    <div
      data-ai-saju-report="status"
      data-report-phase={appearance}
      aria-busy={busy || undefined}
      className="flex min-h-dvh flex-col bg-background"
    >
      <header className="flex h-14 shrink-0 items-center justify-center border-b border-border bg-surface">
        <h1 className="text-subtitle font-bold">{reportStatusHeading}</h1>
      </header>
      <div
        className={`flex flex-1 flex-col px-4 pt-6 ${phase === "preparing" ? "pb-28" : "pb-44"}`}
      >
        <section className="flex flex-col items-center gap-3 rounded-card bg-brand-soft px-5 py-7 text-center">
          <span className="inline-flex size-24 items-center justify-center rounded-full border-[3px] border-surface">
            <CharacterAvatar
              characterKey={characterKey}
              characterName={characterName}
              size={90}
              priority
            />
          </span>
          {appearance === "preparing" ? (
            <div
              aria-label={reportStatusMakingLabel}
              role="img"
              className="flex gap-2"
            >
              <span className="size-2.5 rounded-full bg-brand" />
              <span className="size-2.5 rounded-full bg-brand/40" />
              <span className="size-2.5 rounded-full bg-border" />
            </div>
          ) : null}
          <span className="inline-flex h-6 items-center rounded-full bg-surface px-2.25 text-fine font-semibold text-brand-deep">
            {copy.chip}
          </span>
          <h2 className="w-full text-display font-extrabold">
            <StatusText text={copy.title} />
          </h2>
          <p className="w-full text-body">
            <StatusText text={reportStatusBody(appearance, paymentMethod)} />
          </p>
        </section>
        <section className="mt-6 flex flex-col gap-1.5 rounded-card border border-border bg-surface p-4">
          <p className="text-subtitle font-extrabold wrap-anywhere">
            {productLabel}
          </p>
          <p className="text-label text-muted">
            {reportPaymentNote(paymentMethod)}
          </p>
          <p className="text-label text-muted wrap-anywhere">
            {reportStatusOrderLine(orderNo)}
          </p>
          {hint ? <p className="mt-1 text-caption text-muted">{hint}</p> : null}
        </section>
        {message ? (
          <p role="status" className="mt-4 text-body wrap-anywhere">
            {message}
          </p>
        ) : null}
      </div>
      <div
        className={`${appFixedBarClass} flex flex-col gap-2.5 bg-background px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))]`}
      >
        {phase === "delayed" ? (
          <button
            type="button"
            className={primaryButton}
            disabled={busy}
            onClick={onCheck}
          >
            {reportStatusCheckLabel}
          </button>
        ) : null}
        {phase === "failed" ? (
          <button
            type="button"
            className={primaryButton}
            disabled={busy}
            onClick={onRetry}
          >
            {reportStatusRetryLabel}
          </button>
        ) : null}
        {phase === "failed" ? (
          <a href={refundHref} className={secondaryButton}>
            <Phone size={18} aria-hidden="true" />
            {refundInquiryLabel(siteConfig.phone)}
          </a>
        ) : (
          <Link href={reportStatusLaterHref} className={secondaryButton}>
            {reportStatusLaterLabel}
          </Link>
        )}
      </div>
    </div>
  );
}

export function ReportStatus({
  orderId,
  paymentMethod,
  reportStatus,
  productSlug,
  characterKey,
  characterName,
  orderNo,
  productLabel,
}: ReportStatusProps) {
  const router = useRouter();
  const mounted = useRef(true);
  const retryClaimed = useRef(false);
  const retryFlight = useRef(false);
  const statusFlight = useRef(false);
  const [phase, setPhase] = useState<ReportStatusPhase>(() =>
    reportStatusPhase(reportStatus, 0),
  );
  const [message, setMessage] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(reportStatus === "generating");
  const watchingRef = useRef(reportStatus === "generating");

  const startWatching = useCallback(() => {
    watchingRef.current = true;
    setWatching(true);
  }, []);

  const stopWatching = useCallback(() => {
    watchingRef.current = false;
    setWatching(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const runRetry = useCallback(async () => {
    if (retryFlight.current) return;
    retryFlight.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await retrySajuReport(orderId);
      if (!mounted.current) return;
      if (!result.ok) {
        if (result.refunded) {
          stopWatching();
          router.refresh();
          return;
        }
        setMessage(result.message);
        return;
      }
      if (result.reportStatus === "ready") {
        stopWatching();
        router.refresh();
        return;
      }
      if (result.reportStatus === "failed") {
        stopWatching();
        setPhase("failed");
        return;
      }
      setPhase("preparing");
      startWatching();
    } finally {
      retryFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [orderId, router, startWatching, stopWatching]);

  useEffect(() => {
    if (reportStatus !== "none") return;
    if (!claimReportRetry(retryClaimed)) return;
    void runRetry();
  }, [reportStatus, runRetry]);

  const readStatus = useCallback(
    async (manual: boolean) => {
      if (statusFlight.current) return;
      statusFlight.current = true;
      if (manual) setBusy(true);
      try {
        const result = await getSajuReportStatus(orderId);
        if (!mounted.current) return;
        if (!result.ok) {
          if (result.refunded) {
            stopWatching();
            router.refresh();
            return;
          }
          setMessage(result.message);
          return;
        }
        if (result.reportStatus === "ready") {
          stopWatching();
          router.refresh();
          return;
        }
        if (result.reportStatus === "failed") {
          stopWatching();
          setPhase("failed");
          setMessage(undefined);
          return;
        }
        if (!manual && !watchingRef.current) return;
        if (result.reportStatus === "generating") {
          if (manual) {
            setPhase("delayed");
            setMessage(reportStatusStillMaking);
          } else {
            setMessage(undefined);
          }
          return;
        }
        if (manual) setMessage(undefined);
      } finally {
        statusFlight.current = false;
        if (manual && mounted.current) setBusy(false);
      }
    },
    [orderId, router, stopWatching],
  );

  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    const startedAt = Date.now();
    let intervalId = 0;
    let timeoutId = 0;

    const stopWatch = (delayed: boolean) => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      watchingRef.current = false;
      setWatching(false);
      if (delayed) {
        setPhase((current) => (current === "failed" ? current : "delayed"));
      }
    };

    intervalId = window.setInterval(() => {
      if (stopped) return;
      if (Date.now() - startedAt >= REPORT_STATUS_DELAY_MS) {
        stopWatch(true);
        return;
      }
      void readStatus(false);
    }, REPORT_STATUS_POLL_MS);

    timeoutId = window.setTimeout(() => {
      stopWatch(true);
    }, REPORT_STATUS_DELAY_MS);

    return () => {
      stopped = true;
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
    };
  }, [readStatus, watching]);

  return (
    <div
      data-order-id={orderId}
      data-product-slug={productSlug}
      className="-mb-[calc(4.5rem+1.25rem+1.25rem+env(safe-area-inset-bottom))]"
    >
      <ReportStatusView
        phase={phase}
        paymentMethod={paymentMethod}
        productLabel={productLabel}
        orderNo={orderNo}
        characterKey={characterKey}
        characterName={characterName}
        message={message}
        busy={busy}
        onCheck={() => {
          void readStatus(true);
        }}
        onRetry={() => {
          void runRetry();
        }}
      />
    </div>
  );
}
