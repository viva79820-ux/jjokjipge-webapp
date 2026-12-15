import Link from "next/link";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ClassInquiryDesk } from "@/components/classes/inquiry-bar";
import { ClassPoster } from "@/components/classes/poster";
import { ClassVideoLink } from "@/components/classes/video-link";
import {
  deliveryLabel,
  parseClassContent,
  tuitionLabel,
  type ClassContent,
} from "@/lib/classes/content";
import {
  fieldLabel,
  publicPosterUrl,
  type PublicClassDetail,
} from "@/lib/classes/rules";

// The full-width detail poster uses the same density limit as the cards.
const classDetailSizes = [
  "(hover: hover) and (pointer: fine) min(100vw, 560px)",
  "(min-width: 768px) min(100vw, 1024px)",
  "(min-resolution: 3dppx) calc(100vw * 2 / 3)",
  "min(100vw, 1024px)",
].join(", ");

function InfoRow({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex gap-3 border-b border-border py-2.5 text-body desk:grid desk:grid-cols-[120px_minmax(0,1fr)] desk:items-baseline desk:border-b desk:py-3.5 desk:text-base desk:leading-6 desk:last:border-b-0">
      <dt className="w-16 shrink-0 text-muted desk:w-auto">{label}</dt>
      <dd
        className={`min-w-0 font-semibold wrap-anywhere ${label === "수강료" ? "desk:font-extrabold desk:text-pink" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

function StructuredDetail({
  content,
}: {
  content: Extract<ClassContent, { kind: "structured" }>;
}) {
  return (
    <>
      {content.summary && (
        <p className="text-body wrap-anywhere text-muted">{content.summary}</p>
      )}
      <dl className="desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-6">
        <InfoRow label="강사" value={content.instructors} />
        <InfoRow label="기간" value={content.duration} />
        <InfoRow label="수업" value={content.schedule} />
        <InfoRow label="수강료" value={tuitionLabel(content)} />
      </dl>
      {content.curriculum.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-title font-bold desk:text-[22px] desk:leading-[30px]">
            커리큘럼
          </h2>
          <ol className="m-0 list-none p-0 desk:grid desk:grid-cols-4 desk:gap-3">
            {content.curriculum.map((item, index) => (
              <li
                key={`${item.title}-${index}`}
                className="flex gap-3 pb-3.5 desk:min-w-0 desk:flex-col desk:items-center desk:gap-2 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-4 desk:pb-4 desk:text-center"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-caption font-extrabold text-on-brand desk:size-8">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-subtitle font-bold wrap-anywhere">
                    {item.title}
                  </span>
                  {item.detail && (
                    <span className="block text-caption wrap-anywhere text-muted">
                      {item.detail}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {content.options.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-title font-bold desk:text-[22px] desk:leading-[30px]">
            선택할 수 있는 과정
          </h2>
          <ul className="m-0 list-none space-y-2 p-0">
            {content.options.map((option) => (
              <li
                key={`${option.name}-${option.schedule}`}
                className="rounded-card border border-border bg-surface p-3"
              >
                <p className="text-subtitle font-bold wrap-anywhere">
                  {option.name}
                </p>
                {option.instructor && (
                  <p className="text-caption wrap-anywhere text-muted">
                    강사 {option.instructor}
                  </p>
                )}
                {option.schedule && (
                  <p className="text-caption wrap-anywhere text-foreground">
                    {option.schedule}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {content.learnings.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-title font-bold desk:text-[22px] desk:leading-[30px]">
            이런 걸 배워요
          </h2>
          <ul className="m-0 list-none space-y-2 p-0">
            {content.learnings.map((item) => (
              <li key={item} className="flex gap-2 text-body">
                <Check
                  size={18}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-brand"
                />
                <span className="wrap-anywhere">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {content.body && (
        <p className="text-body wrap-anywhere whitespace-pre-wrap">
          {content.body}
        </p>
      )}
    </>
  );
}

export function ClassDetailBody({ row }: { row: PublicClassDetail }) {
  const content = parseClassContent(row.description);
  const poster = publicPosterUrl(row.poster_path);
  return (
    <div className="space-y-7 desk:grid desk:grid-cols-12 desk:items-start desk:gap-10 desk:space-y-0!">
      <div className="desk:sticky desk:top-24 desk:col-span-5 desk:self-start desk:overflow-hidden desk:rounded-card desk:border desk:border-border">
        <ClassPoster
          src={poster}
          alt={row.poster_alt || `${row.title} 포스터`}
          fit="contain"
          sizes={classDetailSizes}
          eager
        />
      </div>
      <div className="px-4 @3xl/app:px-6 desk:col-span-7 desk:min-w-0 desk:px-0!">
        <nav
          aria-label="현재 위치"
          className="mb-6 hidden text-label text-muted desk:flex! desk:items-center desk:gap-2"
        >
          <Link
            href="/class"
            className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            클래스
          </Link>
          <span aria-hidden="true">›</span>
          <span className="min-w-0 font-semibold wrap-anywhere text-foreground">
            {row.title}
          </span>
        </nav>
        <div className="space-y-7 desk:space-y-6">
          <header className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex min-h-6 items-center rounded-full bg-brand px-2 text-fine font-bold text-on-brand">
                {fieldLabel(row.field)}
              </span>
              <Badge>{deliveryLabel(row.is_online)}</Badge>
            </div>
            <h1 className="text-display font-extrabold wrap-anywhere desk:text-[32px] desk:leading-10">
              {row.title}
            </h1>
          </header>
          {content.kind === "free" ? (
            <>
              <p className="text-body wrap-anywhere whitespace-pre-wrap">
                {content.body}
              </p>
              <dl className="desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-6">
                <InfoRow label="수강료" value={tuitionLabel(content)} />
              </dl>
            </>
          ) : (
            <StructuredDetail content={content} />
          )}
          {row.video_url && (
            <section className="space-y-3">
              <h2 className="text-title font-bold desk:text-[22px] desk:leading-[30px]">
                강의 영상
              </h2>
              <ClassVideoLink url={row.video_url} />
            </section>
          )}
        </div>
        <ClassInquiryDesk />
      </div>
    </div>
  );
}
