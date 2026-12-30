import { StatusBadge } from "@/components/booking-lookup/status-badge";
import { Button } from "@/components/ui/button";
import { counselorHeading } from "@/lib/counselors/rules";
import type { MemberReservation } from "@/lib/member-auth/reservations";
import { canWriteReview } from "@/lib/reviews/member-rules";
import { formatSchedule } from "@/lib/reservations/lookup/display";

export function ReservationHistory({
  reservations,
  reviewedReservationIds,
  reviewsReady,
}: {
  reservations: MemberReservation[];
  reviewedReservationIds: ReadonlySet<string>;
  reviewsReady: boolean;
}) {
  return (
    <section
      id="member-reservations"
      aria-labelledby="member-reservations-title"
      className="mt-7 scroll-mt-site-header desk:order-1 desk:col-span-2 desk:mt-0 desk:min-w-0 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6"
    >
      <h2 id="member-reservations-title" className="text-title font-bold">
        예약·상담 내역
      </h2>
      {reservations.length === 0 ? (
        <p className="mt-3 rounded-card border border-border bg-surface p-3 text-body text-muted @3xl/app:p-4 desk:border-0 desk:bg-transparent desk:p-0">
          회원 계정으로 예약한 내역이 없어요.
        </p>
      ) : (
        <>
          <ol className="mt-3 space-y-3 desk:hidden">
            {reservations.map((reservation) => {
              const schedule = formatSchedule(
                reservation.starts_at,
                reservation.ends_at,
              );
              return (
                <li
                  key={reservation.id}
                  className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
                >
                  <article>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusBadge
                        status={reservation.status}
                        cancelReason={reservation.cancel_reason}
                        paymentMethod={reservation.payment_method}
                      />
                      {reviewsReady &&
                      canWriteReview(reservation, reviewedReservationIds) ? (
                        <Button href={`/mypage/reviews/new/${reservation.id}`}>
                          후기 쓰기
                        </Button>
                      ) : null}
                      <span className="ml-auto text-caption text-muted break-all">
                        {reservation.reservation_no}
                      </span>
                    </div>
                    <dl className="mt-4 space-y-3 text-body">
                      <div className="min-w-0">
                        <dt className="text-caption text-muted">상담사</dt>
                        <dd className="mt-1 font-semibold wrap-anywhere">
                          {reservation.counselors
                            ? counselorHeading(reservation.counselors.name)
                            : "상담사 정보 없음"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-muted">상담 상품</dt>
                        <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">
                          {reservation.product_name}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-muted">상담 일시</dt>
                        <dd className="mt-1 wrap-anywhere">
                          <time dateTime={reservation.starts_at}>
                            {schedule.date} {schedule.startTime}
                          </time>
                          {" ~ "}
                          <time dateTime={reservation.ends_at}>
                            {schedule.endTime}
                          </time>
                        </dd>
                      </div>
                    </dl>
                  </article>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 hidden overflow-x-auto desk:block">
            <table className="w-full border-collapse text-left text-body">
              <thead>
                <tr className="border-b border-border text-label text-muted">
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    예약번호
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    상태
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    상담 일시
                  </th>
                  <th scope="col" className="pb-2 pr-3 font-medium">
                    상담사 · 상품
                  </th>
                  <th scope="col" className="pb-2 font-medium">
                    <span className="sr-only">후기</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((reservation) => {
                  const schedule = formatSchedule(
                    reservation.starts_at,
                    reservation.ends_at,
                  );
                  const counselor = reservation.counselors
                    ? counselorHeading(reservation.counselors.name)
                    : "상담사 정보 없음";
                  return (
                    <tr key={reservation.id} className="border-b border-border">
                      <td className="py-3 pr-3 font-semibold whitespace-nowrap">
                        {reservation.reservation_no}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <StatusBadge
                          status={reservation.status}
                          cancelReason={reservation.cancel_reason}
                          paymentMethod={reservation.payment_method}
                        />
                      </td>
                      <td className="py-3 pr-3 break-keep">
                        <time dateTime={reservation.starts_at}>
                          {schedule.date} {schedule.startTime}
                        </time>
                        {" ~ "}
                        <time dateTime={reservation.ends_at}>
                          {schedule.endTime}
                        </time>
                      </td>
                      <td className="py-3 pr-3 break-keep">
                        {counselor} · {reservation.product_name}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {reviewsReady &&
                        canWriteReview(reservation, reviewedReservationIds) ? (
                          <Button
                            href={`/mypage/reviews/new/${reservation.id}`}
                            className="whitespace-nowrap"
                          >
                            후기 쓰기
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
