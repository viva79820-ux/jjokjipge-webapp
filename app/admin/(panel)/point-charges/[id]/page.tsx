import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { PointChargeRefund } from "@/components/admin/point-charge-refund";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  isPointChargeId,
  readPointChargeMemberName,
  readPointChargeOrder,
  readPointChargeRefunds,
} from "@/lib/admin/point-charge-refunds";
import { formatTime } from "@/lib/admin/reservation-rules";
import { formatWon } from "@/lib/products/rules";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ id: string }> };
const title = "포인트 충전 주문 상세";
const statuses = { pending: "입금 대기", paid: "입금 확인", cancelled: "취소" };

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<AdminPageSkeleton title={title} rows={5} />}>
      <Detail params={params} />
    </Suspense>
  );
}

function BackLink() {
  return (
    <Button href="/admin/point-charges" variant="secondary">
      충전 주문 목록으로
    </Button>
  );
}

function OrderReadError() {
  return (
    <div className="space-y-4">
      <BackLink />
      <h1 className="text-title font-bold">{title}</h1>
      <p role="alert" className="text-label text-error">
        충전 주문을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.
      </p>
    </div>
  );
}

async function Detail({ params }: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { id } = await params;
  if (!isPointChargeId(id)) notFound();

  let db;
  try {
    db = createAdminClient();
  } catch {
    return <OrderReadError />;
  }
  const result = await readPointChargeOrder(db, id);
  if (result.kind === "unavailable") return <OrderReadError />;
  const { order } = result;
  if (!order) notFound();

  const [member, refunds] = await Promise.all([
    readPointChargeMemberName(db, order.user_id),
    readPointChargeRefunds(db, order),
  ]);
  const fields = [
    { label: "회원 이름", value: member.name, error: !member.ok },
    { label: "입금자명", value: order.depositor_name },
    { label: "충전 금액", value: formatWon(order.amount) },
    {
      label: "보너스",
      value: `${order.bonus_points.toLocaleString("ko-KR")}포인트`,
    },
    { label: "입금 확인 시각 (한국)", value: formatTime(order.paid_at) },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <BackLink />
      <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
        {title}
      </h1>
      <div className="grid min-w-0 items-start gap-4 desk:grid-cols-12 desk:gap-6">
        <section
          aria-label="충전 주문 정보"
          className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:col-span-8"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="wrap-anywhere text-subtitle font-bold">
              {order.order_no}
            </h2>
            <Badge>{statuses[order.payment_status]}</Badge>
          </div>
          <dl className="grid gap-3 @3xl/app:grid-cols-2">
            {fields.map(({ label, value, error }) => (
              <div key={label} className="min-w-0">
                <dt className="text-label text-muted">{label}</dt>
                <dd
                  className={`mt-1 wrap-anywhere whitespace-pre-wrap ${error ? "text-error" : ""}`}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        {refunds.kind !== "closed" && (
          <div className="min-w-0 desk:col-span-4">
            <PointChargeRefund
              key={order.id}
              orderId={order.id}
              orderNo={order.order_no}
              initialState={refunds}
            />
          </div>
        )}
      </div>
    </div>
  );
}
