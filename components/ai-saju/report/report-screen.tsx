import Link from "next/link";
import { Phone } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { ReportEmailRequest } from "@/components/ai-saju/email-request-form";
import { ElementBars } from "@/components/ai-saju/start/element-bars";
import {
  omitCounselorIntro,
  reportSummaryText,
} from "@/lib/ai-saju/report/prose";
import { ChapterIcon } from "./chapter-icons";
import { HighlightText } from "./highlight-text";
import { ReportHeader } from "./report-header";
import { SectionBlock } from "./section-block";
import {
  formatReportExpiryDate,
  formatReportPaidDate,
  reportHeadlineLabel,
  reportProductLabel,
  reportScreenTitle,
  showsHeadline,
  showsQuarterCells,
  type ReportPillar,
  type ReportScreenData,
} from "./report-text";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const card =
  "flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4";

function PillarChart({ pillars }: { pillars: ReportPillar[] }) {
  return (
    <dl className="grid grid-cols-4 gap-1 text-center text-caption font-bold">
      {pillars.map(({ position, hanja }) => (
        <div key={position} className="min-w-0 space-y-1">
          <dt className="text-muted">{position}</dt>
          <dd
            className={`rounded-input px-1 py-1.5 ${position === "일주" ? "bg-brand text-on-brand" : "bg-brand-soft text-brand-deep"}`}
          >
            {hanja ?? "미입력"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Overview({
  view,
  characterName,
}: {
  view: ReportScreenData;
  characterName: string;
}) {
  const { headline } = view.report;
  return (
    <section className={card} aria-labelledby="report-overview">
      <h3 id="report-overview" className="text-title font-bold">
        한눈에 보기
      </h3>
      <div className="flex min-w-0 items-start gap-3 rounded-input bg-brand-soft p-3">
        <CharacterAvatar
          characterKey={view.characterKey}
          characterName={characterName}
          size={48}
          priority
        />
        <div className="min-w-0 space-y-1 wrap-anywhere">
          <p className="flex flex-wrap items-center gap-1.5 text-label font-bold text-brand-deep">
            {characterName} <AiBadge />
          </p>
          <p className="text-caption text-muted">AI가 만든 가상 상담사</p>
          {showsHeadline(headline) ? (
            <div className="mt-2">
              <p className="text-caption font-bold text-brand-deep">
                {reportHeadlineLabel(view.productSlug, view.targetYear)}
              </p>
              <p className="text-subtitle font-bold">“{headline}”</p>
            </div>
          ) : null}
        </div>
      </div>
      {view.visuals ? (
        <>
          <div className="border-b border-border pb-3">
            <ElementBars
              elements={view.visuals.elements}
              total={view.visuals.total}
            />
          </div>
          <div>
            <p className="text-subtitle font-bold">내 사주 키워드</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {view.visuals.keywords.map(({ label, meaning }) => (
                <li
                  key={label}
                  className="rounded-full bg-brand-soft px-3 py-1 text-fine text-brand-deep"
                >
                  <strong>{label}</strong> · {meaning}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
      <nav aria-labelledby="report-contents">
        <p id="report-contents" className="mb-2 text-subtitle font-bold">
          목차
        </p>
        <ol className="grid grid-cols-3 gap-2">
          {view.report.sections.map(({ heading }, index) => (
            <li key={index} className="min-w-0">
              <a
                href={`#s${index + 1}`}
                className={`flex h-full min-h-11 cursor-pointer flex-col items-start gap-1.5 rounded-input border border-border bg-background p-2 text-label font-bold break-keep wrap-anywhere ${focus}`}
              >
                <ChapterIcon productSlug={view.productSlug} index={index} />
                {heading}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </section>
  );
}

export function ReportScreen({
  view,
  characterName,
  orderId,
  memberEmail = "",
}: {
  view: ReportScreenData;
  characterName: string;
  orderId: string;
  memberEmail?: string;
}) {
  const expiry = formatReportExpiryDate(view.expiresAt);
  const paid = formatReportPaidDate(view.paidAt);
  const quarterCells = showsQuarterCells(view.productSlug, view.quarterCells)
    ? view.quarterCells
    : null;

  return (
    <div data-ai-saju-report="ready">
      <ReportHeader />
      <main className="flex min-w-0 flex-col gap-7 px-4 pt-4 pb-10 @3xl/app:px-6">
        <div className="flex flex-col gap-1.5">
          <p className="text-caption font-bold text-brand">
            {reportProductLabel(
              view.productSlug,
              view.productName,
              view.targetYear,
            )}
          </p>
          <h2 className="text-display font-extrabold wrap-anywhere">
            {reportScreenTitle(
              view.productSlug,
              view.customerName,
              view.targetYear,
            )}
          </h2>
          <p className="text-label font-bold text-brand-deep">
            {expiry}까지 다시 볼 수 있어요
          </p>
          <p className="text-caption text-muted">
            {view.birthLabel}
            <br />
            결제 {paid}
          </p>
        </div>
        <Overview view={view} characterName={characterName} />
        <section className={card}>
          <h3 className="text-title font-bold">총평</h3>
          <PillarChart pillars={view.pillars} />
          <HighlightText
            text={reportSummaryText(view.report.summary)}
            highlight={view.report.summaryHighlight}
          />
        </section>
        {view.report.sections.map((section, index) => (
          <SectionBlock
            key={index}
            index={index}
            section={section}
            productSlug={view.productSlug}
            characterKey={view.characterKey}
            characterName={characterName}
            visuals={view.visuals}
            quarterCells={index === 4 ? quarterCells : null}
          />
        ))}
        <section className={`${card} items-center text-center`}>
          <CharacterAvatar
            characterKey={view.characterKey}
            characterName={characterName}
            size={56}
          />
          <p className="text-caption font-bold text-muted">마무리 한마디</p>
          <p className="text-subtitle font-bold wrap-anywhere">
            “{omitCounselorIntro(view.report.closing)}”
          </p>
        </section>
        <p className="text-center text-label text-muted">
          본 결과는 참고용이며 전화상담을 대체하지 않습니다.
        </p>
        <section className="flex flex-col gap-3 rounded-card bg-brand p-4 text-on-brand">
          <p className="text-subtitle font-bold">
            사람 선생님께 직접 들어 보세요
          </p>
          <p className="text-label text-brand-soft">
            쪽집게천사 선생님이 예약한 시간에 전화로 더 자세히 풀어 드려요.
          </p>
          <Link
            href="/consult"
            className={`flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-surface px-5 text-label font-bold text-brand ${focus}`}
          >
            <Phone size={18} aria-hidden="true" />
            전화상담 예약하기
          </Link>
        </section>
        <ReportEmailRequest orderId={orderId} defaultEmail={memberEmail} />
      </main>
    </div>
  );
}
