import "server-only";

import type { OrderConsultResult } from "@/lib/admin/orders";

const calendarLabels = {
  solar: "양력",
  lunar: "음력",
  lunar_leap: "음력 윤달",
} as const;

const genderLabels = { female: "여성", male: "남성" } as const;

function formatBirthDate(birthDate: string, calendarLabel: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
    return `${birthDate} (${calendarLabel}) · 형식 확인 필요`;
  }
  return `${birthDate.replaceAll("-", ".")} (${calendarLabel})`;
}

export function OrderConsultInfo({ result }: { result: OrderConsultResult }) {
  const data = result.status === "success" ? result.data : null;
  return (
    <section
      aria-label="상담 정보"
      className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
    >
      <h2 className="mb-3 text-subtitle font-bold">상담 정보</h2>
      {data ? (
        <dl className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <dt className="text-sm text-muted">생년월일</dt>
            <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">
              {formatBirthDate(data.birth_date, calendarLabels[data.calendar])}
            </dd>
          </div>
          {[
            ["태어난 시각", data.birth_time?.slice(0, 5) ?? "모름"],
            ["성별", genderLabels[data.gender]],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-1">{value}</dd>
            </div>
          ))}
          <div className="col-span-2 min-w-0">
            <dt className="text-sm text-muted">궁금한 점</dt>
            <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">
              {data.question}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-muted">
          {result.status === "error"
            ? "상담 정보를 불러오지 못했습니다"
            : "상담 정보 없음"}
        </p>
      )}
    </section>
  );
}
