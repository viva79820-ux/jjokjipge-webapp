import { Fragment, type ReactNode } from "react";
import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/admin/reservation-rules";
import {
  isSajuKcpPaymentMethod,
  sajuPaymentMethodLabels,
} from "@/lib/admin/saju-order-rules";
import {
  canReflectSajuChatFullRefund,
  getSajuChatOrder,
  getSajuChatPassList,
  getSajuChatPendingDeposits,
  getSajuChatThreadSummary,
  parseSajuChatFilters,
  SAJU_CHAT_PAGE_SIZE,
  sajuChatAvailabilityLabels,
  sajuChatListUrl,
  sajuChatPaymentStatusLabel,
  sajuChatPaymentStatusLabels,
  sajuChatStatusFilters,
  type SajuChatFilters,
  type SajuChatOrderLookup,
  type SajuChatPassSummary,
  type SajuChatSearch,
  type SajuChatThreadCharacterSummary,
} from "@/lib/admin/saju-chat";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { formatWon } from "@/lib/products/rules";
import { BankRefundForm } from "./bank-refund-form";
import { DepositForm } from "./deposit-form";
import { SajuChatPartialRefundForm } from "./partial-refund-form";
import { PointRefundForm } from "./point-refund-form";
import { SajuChatRefundForm } from "./refund-form";

const description =
  "상담권은 최근 결제한 순이고, 결제 시각이 없으면 만든 순입니다. 날짜와 시각은 한국 시간입니다.";

export default function AdminSajuChatPage({
  searchParams,
}: {
  searchParams: Promise<SajuChatSearch>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="AI 대화" description={description} filter />
      }
    >
      <SajuChat searchParams={searchParams} />
    </Suspense>
  );
}

