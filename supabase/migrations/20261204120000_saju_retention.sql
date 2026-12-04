-- AI 사주 개인정보 자동 파기.
-- 결과지·생년월일·태어난 시각·사주 명식은 expires_at이 지나면 지운다.
-- 이름, 휴대폰, 상품, 금액, 결제 시각, 동의 기록은 주문 행에 남긴다.
-- 결제가 끝나지 않은 주문(paid_at이 null)은 만든 지 30일이 지나면 행을 지운다.
-- 다시 보기 조회 실패 기록은 24시간이 지나면 지운다.
-- 결제된 주문 행은 paid_at 후 5년이 지나면 지운다.
-- 전제: 20261203130100_saju_orders.sql과 20261203130200_ai_saju_logs.sql이 적용되어 있다.
-- 기존 grant/revoke는 바꾸지 않는다.
-- personal_purged_at은 authenticated의 update 열에 넣지 않는다.
-- gender, birth_input, chart, chart_version의 기존 check는 그대로 둔다.
-- check는 결과가 null이면 통과하므로, not null만 풀어도 파기 뒤 null이 들어간다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regprocedure('public.purge_saju_retention(timestamptz)') is not null
    or exists (
      select 1
      from pg_attribute
      where attrelid = to_regclass('public.saju_orders')
        and attname = 'personal_purged_at'
        and not attisdropped
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ALREADY_EXISTS';
  end if;

  if to_regclass('public.saju_orders') is null then
    missing := array_append(missing, 'public.saju_orders');
  end if;
  if to_regclass('public.saju_reports') is null then
    missing := array_append(missing, 'public.saju_reports');
  end if;
  if to_regclass('public.saju_lookup_attempts') is null then
    missing := array_append(missing, 'public.saju_lookup_attempts');
  end if;
  if to_regrole('anon') is null then
    missing := array_append(missing, 'anon');
  end if;
  if to_regrole('authenticated') is null then
    missing := array_append(missing, 'authenticated');
  end if;
  if to_regrole('service_role') is null then
    missing := array_append(missing, 'service_role');
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_PREREQUISITE_FAILED: public.saju_orders RLS 비활성';
  end if;
end;
$prerequisite$;

alter table public.saju_orders
  alter column gender drop not null,
  alter column birth_input drop not null,
  alter column chart drop not null,
  alter column chart_version drop not null;

alter table public.saju_orders
  add column personal_purged_at timestamptz null;

alter table public.saju_orders
  add constraint saju_orders_personal_present_check
  check (
    personal_purged_at is not null
    or (
      gender is not null
      and birth_input is not null
      and chart is not null
      and chart_version is not null
    )
  );

-- 매일 한 번 서버가 호출한다. 개인정보 본문은 남기지 않고 건수만 돌려준다.
-- 소유자 권한으로 지운다. service_role에는 주문 delete 권한이 없다.
create function public.purge_saju_retention(
  p_now timestamptz default pg_catalog.now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lookup_attempts_deleted integer := 0;
  unpaid_orders_deleted integer := 0;
  personal_purged integer := 0;
  old_orders_deleted integer := 0;
begin
  delete from public.saju_lookup_attempts
  where created_at < p_now - interval '24 hours';
  get diagnostics lookup_attempts_deleted = row_count;

  delete from public.saju_orders
  where paid_at is null
    and created_at < p_now - interval '30 days';
  get diagnostics unpaid_orders_deleted = row_count;

  delete from public.saju_reports as report
  using public.saju_orders as expired_order
  where report.order_id = expired_order.id
    and expired_order.paid_at is not null
    and expired_order.expires_at <= p_now
    and expired_order.personal_purged_at is null;

  update public.saju_orders
  set
    gender = null,
    birth_input = null,
    chart = null,
    chart_version = null,
    personal_purged_at = p_now
  where paid_at is not null
    and expires_at <= p_now
    and personal_purged_at is null;
  get diagnostics personal_purged = row_count;

  delete from public.saju_orders
  where paid_at < p_now - interval '5 years';
  get diagnostics old_orders_deleted = row_count;

  return pg_catalog.jsonb_build_object(
    'lookup_attempts_deleted', lookup_attempts_deleted,
    'unpaid_orders_deleted', unpaid_orders_deleted,
    'personal_purged', personal_purged,
    'old_orders_deleted', old_orders_deleted
  );
end;
$$;

revoke all on function public.purge_saju_retention(timestamptz)
from public, anon, authenticated;

grant execute on function public.purge_saju_retention(timestamptz)
to service_role;

-- 되돌리기. 아래를 이 순서대로 실행한다.
-- 1. drop function if exists public.purge_saju_retention(timestamptz);
-- 2. alter table public.saju_orders
--      drop constraint if exists saju_orders_personal_present_check;
-- 3. alter table public.saju_orders
--      drop column if exists personal_purged_at;
-- 4. gender, birth_input, chart, chart_version의 not null 복원.
--    파기된 주문은 이 네 칸이 null이다.
--    null인 행이 하나라도 있으면 not null 복원은 실패한다.
--    그 행이 없을 때만 아래를 실행한다.
--    alter table public.saju_orders
--      alter column gender set not null,
--      alter column birth_input set not null,
--      alter column chart set not null,
--      alter column chart_version set not null;
