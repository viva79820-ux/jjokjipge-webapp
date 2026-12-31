import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { formatPointSetting } from "@/lib/admin/point-settings";
import { isPointsEnabled } from "@/lib/points/feature";
import { loadPointSettings } from "./data";
import { PointSettingsForm } from "./form";

const title = "포인트 설정";
const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  dateStyle: "medium",
  timeStyle: "short",
});

export default function Page() {
  return (
    <Suspense fallback={<AdminPageSkeleton title={title} heading="display" />}>
      <PointSettingsBody />
    </Suspense>
  );
}

async function PointSettingsBody() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const view = await loadPointSettings();
  if (view.status === "denied") return <AdminAccessDenied />;
  const enabled = isPointsEnabled();

  return (
    <div className="min-w-0 space-y-7">
      <header className="space-y-3">
        <h1 className="text-display font-extrabold">{title}</h1>
        <p className="rounded-card border border-border bg-brand-soft p-3 text-body font-semibold text-brand-deep">
          {enabled
            ? "포인트 충전을 열기 전입니다. 가입·후기 포인트는 충전을 여는 날까지 0으로 두세요."
            : "포인트 기능이 꺼져 있어 값을 바꿀 수 없습니다. 기능을 켠 뒤 설정해 주세요."}
        </p>
        <p className="text-body text-muted">
          바꾼 값은 저장한 뒤에 주는 포인트부터 적용됩니다.
        </p>
      </header>

      {view.status !== "ready" ? (
        <p
          role="alert"
          className="rounded-card border border-border bg-surface p-4 text-body text-error"
        >
          포인트 설정 또는 변경 기록을 불러오지 못했습니다. 저장할 수 없습니다.
          새로고침해 주세요.
        </p>
      ) : (
        <>
          <PointSettingsForm initial={view.settings} enabled={enabled} />
          <section
            aria-labelledby="point-setting-history"
            className="space-y-3 rounded-card border border-border bg-surface p-4"
          >
            <div className="space-y-1">
              <h2 id="point-setting-history" className="text-title font-bold">
                최근 변경 기록
              </h2>
              <p className="text-caption text-muted">
                최근 20개까지 표시합니다. 시각은 한국 시간입니다.
              </p>
            </div>
            {view.changes.length === 0 ? (
              <p className="text-body text-muted">아직 변경 기록이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-border">
                {view.changes.map(
                  ({ id, field, previous, next, changedAt, adminName }) => (
                    <li
                      key={id}
                      className="grid gap-x-4 gap-y-1 py-3 last:pb-0 desk:grid-cols-2"
                    >
                      <p className="text-label font-bold">{field.label}</p>
                      <p className="text-body desk:row-start-2">
                        {formatPointSetting(field, previous)} →{" "}
                        {formatPointSetting(field, next)}
                      </p>
                      <p className="text-caption break-words text-muted desk:row-span-2 desk:self-center desk:text-right">
                        <time dateTime={changedAt}>
                          {seoulTime.format(new Date(changedAt))}
                        </time>
                        {" · "}
                        {adminName}
                      </p>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
