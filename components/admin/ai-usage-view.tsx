import type { ReactNode } from "react";
import Link from "next/link";
import {
  aiUsageKindLabels,
  formatUsd,
  type AiUsageSummary,
} from "@/lib/admin/ai-usage-rules";

const limitMessage = "이번 달 한도에 닿아 새 결과지를 만들지 않아요";
const missingCostNote =
  "비용이 비어 있는 행(가격표에 없는 모델)은 —로 표시하고, 합계에는 0으로 더합니다.";

export function AiUsageView({ summary }: { summary: AiUsageSummary }) {
  const percent = Math.round(summary.barPercent);
  return (
    <div className="min-w-0 space-y-7">
      <div className="space-y-2">
        <h1 className="text-display font-extrabold desk:text-[28px] desk:leading-9">
          AI 사용량
        </h1>
        <p className="text-body text-muted">
          이번 달 호출 비용과 최근 호출입니다. 날짜와 시각은 한국 시간입니다.
        </p>
      </div>
      <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3">
        <p className="text-subtitle font-bold">
          이번 달({summary.monthLabel}) 합계 비용 {formatUsd(summary.costUsd)} /
          한도 {formatUsd(summary.limitUsd)}
        </p>
        <div
          role="progressbar"
          aria-label="이번 달 AI 비용"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${formatUsd(summary.costUsd)} / ${formatUsd(summary.limitUsd)}`}
          className="h-2 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className={`h-full ${summary.limitReached ? "bg-error" : "bg-brand"}`}
            style={{ width: `${summary.barPercent}%` }}
          />
        </div>
        {summary.limitReached ? (
          <p role="alert" className="text-body text-error">
            {limitMessage}
          </p>
        ) : null}
        <p className="text-caption text-muted">{missingCostNote}</p>
      </section>
      <section className="min-w-0 space-y-3">
        <h2 className="text-title font-bold">종류별</h2>
        <ul className="grid gap-3 desk:grid-cols-3">
          {summary.byKind.map((row) => (
            <li
              key={row.kind}
              className="min-w-0 rounded-card border border-border bg-surface p-3"
            >
              <h3 className="text-subtitle font-bold">
                {aiUsageKindLabels[row.kind]}
              </h3>
              <dl className="mt-3 grid gap-2">
                <Fact label="호출 수">{row.calls}</Fact>
                <Fact label="성공">{row.success}</Fact>
                <Fact label="실패">{row.failure}</Fact>
                <Fact label="비용">{formatUsd(row.costUsd)}</Fact>
              </dl>
            </li>
          ))}
        </ul>
      </section>
      <section className="min-w-0 space-y-3">
        <h2 className="text-title font-bold">이번 달 일별 비용</h2>
        {summary.byDay.length ? (
          <div
            data-admin-desk-list
            className="min-w-0 overflow-hidden rounded-card border border-border desk:overflow-x-auto"
          >
            <table className="w-full table-fixed border-collapse text-left text-caption">
              <thead className="bg-surface-muted text-muted">
                <tr>
                  <th scope="col" className="w-2/5 px-3 py-2 font-semibold">
                    날짜
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    호출 수
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    비용
                  </th>
                </tr>
              </thead>
              <tbody className="bg-surface text-foreground">
                {summary.byDay.map((day) => (
                  <tr key={day.date} className="border-t border-border">
                    <td className="px-3 py-2">{day.date}</td>
                    <td className="px-3 py-2">{day.calls}</td>
                    <td className="px-3 py-2">{formatUsd(day.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-card border border-border bg-surface p-3 text-body text-muted">
            이번 달 호출이 없어요.
          </p>
        )}
      </section>
      <section className="min-w-0 space-y-3">
        <h2 className="text-title font-bold">최근 호출</h2>
        <p className="text-caption text-muted">최대 20건, 최신순입니다.</p>
        {summary.recent.length ? (
          <>
            <ul className="grid gap-3 desk:hidden">
              {summary.recent.map((call) => (
                <li
                  key={call.id}
                  className="min-w-0 overflow-hidden rounded-card border border-border bg-surface"
                >
                  <table className="w-full border-collapse text-left">
                    <caption className="sr-only">
                      {call.atLabel} {call.kindLabel}
                    </caption>
                    <tbody className="text-body">
                      <Field label="시각">{call.atLabel}</Field>
                      <Field label="종류">{call.kindLabel}</Field>
                      <Field label="제공자·모델">
                        {call.provider} · {call.model}
                      </Field>
                      <Field label="성공/오류 코드">
                        {call.ok ? "성공" : (call.errorCode ?? "오류")}
                      </Field>
                      <Field label="입력 토큰">{call.inputTokens}</Field>
                      <Field label="출력 토큰">{call.outputTokens}</Field>
                      <Field label="비용">{call.costLabel}</Field>
                      <Field label="지연(초)">{call.latencySeconds}</Field>
                      <Field label="프롬프트 버전">
                        {call.promptVersion ?? "—"}
                      </Field>
                      <Field label="주문번호">
                        {call.orderId ? (
                          <Link
                            href={`/admin/saju-orders/${call.orderId}`}
                            className="inline-flex min-h-11 cursor-pointer items-center text-brand"
                          >
                            {call.orderNo ?? "주문"}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </Field>
                    </tbody>
                  </table>
                </li>
              ))}
            </ul>
            <div
              data-admin-desk-list
              className="hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface"
            >
              <table className="w-full border-collapse text-left text-caption desk:max-[1279px]:min-w-[1120px] min-[1280px]:table-fixed">
                <caption className="sr-only">최근 호출</caption>
                <thead>
                  <tr className="bg-background font-bold text-muted">
                    {[
                      "시각",
                      "종류",
                      "제공자·모델",
                      "성공/오류 코드",
                      "입력 토큰",
                      "출력 토큰",
                      "비용",
                      "지연(초)",
                      "프롬프트 버전",
                      "주문번호",
                    ].map((label) => (
                      <th key={label} scope="col" className="px-3 py-2">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-surface text-foreground">
                  {summary.recent.map((call) => (
                    <tr key={call.id} className="border-t border-border">
                      <td className="px-3 py-2 align-top">{call.atLabel}</td>
                      <td className="px-3 py-2 align-top">{call.kindLabel}</td>
                      <td className="px-3 py-2 align-top break-words">
                        {call.provider} · {call.model}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {call.ok ? "성공" : (call.errorCode ?? "오류")}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {call.inputTokens}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {call.outputTokens}
                      </td>
                      <td className="px-3 py-2 align-top">{call.costLabel}</td>
                      <td className="px-3 py-2 align-top">
                        {call.latencySeconds}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {call.promptVersion ?? "—"}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {call.orderId ? (
                          <Link
                            href={`/admin/saju-orders/${call.orderId}`}
                            className="inline-flex min-h-11 cursor-pointer items-center text-brand"
                          >
                            {call.orderNo ?? "주문"}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="rounded-card border border-border bg-surface p-3 text-body text-muted">
            기록된 호출이 없어요.
          </p>
        )}
      </section>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="text-body wrap-anywhere">{children}</dd>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr className="border-b border-border last:border-b-0">
      <th
        scope="row"
        className="w-28 px-3 py-2 text-left align-top text-caption font-semibold text-muted"
      >
        {label}
      </th>
      <td className="px-3 py-2 align-top wrap-anywhere">{children}</td>
    </tr>
  );
}
