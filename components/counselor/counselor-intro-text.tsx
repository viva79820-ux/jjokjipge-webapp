"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

type Segment =
  | { kind: "heading"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string };

const lineLimit = 8;

function introSegments(description: string): Segment[] {
  const paragraphs = description
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split(/\n[ \t]*\n/);
  const segments: Segment[] = [];
  for (const paragraph of paragraphs) {
    const lines = paragraph.split("\n");
    let start = 0;
    let end = lines.length;
    while (start < end && lines[start].trim() === "") start += 1;
    while (end > start && lines[end - 1].trim() === "") end -= 1;
    const body = lines.slice(start, end);
    if (!body.length) continue;
    let index = 0;
    if (body[0].startsWith("◆ ")) {
      const title = body[0].slice(2).trim();
      if (title) segments.push({ kind: "heading", text: title });
      index = 1;
    }
    let paragraphLines: string[] = [];
    const flushParagraph = () => {
      if (!paragraphLines.length) return;
      segments.push({ kind: "paragraph", text: paragraphLines.join("\n") });
      paragraphLines = [];
    };
    while (index < body.length) {
      if (body[index].startsWith("- ")) {
        flushParagraph();
        const items: string[] = [];
        while (index < body.length && body[index].startsWith("- ")) {
          items.push(body[index].slice(2));
          index += 1;
        }
        segments.push({ kind: "list", items });
        continue;
      }
      paragraphLines.push(body[index]);
      index += 1;
    }
    flushParagraph();
  }
  return segments;
}

export function CounselorIntroText({ description }: { description: string }) {
  const segments = introSegments(description);
  const contentId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const userToggled = useRef(false);
  const scrollOnCollapse = useRef(false);
  const [open, setOpen] = useState(true);
  const [overflows, setOverflows] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  const collapsed = overflows && !open;

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const probe = probeRef.current;
    if (!body || !probe) return;
    userToggled.current = false;
    let measuring = false;
    const measure = () => {
      if (measuring) return;
      measuring = true;
      const previousMax = body.style.maxHeight;
      const previousOverflow = body.style.overflow;
      body.style.maxHeight = "none";
      body.style.overflow = "visible";
      const fullHeight = body.scrollHeight;
      const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight);
      body.style.maxHeight = previousMax;
      body.style.overflow = previousOverflow;
      measuring = false;
      const nextLimit =
        (Number.isFinite(lineHeight) ? lineHeight : 22) * lineLimit;
      const tooTall = fullHeight > nextLimit + 1;
      setLimit((current) => (current === nextLimit ? current : nextLimit));
      setOverflows(tooTall);
      if (!tooTall) {
        setOpen(true);
        return;
      }
      if (!userToggled.current) setOpen(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [description]);

  useLayoutEffect(() => {
    if (!scrollOnCollapse.current || open) return;
    scrollOnCollapse.current = false;
    const heading = rootRef.current?.closest("section")?.querySelector("h2");
    heading?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [open]);

  if (!segments.length) return null;

  return (
    <div ref={rootRef} className="min-w-0">
      <div className="relative min-w-0">
        <div
          id={contentId}
          ref={bodyRef}
          className={`relative flex min-w-0 flex-col gap-3 text-body desk:text-base desk:leading-[26px] ${collapsed ? "overflow-hidden" : ""}`}
          style={collapsed && limit ? { maxHeight: limit } : undefined}
        >
          <span
            ref={probeRef}
            aria-hidden="true"
            className="invisible absolute text-body desk:text-base desk:leading-[26px]"
          >
            가
          </span>
          {segments.map((segment, index) => {
            if (segment.kind === "heading") {
              return (
                <h3
                  key={`heading-${index}`}
                  className="text-subtitle font-bold wrap-anywhere desk:text-base desk:leading-[26px]"
                >
                  {segment.text}
                </h3>
              );
            }
            if (segment.kind === "list") {
              return (
                <ul
                  key={`list-${index}`}
                  className="flex list-none flex-col gap-2.5 p-0"
                >
                  {segment.items.map((item, itemIndex) => (
                    <li
                      key={`${itemIndex}-${item}`}
                      className="flex min-w-0 items-start gap-2 text-body desk:text-base desk:leading-[26px]"
                    >
                      <Check
                        size={18}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-brand"
                      />
                      <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              );
            }
            return (
              <p
                key={`paragraph-${index}`}
                className="text-body wrap-anywhere whitespace-pre-wrap desk:text-base desk:leading-[26px]"
              >
                {segment.text}
              </p>
            );
          })}
        </div>
        {collapsed ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 desk:hidden"
              style={{
                background:
                  "linear-gradient(to top, var(--color-background), transparent)",
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-14 desk:block"
              style={{
                background:
                  "linear-gradient(to top, var(--color-surface), transparent)",
              }}
            />
          </>
        ) : null}
      </div>
      {overflows ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => {
            if (open) {
              const heading = rootRef.current
                ?.closest("section")
                ?.querySelector("h2");
              const headerBottom =
                document
                  .querySelector("[data-counselor-header]")
                  ?.getBoundingClientRect().bottom ?? 0;
              scrollOnCollapse.current = Boolean(
                heading && heading.getBoundingClientRect().top < headerBottom,
              );
              userToggled.current = true;
              setOpen(false);
              return;
            }
            userToggled.current = true;
            setOpen(true);
          }}
          className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-1 text-label font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:mt-2 desk:h-10 desk:min-h-10 desk:rounded-full desk:border desk:border-border desk:bg-surface desk:px-5 desk:text-foreground"
        >
          {open ? "소개 접기" : "소개 더 보기"}
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`shrink-0 ${open ? "rotate-180" : ""}`}
          />
        </button>
      ) : null}
    </div>
  );
}
