-- 사전 검사 통과 후, 아직 마이그레이션을 적용하지 않은 로컬 DB의 새 연결에서 실행한다.
-- 첫 오류에 중단한다(psql -X -v ON_ERROR_STOP=1). 오류가 나면 연결을 닫거나 rollback한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- BEGIN EXACT MIGRATION
-- 복귀 없이 닫힌 결제창만 정리한다. 승인 시작 건은 관리자 확인 대상으로 남긴다.
create function public.expire_saju_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_orders
  set payment_status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and payment_status = 'pending'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

create function public.expire_saju_chat_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_chat_orders
  set payment_status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and payment_status = 'pending'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

create function public.expire_shop_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  -- abandon_shop_kcp_order와 같이 상태만 바꾸고, 취소 시각은 기존 트리거가 기록한다.
  update public.orders
  set status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and status = 'pending_payment'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

revoke all on function
  public.expire_saju_kcp_pending_orders(timestamptz),
  public.expire_saju_chat_kcp_pending_orders(timestamptz),
  public.expire_shop_kcp_pending_orders(timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  public.expire_saju_kcp_pending_orders(timestamptz),
  public.expire_saju_chat_kcp_pending_orders(timestamptz),
  public.expire_shop_kcp_pending_orders(timestamptz)
to service_role;

-- 되돌리기: 호출을 중지한 뒤 함수를 삭제한다. 이미 취소된 주문의 상태는 복원하지 않는다.
-- drop function public.expire_saju_kcp_pending_orders(timestamptz);
-- drop function public.expire_saju_chat_kcp_pending_orders(timestamptz);
-- drop function public.expire_shop_kcp_pending_orders(timestamptz);
-- END EXACT MIGRATION

do $checks$
declare
  -- 기존 주문과 겹치지 않는 가상 기준 시각으로 두 카드 수단과 경계값을 검사한다.
  v_now constant timestamptz := '2000-01-02 12:00:00+00';
  v_product constant uuid := 'b1b8c2f2-4c7e-4dcb-a331-000000000099';
  v_role regrole;
  v_fn regprocedure;
  v_table text;
  v_constraint text;
  v_count integer;
begin
  if has_any_column_privilege('service_role', 'public.orders', 'INSERT, UPDATE')
    or has_table_privilege('service_role', 'public.orders', 'DELETE, TRUNCATE')
    or not exists (
      select 1 from pg_catalog.pg_policy p
      join pg_catalog.pg_class c on c.oid = p.polrelid
      where p.polrelid = 'public.orders'::regclass
        and p.polname = 'orders_update_status_admin' and p.polcmd = 'w' and c.relrowsecurity
    ) then
    raise exception 'KCP_PENDING_EXPIRY_SHOP_PERMISSIONS_CHANGED';
  end if;

  create temporary table kcp_pending_expiry_fixtures on commit drop as
  select
    ('b1b8c2f2-4c7e-4dcb-a331-' || pg_catalog.lpad(n::text, 12, '0'))::uuid as id,
    n,
    method,
    v_now - age_minutes * interval '1 minute' as created_at,
    case when claimed then v_now - interval '59 minutes' end as claimed_at,
    case when paid then 'expiry-check-tno' end as tno,
    case when paid then v_now - interval '59 minutes' end as paid_at,
    expires
  from (values
    (1, 'kcp_test',      61, false, false, true),
    (2, 'kcp_live',      60, false, false, true),
    (3, 'kcp_test',      59, false, false, false),
    (4, 'kcp_live',      61, true,  false, false),
    (5, 'bank_transfer', 61, false, false, false),
    (6, 'kcp_test',      61, false, true,  false)
  ) as fixtures(n, method, age_minutes, claimed, paid, expires);

  insert into public.saju_products (id, slug, name, character_key, price)
  values (v_product, 'kcp-pending-expiry-fixture', '[테스트] 결과지', 'mago', 1000);

  insert into public.saju_orders (
    id, request_key, product_id, product_name, amount, customer_name, customer_phone,
    gender, birth_input, chart, chart_version, consent_at, consent_version,
    payment_method, payment_status, payment_id, paid_at, depositor_name, deposit_due_at,
    kcp_tno, kcp_approval_started_at, created_at
  )
  select
    id, id, v_product, '[테스트] 결과지', 1000, '[테스트] 주문자', '010-0000-0000',
    'female', '{}'::jsonb, '{}'::jsonb, 'fixture', created_at, 'fixture',
    method, case when tno is not null then 'paid' else 'pending' end,
    case when method <> 'bank_transfer' then 'r' || pg_catalog.replace(id::text, '-', '') end,
    paid_at, case when method = 'bank_transfer' then '[테스트] 입금자' end,
    case when method = 'bank_transfer' then created_at + interval '30 minutes' end,
    tno, claimed_at, created_at
  from pg_temp.kcp_pending_expiry_fixtures;

  insert into public.saju_chat_orders (
    id, request_key, amount, currency, payment_method, payment_status, payment_id, paid_at,
    depositor_name, deposit_due_at, character_key, kcp_tno, kcp_approval_started_at, created_at
  )
  select
    id, id::text, 9900, 'KRW', method, case when tno is not null then 'paid' else 'pending' end,
    case when method <> 'bank_transfer' then 'c' || pg_catalog.replace(id::text, '-', '') end,
    paid_at, case when method = 'bank_transfer' then '[테스트] 입금자' end,
    case when method = 'bank_transfer' then created_at + interval '30 minutes' end,
    'mago', tno, claimed_at, created_at
  from pg_temp.kcp_pending_expiry_fixtures;

  insert into public.orders (
    id, request_key, customer_name, customer_phone, customer_email, postal_code, address_line1,
    subtotal, shipping_fee, total, payment_method, status, kcp_order_no, payment_confirmed_at,
    kcp_tno, kcp_approval_started_at, created_at
  )
  select
    id, id, '[테스트] 주문자', '010-0000-0000', 'expiry@example.invalid', '12345', '[테스트] 주소',
    1000, 0, 1000, method,
    case when tno is not null then 'payment_confirmed' else 'pending_payment' end,
    case when method <> 'bank_transfer' then 's' || pg_catalog.replace(id::text, '-', '') end,
    paid_at, tno, claimed_at, created_at
  from pg_temp.kcp_pending_expiry_fixtures;

  -- 대기 상태와 거래번호의 조합은 기존 CHECK가 거부한다. 실제로 가능한 거래번호 건은 결제 완료로 검사한다.
  foreach v_table in array array['saju_orders', 'saju_chat_orders', 'orders'] loop
    begin
      execute pg_catalog.format(
        'update public.%I set kcp_tno = $1 where id = (select id from pg_temp.kcp_pending_expiry_fixtures where n = 3)',
        v_table
      ) using 'pending-tno';
      raise exception 'KCP_PENDING_EXPIRY_UNEXPECTED_PENDING_TNO: %', v_table;
    exception when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from v_table || '_kcp_tno_check' then
        raise;
      end if;
    end;
  end loop;

  foreach v_fn in array array[
    'public.expire_saju_kcp_pending_orders(timestamptz)'::regprocedure,
    'public.expire_saju_chat_kcp_pending_orders(timestamptz)'::regprocedure,
    'public.expire_shop_kcp_pending_orders(timestamptz)'::regprocedure
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc p
      where p.oid = v_fn and p.prosecdef and p.prorettype = 'integer'::regtype
        and p.proconfig @> array['search_path=""']
        and not exists (
          select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
          where a.grantee not in (p.proowner, 'service_role'::regrole)
            and a.privilege_type = 'EXECUTE'
        )
    ) or not has_function_privilege('service_role', v_fn, 'EXECUTE') then
      raise exception 'KCP_PENDING_EXPIRY_FUNCTION_PERMISSIONS: %', v_fn;
    end if;

    foreach v_role in array array['anon'::regrole, 'authenticated'::regrole] loop
      if has_function_privilege(v_role, v_fn, 'EXECUTE') then
        raise exception 'KCP_PENDING_EXPIRY_UNEXPECTED_EXECUTE: % %', v_role, v_fn;
      end if;
    end loop;

    set local role service_role;
    execute pg_catalog.format('select %s($1)', v_fn::oid::regproc) into v_count using v_now;
    if v_count is distinct from 2 then
      raise exception 'KCP_PENDING_EXPIRY_WRONG_COUNT: % %', v_fn, v_count;
    end if;
    execute pg_catalog.format('select %s($1)', v_fn::oid::regproc) into v_count using v_now;
    if v_count is distinct from 0 then
      raise exception 'KCP_PENDING_EXPIRY_REPEAT_CHANGED_ROWS: % %', v_fn, v_count;
    end if;
    reset role;
  end loop;

  if exists (
    select 1
    from pg_temp.kcp_pending_expiry_fixtures f
    left join public.saju_orders r on r.id = f.id
    left join public.saju_chat_orders c on c.id = f.id
    left join public.orders s on s.id = f.id
    where r.payment_status is distinct from
      case when f.expires then 'cancelled' when f.tno is not null then 'paid' else 'pending' end
      or c.payment_status is distinct from
      case when f.expires then 'cancelled' when f.tno is not null then 'paid' else 'pending' end
      or s.status is distinct from
      case when f.expires then 'cancelled' when f.tno is not null then 'payment_confirmed' else 'pending_payment' end
      or r.kcp_tno is distinct from f.tno
      or c.kcp_tno is distinct from f.tno
      or s.kcp_tno is distinct from f.tno
      or r.kcp_approval_started_at is distinct from f.claimed_at
      or c.kcp_approval_started_at is distinct from f.claimed_at
      or s.kcp_approval_started_at is distinct from f.claimed_at
      or s.cancelled_at is distinct from case when f.expires then pg_catalog.now() end
  ) then
    raise exception 'KCP_PENDING_EXPIRY_FIXTURE_STATE_CHANGED_INCORRECTLY';
  end if;
end;
$checks$;

rollback;

do $verify_rollback$
declare
  v_first constant uuid := 'b1b8c2f2-4c7e-4dcb-a331-000000000001';
  v_last constant uuid := 'b1b8c2f2-4c7e-4dcb-a331-000000000006';
begin
  if pg_catalog.to_regprocedure('public.expire_saju_kcp_pending_orders(timestamptz)') is not null
    or pg_catalog.to_regprocedure('public.expire_saju_chat_kcp_pending_orders(timestamptz)') is not null
    or pg_catalog.to_regprocedure('public.expire_shop_kcp_pending_orders(timestamptz)') is not null
    or pg_catalog.to_regclass('pg_temp.kcp_pending_expiry_fixtures') is not null
    or exists (select 1 from public.saju_products where id = 'b1b8c2f2-4c7e-4dcb-a331-000000000099')
    or exists (select 1 from public.saju_orders where id between v_first and v_last)
    or exists (select 1 from public.saju_chat_orders where id between v_first and v_last)
    or exists (select 1 from public.orders where id between v_first and v_last)
  then
    raise exception 'KCP_PENDING_EXPIRY_ROLLBACK_LEFT_TRACES';
  end if;
end;
$verify_rollback$;

select 'KCP_PENDING_EXPIRY_ROLLBACK_OK' as result;
