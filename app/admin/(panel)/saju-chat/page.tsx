import type { ReactNode } from "react";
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
  canReflectSajuChatFullRefund,
  getSajuChatOrder,
  getSajuChatPassList,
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
import { SajuChatPartialRefundForm } from "./partial-refund-form";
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
  const { order, ...listSearch } = await searchParams;
  const filters = parseSajuChatFilters(listSearch);
  if (!filters) return <InvalidFilters />;
  if (order !== undefined) {
    const result = await getSajuChatOrder(order);
    if (!result) return <AdminAccessDenied />;
    return (
      <div className="min-w-0 space-y-4">
        <h1 className="text-title font-bold">AI 대화</h1>
        <OrderLookup filters={filters} result={result} />
        <Button href={sajuChatListUrl(filters)} variant="secondary">
          상담권 목록으로
        </Button>
      </div>
    );
  }

  const passes = await getSajuChatPassList(filters);
  if (!passes) return <AdminAccessDenied />;
  const [summary, names] = await Promise.all([
    getSajuChatThreadSummary(),
    getSajuCharacterNames(),
  ]);
  if (!summary) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(passes.count / SAJU_CHAT_PAGE_SIZE));
  if (filters.page > pages) return <InvalidFilters />;
  const listUrl = sajuChatListUrl(filters);
  return (
    <div className="min-w-0 space-y-7">
      <h1 className="text-title font-bold">AI 대화</h1>
      <OrderLookup filters={filters} />
      <div className="space-y-4">
        <h2 className="text-title font-bold">상담권</h2>
        <p className="text-sm text-muted">{description}</p>
        <form
          key={listUrl}
          action="/admin/saju-chat"
          className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end"
        >
          <label className="min-w-0 flex-1 space-y-1 text-sm">
            결제 상태
            <select
              name="status"
              defaultValue={filters.status}
              className="min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3"
            >
              <option value="">전체</option>
              {sajuChatStatusFilters.map((value) => (
                <option key={value} value={value}>
                  {sajuChatPaymentStatusLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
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
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-title font-bold">상담권 주문 조회</h2>
      <form
        key={query}
        action="/admin/saju-chat"
        className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end"
      >
        {filters.status && (
          <input type="hidden" name="status" value={filters.status} />
        )}
        {filters.page > 1 && (
          <input type="hidden" name="page" value={filters.page} />
        )}
        <label className="min-w-0 flex-1 space-y-1 text-sm">
          주문 UUID 또는 포트원 결제 ID
          <input
            name="order"
            defaultValue={query}
            required
            autoCapitalize="none"
            spellCheck={false}
            className="block min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3"
          />
        </label>
        <Button type="submit" className="self-start @3xl/app:self-auto">
          주문 조회
        </Button>
      </form>
      {result?.status === "invalid" && (
        <p role="alert" className="text-sm text-error">
          주문 UUID 또는 포트원 결제 ID 전체를 입력해 주세요.
        </p>
      )}
      {result?.status === "not_found" && (
        <p className="text-sm text-muted">일치하는 상담권 주문이 없습니다.</p>
      )}
      {order && <OrderDetails order={order} />}
      {order && partialRefund && (
        <SajuChatPartialRefundForm
          key={`partial-${order.id}`}
          orderId={order.id}
          details={partialRefund}
        />
      )}
      {order && canReflectSajuChatFullRefund(order) && (
        <SajuChatRefundForm key={order.id} orderId={order.id} />
      )}
      {order?.payment_status === "refunded" && (
        <p role="status" className="text-sm text-brand">
          전액 환불을 반영했습니다.
        </p>
      )}
    </section>
  );
}

function OrderDetails({
  order,
}: {
  order: Extract<SajuChatOrderLookup, { status: "found" }>["order"];
}) {
  const pass = order.saju_chat_passes;
  return (
    <dl className="grid min-w-0 gap-2 rounded-card border border-border bg-surface p-3 text-sm @3xl/app:p-4">
      <Fact label="주문 UUID">{order.id}</Fact>
      <Fact label="포트원 결제 ID">{order.payment_id}</Fact>
      <Fact label="결제 상태">
        <Badge>{sajuChatPaymentStatusLabel(order.payment_status)}</Badge>
      </Fact>
      <Fact label="금액">
        <span className="font-extrabold text-pink">
          {order.currency === "KRW"
            ? formatWon(order.amount)
            : `${order.amount.toLocaleString("ko-KR")} ${order.currency}`}
        </span>
      </Fact>
      <Fact label="승인 시각 (한국 시간)">{formatTime(order.paid_at)}</Fact>
      <Fact label="상담권 발급">
        <Badge>{pass ? "발급 완료" : "미발급"}</Badge>
      </Fact>
      {pass && (
        <>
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
    <ul className="grid gap-2 @3xl/app:gap-3">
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
              <span className="font-extrabold text-pink">
                {formatWon(row.amount)}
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