async function SajuChat({
  searchParams,
}: {
  searchParams: Promise<SajuChatSearch>;
}) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { order, depositPage, ...listSearch } = await searchParams;
  const filters = parseSajuChatFilters(listSearch);
  const depositFilters = parseSajuChatFilters({ page: depositPage });
  if (!filters || !depositFilters) return <InvalidFilters />;
  if (order !== undefined) {
    const result = await getSajuChatOrder(order);
    if (!result) return <AdminAccessDenied />;
    return (
      <div className="min-w-0 space-y-4">
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          AI 대화
        </h1>
        <OrderLookup filters={filters} result={result} />
        <Button href={sajuChatListUrl(filters)} variant="secondary">
          상담권 목록으로
        </Button>
      </div>
    );
  }

  const [passes, deposits, summary, names] = await Promise.all([
    getSajuChatPassList(filters),
    getSajuChatPendingDeposits(depositFilters.page),
    getSajuChatThreadSummary(),
    getSajuCharacterNames(),
  ]);
  if (!passes || !deposits || !summary) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(passes.count / SAJU_CHAT_PAGE_SIZE));
  if (filters.page > pages) return <InvalidFilters />;
  const listUrl = sajuChatListUrl(filters);
  return (
    <div className="min-w-0 space-y-7">
      <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
        AI 대화
      </h1>
      <OrderLookup filters={filters} />
      <PendingDeposits
        deposits={deposits}
        page={depositFilters.page}
        listUrl={listUrl}
      />
      <div className="space-y-4">
        <h2 className="text-title font-bold">상담권</h2>
        <p className="text-sm text-muted">{description}</p>
        <form
          key={listUrl}
          action="/admin/saju-chat"
          className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end desk:grid! desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,16rem)_max-content_max-content]!"
        >
          <label className="min-w-0 flex-1 space-y-1 text-sm desk:text-caption desk:font-bold">
            결제 상태
            <select
              name="status"
              defaultValue={filters.status}
              className="min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal"
            >
              <option value="">전체</option>
              {sajuChatStatusFilters.map((value) => (
                <option key={value} value={value}>
                  {sajuChatPaymentStatusLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2 desk:contents">
            <Button type="submit">필터 적용</Button>
            <Button href="/admin/saju-chat" variant="secondary">
              필터 초기화
            </Button>
          </div>
        </form>
        <p className="text-sm text-muted">
          총 {passes.count}건 · 페이지당 {SAJU_CHAT_PAGE_SIZE}건
        </p>
        <PassCards rows={passes.data} filters={filters} />
        <nav
          aria-label="AI 대화 상담권 목록 페이지"
          className="flex flex-wrap items-center justify-center gap-3"
        >
          {filters.page > 1 && (
            <Button
              variant="secondary"
              href={sajuChatListUrl(filters, filters.page - 1)}
            >
              이전
            </Button>
          )}
          <span>
            {filters.page} / {pages}
          </span>
          {filters.page < pages && (
            <Button
              variant="secondary"
              href={sajuChatListUrl(filters, filters.page + 1)}
            >
              다음
            </Button>
          )}
        </nav>
      </div>
      <section className="min-w-0 space-y-3">
        <h2 className="text-title font-bold">대화방 요약</h2>
        <p className="text-sm text-muted">
          캐릭터별 대화방 수입니다. 최근 7일은 지금으로부터 7일 안에 마지막으로
          이용한 대화방입니다. 대화 내용과 개별 대화방의 사주·생년월일은 보여
          주지 않습니다.
        </p>
        <ul className="grid gap-3">
          {summary.characters.map((row) => (
            <CharacterSummary
              key={row.characterKey}
              row={row}
              name={names[row.characterKey]}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function OrderLookup({
  filters,
  result,
}: {
  filters: SajuChatFilters;
  result?: SajuChatOrderLookup;
}) {
  const query = result && result.status !== "invalid" ? result.query : "";
  const order = result?.status === "found" ? result.order : null;
  const partialRefund =
    result?.status === "found" ? result.partialRefund : null;
  const legacyPortoneTest = order?.payment_method === "portone_test";
  const cardPaymentMethod =
    order && isSajuKcpPaymentMethod(order.payment_method)
      ? order.payment_method
      : null;
  const pointRefund = order?.payment_method === "points" && partialRefund;
  const passStatus = order?.saju_chat_passes
    ? ([
        [
          "상담권 상태",
          sajuChatPaymentStatusLabel(order.saju_chat_passes.payment_status),
        ],
      ] as [string, string][])
    : [];
  const cardFacts: [string, string][] =
    order && cardPaymentMethod
      ? [
          ["상점 주문번호", order.payment_id ?? "기록 없음"],
          ["KCP 거래번호", order.kcp_tno ?? "기록 없음"],
          ["결제 금액", orderAmount(order)],
          ["결제 상태", sajuChatPaymentStatusLabel(order.payment_status)],
          ...passStatus,
        ]
      : [];
  const hasActions = Boolean(
    (order?.payment_method === "bank_transfer" &&
      (order.payment_status === "pending" || partialRefund)) ||
    pointRefund ||
    (cardPaymentMethod && partialRefund) ||
    (order && canReflectSajuChatFullRefund(order)) ||
    (cardPaymentMethod && order?.payment_status === "refunded"),
  );
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-title font-bold">상담권 주문 조회</h2>
      <form
        key={query}
        action="/admin/saju-chat"
        className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end desk:grid! desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,1fr)_max-content]!"
      >
        {filters.status && (
          <input type="hidden" name="status" value={filters.status} />
        )}
        {filters.page > 1 && (
          <input type="hidden" name="page" value={filters.page} />
        )}
        <label className="min-w-0 flex-1 space-y-1 text-sm desk:text-caption desk:font-bold">
          주문 UUID, 상점 주문번호 또는 KCP 거래번호
          <input
            name="order"
            defaultValue={query}
            required
            autoCapitalize="none"
            spellCheck={false}
            className="block min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal"
          />
        </label>
        <Button type="submit" className="self-start @3xl/app:self-auto">
          주문 조회
        </Button>
      </form>
      {result?.status === "invalid" && (
        <p role="alert" className="text-sm text-error">
          주문 UUID, 상점 주문번호 또는 KCP 거래번호 전체를 입력해 주세요.
        </p>
      )}
      {result?.status === "not_found" && (
        <p className="text-sm text-muted">일치하는 상담권 주문이 없습니다.</p>
      )}
      {order && (
        <div
          className={
            hasActions
              ? "space-y-3 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!"
              : undefined
          }
        >
          <div
            data-admin-desk-main
            className={
              hasActions
                ? "min-w-0 desk:col-span-8 desk:col-start-1 desk:row-start-1"
                : "min-w-0"
            }
          >
            <OrderDetails order={order} />
            {legacyPortoneTest && (
              <p className="mt-3 text-sm text-muted">
                포트원 테스트 결제 · 실제 청구 없음 · 환불할 금액 없음
              </p>
            )}
          </div>
          {hasActions && (
            <div
              data-admin-desk-aside
              className="space-y-3 desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9 desk:row-start-1 desk:min-w-0 desk:self-start desk:space-y-0! desk:flex desk:h-fit desk:flex-col desk:gap-3"
            >
              {order.payment_method === "bank_transfer" &&
                order.payment_status === "pending" && (
                  <DepositForm key={order.id} order={order} />
                )}
              {order.payment_method === "bank_transfer" && partialRefund && (
                <BankRefundForm
                  key={partialRefund.refund?.id ?? order.id}
                  orderId={order.id}
                  paidAmount={order.amount}
                  details={partialRefund}
                />
              )}
              {pointRefund && (
                <PointRefundForm
                  key={pointRefund.refund?.id ?? order.id}
                  orderId={order.id}
                  paidAmount={order.amount}
                  details={pointRefund}
                />
              )}
              {cardPaymentMethod && partialRefund && (
                <SajuChatPartialRefundForm
                  key={`partial-${order.id}`}
                  orderId={order.id}
                  details={partialRefund}
                  facts={cardFacts}
                  paymentMethod={cardPaymentMethod}
                />
              )}
              {cardPaymentMethod && canReflectSajuChatFullRefund(order) && (
                <SajuChatRefundForm
                  key={order.id}
                  orderId={order.id}
                  facts={cardFacts}
                  paymentMethod={cardPaymentMethod}
                />
              )}
              {cardPaymentMethod && order.payment_status === "refunded" && (
                <p role="status" className="text-sm text-brand">
                  전액 환불을 반영했습니다.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

type ChatOrder = Extract<SajuChatOrderLookup, { status: "found" }>["order"];

function paymentMethodLabel(method: ChatOrder["payment_method"]) {
  if (method === "bank_transfer") return "무통장입금";
  if (method === "points") return "포인트";
  return sajuPaymentMethodLabels[method];
}

function orderAmount(order: ChatOrder) {
  if (order.payment_method === "points")
    return `${order.amount.toLocaleString("ko-KR")}포인트`;
  return order.currency === "KRW"
    ? formatWon(order.amount)
    : `${order.amount.toLocaleString("ko-KR")} ${order.currency}`;
}

function passAmount(row: SajuChatPassSummary) {
  if (row.paymentMethod === "points")
    return `${row.amount.toLocaleString("ko-KR")}포인트`;
  return formatWon(row.amount);
}

function OrderDetails({ order }: { order: ChatOrder }) {
  const pass = order.saju_chat_passes;
  return (
    <dl className="grid min-w-0 gap-2 rounded-card border border-border bg-surface p-3 text-sm @3xl/app:p-4">
      <Fact label="주문 UUID">{order.id}</Fact>
      <Fact label="결제 방법">{paymentMethodLabel(order.payment_method)}</Fact>
      {order.payment_method === "bank_transfer" ? (
        <>
          <Fact label="입금자명">{order.depositor_name}</Fact>
          <Fact label="입금 기한 (한국 시간)">
            {formatTime(order.deposit_due_at)}
          </Fact>
        </>
      ) : isSajuKcpPaymentMethod(order.payment_method) ? (
        <>
          <Fact label="상점 주문번호">{order.payment_id}</Fact>
          <Fact label="KCP 거래번호">{order.kcp_tno ?? "기록 없음"}</Fact>
        </>
      ) : order.payment_method !== "points" ? (
        <Fact label="포트원 결제 ID">{order.payment_id}</Fact>
      ) : null}
      <Fact label="결제 상태">
        <Badge>{sajuChatPaymentStatusLabel(order.payment_status)}</Badge>
      </Fact>
      <Fact label="금액">
        <span className="font-extrabold text-pink">{orderAmount(order)}</span>
      </Fact>
      <Fact label="승인 시각 (한국 시간)">{formatTime(order.paid_at)}</Fact>
      <Fact label="상담권 발급">
        <Badge>{pass ? "발급 완료" : "미발급"}</Badge>
      </Fact>
      {pass && (
        <>
          <Fact label="상담권 번호">{pass.id.slice(0, 8)}</Fact>
          <Fact label="상담권 상태">
            <Badge>{sajuChatPaymentStatusLabel(pass.payment_status)}</Badge>
          </Fact>
          <Fact label="사용/전체 질문">
            {pass.questions_used}/{pass.questions_total}
          </Fact>
        </>
      )}
    </dl>
  );
}

function PendingDeposits({
  deposits,
  page,
  listUrl,
}: {
  deposits: NonNullable<Awaited<ReturnType<typeof getSajuChatPendingDeposits>>>;
  page: number;
  listUrl: string;
}) {
  const pages = Math.max(1, Math.ceil(deposits.count / SAJU_CHAT_PAGE_SIZE));
  const pageUrl = (value: number) =>
    `${listUrl}${listUrl.includes("?") ? "&" : "?"}depositPage=${value}`;

  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-title font-bold">무통장 입금 대기 주문</h2>
      {!deposits.data.length && (
        <p className="text-label text-muted">
          이 페이지에 입금 대기 주문이 없습니다.
        </p>
      )}
      <ul className="grid gap-2 desk:hidden">
        {deposits.data.map((order) => (
          <li
            key={order.id}
            className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3"
          >
            <dl className="grid gap-1 text-label">
              <Fact label="주문 번호">{order.id.slice(0, 8)}</Fact>
              <Fact label="회원">{order.memberLabel}</Fact>
              <Fact label="입금자명">{order.depositor_name}</Fact>
              <Fact label="금액">{formatWon(order.amount)}</Fact>
              <Fact label="입금 기한 (한국 시간)">
                {formatTime(order.deposit_due_at)}
              </Fact>
              <Fact label="상태">
                <Badge>{order.overdue ? "입금 기한 지남" : "입금 대기"}</Badge>
              </Fact>
            </dl>
            <DepositForm
              order={{
                id: order.id,
                amount: order.amount,
                depositor_name: order.depositor_name,
                deposit_due_at: order.deposit_due_at,
              }}
            />
          </li>
        ))}
      </ul>
      {deposits.data.length > 0 && (
        <div
          data-admin-desk-list
          className="hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface"
        >
          <table className="w-full table-fixed border-collapse text-left text-caption desk:max-[1279px]:min-w-[1120px]">
            <caption className="sr-only">무통장 입금 대기 주문</caption>
            <thead>
              <tr className="bg-background font-bold text-muted">
                {[
                  "주문 번호",
                  "회원",
                  "입금자명",
                  "금액",
                  "입금 기한 (한국 시간)",
                  "상태",
                ].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {deposits.data.map((order) => (
                <Fragment key={order.id}>
                  <tr>
                    <td className="border-t border-border px-4 py-3.5 align-middle font-semibold">
                      {order.id.slice(0, 8)}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle break-words">
                      {order.memberLabel}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle break-words">
                      {order.depositor_name}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle font-bold whitespace-nowrap">
                      {formatWon(order.amount)}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle">
                      {formatTime(order.deposit_due_at)}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle">
                      <Badge>
                        {order.overdue ? "입금 기한 지남" : "입금 대기"}
                      </Badge>
                    </td>
                  </tr>
                  <tr>
                    <td
                      colSpan={6}
                      className="border-t border-border px-4 py-3.5"
                    >
                      <DepositForm
                        order={{
                          id: order.id,
                          amount: order.amount,
                          depositor_name: order.depositor_name,
                          deposit_due_at: order.deposit_due_at,
                        }}
                      />
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(pages > 1 || page > 1) && (
        <nav
          aria-label="입금 대기 주문 목록 페이지"
          className="flex flex-wrap items-center gap-2"
        >
          {page > 1 && (
            <Button
              href={pageUrl(Math.min(page - 1, pages))}
              variant="secondary"
            >
              이전
            </Button>
          )}
          {page < pages && (
            <Button href={pageUrl(page + 1)} variant="secondary">
              다음
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

function PassCards({
  rows,
  filters,
}: {
  rows: SajuChatPassSummary[];
  filters: SajuChatFilters;
}) {
  if (!rows.length)
    return (
      <p className="rounded-card border border-border bg-surface p-4 text-muted">
        조건에 맞는 상담권이 없습니다.
      </p>
    );
  return (
    <>
      <ul className="grid gap-2 @3xl/app:gap-3 desk:hidden">
        {rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
          >
            <dl className="grid gap-2 text-sm">
              <Fact label="상담권 번호">
                <span className="font-bold">{row.passNo}</span>
              </Fact>
              <Fact label="회원">{row.memberLabel}</Fact>
              <Fact label="금액">
                <span className="font-extrabold whitespace-nowrap text-pink">
                  {passAmount(row)}
                </span>
              </Fact>
              <div className="min-w-0">
                <dt className="text-muted">상태</dt>
                <dd className="mt-1">
                  <Badge>{sajuChatPaymentStatusLabel(row.paymentStatus)}</Badge>
                </dd>
              </div>
              <Fact label="사용/전체 질문">
                {row.questionsUsed}/{row.questionsTotal}
              </Fact>
              <Fact label="결제 시각">{formatTime(row.paidAt)}</Fact>
              <Fact label="만료 시각">{formatTime(row.expiresAt)}</Fact>
              <div className="min-w-0">
                <dt className="text-muted">남은 상태</dt>
                <dd className="mt-1">
                  <Badge>{sajuChatAvailabilityLabels[row.availability]}</Badge>
                </dd>
              </div>
              <Fact label="주문">
                {row.orderId ? (
                  <Button
                    href={sajuChatListUrl(filters, filters.page, row.orderId)}
                    variant="secondary"
                  >
                    연결 주문 열기
                  </Button>
                ) : (
                  "연결 주문 없음"
                )}
              </Fact>
            </dl>
          </li>
        ))}
      </ul>
      <div
        data-admin-desk-list
        className="hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface"
      >
        <table className="w-full table-fixed border-collapse text-left text-caption desk:max-[1279px]:min-w-[1120px]">
          <caption className="sr-only">상담권 목록</caption>
          <thead>
            <tr className="bg-background font-bold text-muted">
              {[
                "상담권 번호",
                "회원",
                "금액",
                "상태",
                "사용/전체 질문",
                "결제 시각",
                "만료 시각",
                "남은 상태",
                "주문",
              ].map((label) => (
                <th key={label} scope="col" className="px-4 py-3">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="border-t border-border px-4 py-3.5 align-middle font-bold">
                  {row.passNo}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle break-words">
                  {row.memberLabel}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle font-extrabold whitespace-nowrap text-pink">
                  {passAmount(row)}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  <Badge>{sajuChatPaymentStatusLabel(row.paymentStatus)}</Badge>
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  {row.questionsUsed}/{row.questionsTotal}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  {formatTime(row.paidAt)}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  {formatTime(row.expiresAt)}
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  <Badge>{sajuChatAvailabilityLabels[row.availability]}</Badge>
                </td>
                <td className="border-t border-border px-4 py-3.5 align-middle">
                  {row.orderId ? (
                    <Button
                      href={sajuChatListUrl(filters, filters.page, row.orderId)}
                      variant="secondary"
                      className="desk:px-3"
                    >
                      연결 주문 열기
                    </Button>
                  ) : (
                    "연결 주문 없음"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CharacterSummary({
  row,
  name,
}: {
  row: SajuChatThreadCharacterSummary;
  name: string;
}) {
  return (
    <li className="min-w-0 rounded-card border border-border bg-surface p-3">
      <h3 className="text-subtitle font-bold wrap-anywhere">{name}</h3>
      <dl className="mt-3 grid gap-2 text-sm">
        <Fact label="대화방 수">{row.threads}</Fact>
        <Fact label="회원 수">{row.members}</Fact>
        <Fact label="비회원 수">{row.guests}</Fact>
        <Fact label="무료 질문 쓴 방 수">{row.freeUsed}</Fact>
        <Fact label="최근 7일 이용 방 수">{row.recent}</Fact>
      </dl>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 wrap-anywhere">{children}</dd>
    </div>
  );
}

function InvalidFilters() {
  return (
    <div role="alert" className="space-y-3">
      <p className="text-error">
        필터 또는 페이지 값이 올바르지 않습니다. 결제 상태와 페이지를 확인해
        주세요.
      </p>
      <Button href="/admin/saju-chat" variant="secondary">
        필터 초기화
      </Button>
    </div>
  );
}
