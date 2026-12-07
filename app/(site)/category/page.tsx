import Link from "next/link";
import {
  ChevronRight,
  Headphones,
  History,
  Info,
  Megaphone,
} from "lucide-react";

export default function Page() {
  return (
    <div className="px-4 pt-6 @3xl/app:px-6 @3xl/app:pt-8">
      <h1 className="mb-4 text-lg font-bold">카테고리</h1>
      <Link
        href="/notices"
        className="mb-3 flex min-h-24 cursor-pointer items-center gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <Megaphone
          size={28}
          className="shrink-0 text-brand"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="font-bold">공지사항</p>
          <p className="mt-1 text-caption text-muted">
            매장 소식 · 운영시간 · 이용 안내
          </p>
        </div>
        <ChevronRight
          size={20}
          className="shrink-0 text-muted"
          aria-hidden="true"
        />
      </Link>
      <Link
        href="/support"
        className="mb-3 flex min-h-24 items-center gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <Headphones
          size={28}
          className="shrink-0 text-brand"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="font-bold">고객센터</p>
          <p className="mt-1 text-caption text-muted">
            자주 묻는 질문 · 1:1 문의 · 문의 조회
          </p>
        </div>
        <ChevronRight
          size={20}
          className="shrink-0 text-muted"
          aria-hidden="true"
        />
      </Link>
      <Link
        href="/about#intro"
        className="mb-3 flex min-h-24 cursor-pointer items-center gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <Info size={28} className="shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">쪽집게천사 소개</p>
          <p className="mt-1 text-caption text-muted">본문 · 사진 자리</p>
        </div>
        <ChevronRight
          size={20}
          className="shrink-0 text-muted"
          aria-hidden="true"
        />
      </Link>
      <Link
        href="/about#history"
        className="flex min-h-24 cursor-pointer items-center gap-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <History size={28} className="shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">연혁</p>
          <p className="mt-1 text-caption text-muted">연혁 자리</p>
        </div>
        <ChevronRight
          size={20}
          className="shrink-0 text-muted"
          aria-hidden="true"
        />
      </Link>
    </div>
  );
}
