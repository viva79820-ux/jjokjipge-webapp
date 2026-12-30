import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { SajuOrderControls } from "@/components/admin/saju-order-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/admin/reservation-rules";
import {
  getSajuOrderDetail,
  getSajuReport,
  sajuBankTransferFields,
} from "@/lib/admin/saju-orders";
import {
  isSajuKcpPaymentMethod,
  readBirthInput,
  readChart,
  readSajuReport,
  safeSajuOrderReturn,
  sajuGenderLabels,
  sajuLabel,
  sajuPaymentMethodLabels,
  sajuReportStatusLabels,
  type SajuOrderSearch,
} from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<SajuOrderSearch>;
};

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="AI 사주 주문 상세" rows={5} />}
    >
      <Detail {...props} />
    </Suspense>
  );
}

async function Detail({ params, searchParams }: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { id } = await params;
  const row = await getSajuOrderDetail(id);
  if (!row) notFound();
  const storedReport = await getSajuReport(row.id);
  const report = storedReport ? readSajuReport(storedReport) : null;
  const back = safeSajuOrderReturn((await searchParams).returnTo);
  const birth = readBirthInput(row.birth_input);
  const chart = readChart(row.chart);
  const purged =
    row.personal_purged_at != null ||
    (row.birth_input == null && row.chart == null);
  const purgedNotice = `개인정보 파기됨 · ${formatTime(row.personal_purged_at)}`;
  const pendingDeposit =
    row.payment_status === "pending" && row.payment_method === "bank_transfer";
  const controls = (
    <SajuOrderControls
      key="payment-controls"
      id={row.id}
      version={row.updated_at}
      paymentStatus={row.payment_status}
      paymentMethod={row.payment_method}
      hasKcpTno={Boolean(row.kcp_tno)}
      kcpApprovalStarted={row.kcp_approval_started_at !== null}
      reportStatus={row.report_status}
      orderNo={row.order_no}
      amount={row.amount}
      depositorName={row.depositor_name}
      depositDueAt={row.deposit_due_at}
      paymentLabel={row.paymentStatusLabel}
    />
  );
  const paymentFields =
    row.payment_method === "bank_transfer"
      ? sajuBankTransferFields(row)
      : [
          ...(isSajuKcpPaymentMethod(row.payment_method)
            ? [
                ["KCP 거래번호", row.kcp_tno ?? "없음"],
                ["상점 주문번호", row.payment_id ?? "없음"],
              ]
            : row.payment_method === "points"
              ? []
              : [["결제 번호", row.payment_id ?? "없음"]]),
          ["결제 시각", formatTime(row.paid_at)],
        ];
  const groups = [
    {
      title: "주문",
      fields: [
        ["주문 ID", row.id],
        ["주문번호", row.order_no],
        ["주문 시각", formatTime(row.created_at)],
        ["수정 시각", formatTime(row.updated_at)],
        ["상품 ID", row.product_id],
        ["상품명", row.product_name],
        [
          "대상 연도",
          row.target_year === null ? "없음" : String(row.target_year),
        ],
        [
          "금액",
          row.payment_method === "points"
            ? `${row.amount.toLocaleString("ko-KR")}포인트`
            : formatWon(row.amount),
        ],
      ],
    },
    {
      title: "고객",
      fields: [
        ["이름", row.customer_name],
        ["연락처", row.customer_phone],
        [
          "성별",
          row.gender ? sajuLabel(sajuGenderLabels, row.gender) : "알 수 없음",
        ],
        ["회원 구분", row.user_id ? "회원" : "비회원"],
      ],
    },
    {
      title: "생년월일 입력",
      fields: purged
        ? [["상태", purgedNotice]]
        : birth
          ? [
              ["달력", birth.calendar],
              ["날짜", birth.date],
              ["윤달", birth.leapMonth],
              ["시간", birth.time],
            ]
          : [["입력", "생년월일 입력을 읽지 못했습니다."]],
    },
    {
      title: "명식",
      fields: purged
        ? [["상태", purgedNotice]]
        : chart
          ? [
              ["연주", chart.year],
              ["월주", chart.month],
              ["일주", chart.day],
              ["시주", chart.hour],
              ["오행", chart.elements],
              ["명식 버전", row.chart_version ?? "없음"],
            ]
          : [
              ["명식", "명식을 읽지 못했습니다."],
              ["명식 버전", row.chart_version ?? "없음"],
            ],
    },
    {
      title: "결제",
      fields: [
        ["결제 방식", sajuLabel(sajuPaymentMethodLabels, row.payment_method)],
        ["결제 상태", row.paymentStatusLabel],
        ...paymentFields,
        ["열람 기한", formatTime(row.expires_at)],
      ],
    },
    {
      title: "결과지",
      fields: report
        ? [
            [
              "결과지 상태",
              sajuLabel(sajuReportStatusLabels, row.report_status),
            ],
            ["생성 시각", formatTime(report.createdAt)],
            ["제공·모델", `${report.provider} · ${report.model}`],
            [
              "토큰",
              `입력 ${report.inputTokens} / 출력 ${report.outputTokens}`,
            ],
            ["비용", report.cost],
            ["프롬프트 버전", report.promptVersion],
            ["제목", report.title],
            ["요약", report.summary],
          ]
        : [
            [
              "결과지 상태",
              sajuLabel(sajuReportStatusLabels, row.report_status),
            ],
            [
              "결과지",
              storedReport ? "결과지를 읽지 못했습니다." : "아직 없음",
            ],
          ],
    },
    {
      title: "동의",
      fields: [
        ["동의 시각", formatTime(row.consent_at)],
        ["동의 버전", row.consent_version],
      ],
    },
  ];
  const backLink = (
    <Button href={back} variant="secondary" className="desk:self-start">
      AI 사주 주문 목록으로
    </Button>
  );
  const split =
    "space-y-4 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!";
  const main =
    "space-y-4 desk:col-span-8 desk:col-start-1 desk:row-start-1 desk:flex desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0!";
  const aside =
    "space-y-4 desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9 desk:row-start-1 desk:flex desk:h-fit desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0! desk:self-start";
  const summary = (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="break-all text-subtitle font-bold">{row.order_no}</p>
        <Badge>{row.paymentStatusLabel}</Badge>
        <Badge>{sajuLabel(sajuReportStatusLabels, row.report_status)}</Badge>
      </div>
      <p className="text-sm text-muted">
        모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다.
      </p>
      <div className="grid gap-3 @3xl/app:grid-cols-2">
        {groups.map((group) => (
          <section
            key={group.title}
            aria-label={group.title}
            className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
          >
            <h2 className="mb-3 text-subtitle font-bold">{group.title}</h2>
            <dl className="space-y-3">
              {group.fields.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="mt-1 wrap-anywhere whitespace-pre-wrap">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </>
  );
  if (pendingDeposit) {
    return (
      <div className={split}>
        <div data-admin-desk-main className={`${main} mb-0`}>
          <h1 className="text-title font-bold desk:order-2 desk:text-[28px] desk:leading-9 desk:font-extrabold">
            AI 사주 주문 상세
          </h1>
          <div className="space-y-4 desk:hidden">{controls}</div>
          <div className="desk:order-1">{backLink}</div>
          <div className="space-y-4 desk:order-3 desk:flex desk:flex-col desk:gap-4 desk:space-y-0!">
            {summary}
          </div>
        </div>
        <div data-admin-desk-aside className={`hidden ${aside}`}>
          {controls}
        </div>
      </div>
    );
  }
  return (
    <div className={split}>
      <div data-admin-desk-main className={main}>
        {backLink}
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          AI 사주 주문 상세
        </h1>
        {summary}
      </div>
      <div data-admin-desk-aside className={aside}>
        {controls}
      </div>
    </div>
  );
}
