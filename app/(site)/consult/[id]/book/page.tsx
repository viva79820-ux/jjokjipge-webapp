import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Store } from "lucide-react";
import { getCounselor } from "@/lib/data/counselors";
import { counselorHeading } from "@/lib/counselors/rules";
import { getMember } from "@/lib/member-auth/session";
import { getAvailabilityCalendar } from "@/lib/reservations/availability";
import { formatPhone } from "@/lib/reservations/rules";
import { BookingForm } from "@/components/booking/booking-form";
import { CounselorPhoto } from "@/components/counselor/photo";
import { Badge } from "@/components/ui/badge";

const pcWideFrame =
  "desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10!";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    product?: string | string[];
    date?: string | string[];
  }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const counselor = await getCounselor((await params).id);
  if (!counselor) notFound();
  return {
    title: `${counselorHeading(counselor.name)} 예약 | ${siteConfig.name}`,
  };
}

function BookingPending() {
  return (
    <div
      data-pc-wide
      className={`min-w-0 px-4 pt-3 @3xl/app:px-6 ${pcWideFrame}`}
    >
      <h1 className="text-xl font-bold">전화상담 예약</h1>
      <p role="status" className="mt-3 text-body text-muted">
        예약 가능 시간을 확인하고 있어요.
      </p>
    </div>
  );
}

export default function BookingPage(props: Props) {
  return (
    <Suspense fallback={<BookingPending />}>
      <BookingContent {...props} />
    </Suspense>
  );
}

async function BookingContent({ params, searchParams }: Props) {
  const counselor = await getCounselor((await params).id);
  if (!counselor) notFound();
  const query = await searchParams;
  const product =
    counselor.products.find((item) => item.id === query.product) ||
    counselor.products[0];
  if (!product)
    return (
      <div data-pc-wide className={`px-4 pt-6 @3xl/app:px-6 ${pcWideFrame}`}>
        <h1 className="text-xl font-bold">전화상담 예약</h1>
        <p className="mt-3 wrap-anywhere text-base font-bold">
          {counselorHeading(counselor.name)}
        </p>
        <p className="mt-3 text-muted">
          지금은 예약 가능한 상담 상품이 없어요.
        </p>
        <Link
          className="inline-flex min-h-11 items-center text-brand"
          href={`/consult/${counselor.id}`}
        >
          상담사 정보
        </Link>
      </div>
    );
  await connection();
  // connection() 뒤의 요청 시각이다. 상품마다 다시 읽지 않는다.
  // eslint-disable-next-line react-hooks/purity -- request time is fixed above
  const nowMs = Date.now();
  const [member, calendarEntries] = await Promise.all([
    getMember(),
    Promise.all(
      counselor.products.map(
        async (item) =>
          [
            item.id,
            await getAvailabilityCalendar(counselor.id, item.id, nowMs),
          ] as const,
      ),
    ),
  ]);
  const calendars = Object.fromEntries(calendarEntries);
  const calendar = calendars[product.id];
  const selected =
    calendar.find(
      (day) =>
        day.date === query.date && day.slots.some((slot) => slot.available),
    ) ||
    calendar.find((day) => day.slots.some((slot) => slot.available)) ||
    calendar[0];
  if (!selected)
    return (
      <div data-pc-wide className={`px-4 py-6 @3xl/app:px-6 ${pcWideFrame}`}>
        <h1 className="text-xl font-bold">전화상담 예약</h1>
        <p className="mt-3 wrap-anywhere text-base font-bold">
          {counselorHeading(counselor.name)}
        </p>
        <p className="mt-3 text-muted">
          지금은 예약 가능한 상담 상품이 없어요.
        </p>
      </div>
    );
  const heading = counselorHeading(counselor.name);
  return (
    <div
      data-pc-wide
      className={`min-w-0 space-y-7 px-4 pt-3 @3xl/app:space-y-9 @3xl/app:px-6 ${pcWideFrame} desk:space-y-5! desk:pt-10! desk:pb-16`}
    >
      <header className="min-w-0">
        <Link
          href={`/consult/${counselor.id}`}
          className="inline-flex min-h-11 items-center text-sm text-muted desk:hidden!"
        >
          <ChevronLeft size={18} aria-hidden="true" />
          상담사 정보
        </Link>
        <nav
          aria-label="현재 위치"
          className="hidden text-sm text-muted desk:block"
        >
          <Link href="/consult" className="cursor-pointer text-muted">
            전화상담
          </Link>
          {" › "}
          <Link
            href={`/consult/${counselor.id}`}
            className="cursor-pointer text-muted"
          >
            {heading}
          </Link>
          {" › "}
          <span className="font-semibold text-foreground">예약</span>
        </nav>
        <div className="hidden desk:mt-5 desk:flex desk:items-center desk:gap-4">
          <CounselorPhoto
            src={counselor.imageUrl}
            alt=""
            sizes="56px"
            className="size-14 shrink-0 rounded-full"
            imageClassName="object-cover object-top"
          />
          <div className="min-w-0">
            <h1 className="text-[32px] leading-[40px] font-extrabold">
              전화상담 예약
            </h1>
            <p className="wrap-anywhere text-base text-muted">{heading}</p>
          </div>
        </div>
        <h1 className="mt-2 text-xl font-bold desk:hidden">전화상담 예약</h1>
        <p className="mt-3 wrap-anywhere text-base font-bold desk:hidden">
          {heading}
        </p>
        {counselor.storeName.trim() && (
          <Badge icon={Store} className="mt-2 px-3 desk:hidden!">
            {counselor.storeName} 상담사
          </Badge>
        )}
      </header>
      <BookingForm
        counselorSlug={counselor.id}
        counselorName={heading}
        products={counselor.products}
        calendars={calendars}
        initialProductId={product.id}
        initialDate={selected.date}
        initialContact={
          member
            ? {
                name: member.name ?? "",
                phone: formatPhone(member.phone ?? ""),
                email: member.email,
              }
            : undefined
        }
      />
    </div>
  );
}
