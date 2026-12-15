import Link from "next/link";
import { ChevronLeft, Phone } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { ReportEmailRequest } from "@/components/ai-saju/email-request-form";
import {
  ElementBars,
  elementColors,
} from "@/components/ai-saju/start/element-bars";
import { previewElements } from "@/lib/ai-saju/preview-elements";
import type { ElementCounts } from "@/lib/saju";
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
  showsMonthCells,
  showsQuarterCells,
  type ReportPillar,
  type ReportScreenData,
} from "./report-text";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const card =
  "flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:gap-4 desk:p-6";
const deskTitle = "desk:text-[22px] desk:leading-[30px]";

function PillarChart({ pillars }: { pillars: ReportPillar[] }) {
  return (
    <dl className="grid grid-cols-4 gap-1 text-center text-caption font-bold">
      {pillars.map(({ position, hanja }) => (
        <div key={position} className="min-w-0 space-y-1">
          <dt className="text-muted">{position}</dt>
          <dd
            className={`rounded-input px-1 py-1.5 desk:py-2.5 desk:text-[18px] desk:leading-6 ${position === "일주" ? "bg-brand text-on-brand" : "bg-brand-soft text-brand-deep"}`}
          >
            {hanja ?? "미입력"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DeskElementBars({
  elements,
  total,
}: {
  elements: ElementCounts;
  total: 6 | 8;
}) {
  return (
    <div className="hidden min-w-0 flex-col gap-2.5 desk:flex">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="text-subtitle font-bold">내 오행 분포</h4>
        <span className="text-caption text-muted">명식 {total}글자 기준</span>
      </div>
      <ul className="grid grid-cols-5 gap-3 text-label font-bold">
        {previewElements.map(({ key, label, hanja }) => {
          const count = elements[key];
          const colors = elementColors[key];
          return (
            <li key={key} className="flex min-w-0 flex-col gap-1.5">
              <span className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1">
                  <span
                    className={`grid size-6 place-items-center rounded-input border ${colors.tile}`}
                  >
                    {hanja}
                  </span>
                  {label}
                </span>
                <span className="shrink-0">{count}글자</span>
              </span>
              <span
                aria-hidden="true"
                className={`grid gap-0.5 ${total === 8 ? "grid-cols-8" : "grid-cols-6"}`}
              >
                {Array.from({ length: total }, (_, index) => (
                  <span
                    key={index}
                    className={`h-2.5 rounded-sm ${index < count ? colors.fill : "bg-surface-muted"}`}
                  />
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-caption text-muted">
        막대의 한 칸은 명식의 글자 한 개예요.
      </p>
    </div>
  );
}

function ReportToc({ view }: { view: ReportScreenData }) {
  const items = [
    { href: "#report-overview", label: "한눈에 보기" },
    { href: "#report-summary", label: "총평" },
    ...view.report.sections.map(({ heading }, index) => ({
      href: `#s${index + 1}`,
      label: heading,
    })),
    { href: "#report-closing", label: "마무리 한마디" },
  ];
  return (
    <nav
      aria-label="결과지 목차"
      className="hidden w-60 shrink-0 desk:sticky desk:top-24 desk:z-20 desk:flex desk:flex-col desk:gap-1 desk:self-start"
    >
      <Link
        href="/ai-saju/me"
        className={`mb-2 flex min-h-11 w-fit cursor-pointer items-center gap-0.5 text-label text-muted ${focus}`}
      >
        <ChevronLeft size={16} aria-hidden="true" />
        결과지
      </Link>
      <p className="mb-1 text-caption font-extrabold text-brand-deep">목차</p>
      {items.map(({ href, label }) => (
        <a
          key={href}
          href={href}
          className={`flex min-h-11 cursor-pointer items-center rounded-input px-3 py-2.5 text-body font-semibold break-keep wrap-anywhere ${focus}`}
        >
          {label}
        </a>
      ))}
    </nav>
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
    <section
      id="report-overview"
      className={`${card} desk:scroll-mt-6`}
      aria-labelledby="report-overview-title"
    >
      <h3
        id="report-overview-title"
        className={`text-title font-bold ${deskTitle}`}
      >
        한눈에 보기
      </h3>
      <div className="flex min-w-0 items-start gap-3 rounded-input bg-brand-soft p-3 desk:gap-4 desk:p-4">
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
          <div className="border-b border-border pb-3 desk:pb-5">
            <div className="desk:hidden">
              <ElementBars
                elements={view.visuals.elements}
                total={view.visuals.total}
              />
            </div>
            <DeskElementBars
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
                  className="rounded-full bg-brand-soft px-3 py-1 text-fine text-brand-deep desk:py-1.5 desk:text-label"
                >
                  <strong>{label}</strong> · {meaning}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}
      <nav aria-labelledby="report-contents" className="desk:hidden">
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
  const monthCells = showsMonthCells(view.productSlug, view.monthCells)
    ? view.monthCells
    : null;

  return (
    <div
      data-ai-saju-report="ready"
      data-pc-wide
      className="min-w-0 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-10 desk:pb-16"
    >
      <ReportHeader />
      <div className="desk:flex desk:items-start desk:gap-12">
        <ReportToc view={view} />
        <main className="flex min-w-0 flex-col gap-7 px-4 pt-4 pb-10 @3xl/app:px-6 desk:max-w-[720px] desk:flex-1 desk:gap-6 desk:px-0 desk:pt-0 desk:pb-0">
          <div className="flex flex-col gap-1.5 desk:gap-2">
            <p className="text-caption font-bold text-brand">
              {reportProductLabel(
                view.productSlug,
                view.productName,
                view.targetYear,
              )}
            </p>
            <h2 className="text-display font-extrabold wrap-anywhere desk:text-[32px] desk:leading-10">
              {reportScreenTitle(
                view.productSlug,
                view.customerName,
                view.targetYear,
              )}
            </h2>
            <p className="text-label font-bold text-brand-deep desk:text-body">
              {expiry}까지 다시 볼 수 있어요
            </p>
            <p className="text-caption text-muted">
              {view.birthLabel}
              <br />
              결제 {paid}
            </p>
          </div>
          <Overview view={view} characterName={characterName} />
          <section id="report-summary" className={`${card} desk:scroll-mt-6`}>
            <h3 className={`text-title font-bold ${deskTitle}`}>총평</h3>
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
              monthCells={index === 0 ? monthCells : null}
            />
          ))}
          <section
            id="report-closing"
            className={`${card} items-center text-center desk:scroll-mt-6`}
          >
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
          <section className="flex flex-col gap-3 rounded-card bg-brand p-4 text-on-brand desk:flex-row desk:items-center desk:justify-between desk:gap-6 desk:px-7 desk:py-6">
            <div className="flex min-w-0 flex-col gap-3 desk:gap-1">
              <p className="text-subtitle font-bold">
                사람 선생님께 직접 들어 보세요
              </p>
              <p className="text-label text-brand-soft">
                쪽집게천사 선생님이 예약한 시간에 전화로 더 자세히 풀어 드려요.
              </p>
            </div>
            <Link
              href="/consult"
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-surface px-5 text-label font-bold text-brand desk:h-12 desk:shrink-0 desk:px-6 desk:text-body ${focus}`}
            >
              <Phone size={18} aria-hidden="true" />
              전화상담 예약하기
            </Link>
          </section>
          <ReportEmailRequest orderId={orderId} defaultEmail={memberEmail} />
        </main>
      </div>
    </div>
  );
}
