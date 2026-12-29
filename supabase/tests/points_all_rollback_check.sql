-- 저장소 루트에서 psql -X -qAt -f supabase/tests/points_all_rollback_check.sql
-- psql 없는 연결: 저장소 루트에서 node tests/points-db-all.test.mjs --bundle
-- 생성된 tmp/points_all_rollback_check.sql 전체를 한 연결에서 실행한다. 생성본은 커밋하지 않는다.
-- 진행 중인 트랜잭션이 없는 전용 연결을 사용한다.
-- 실패 시 연결을 닫거나 ROLLBACK한다. 성공 출력은 검사 이름과 숫자뿐이다.
-- 업무 행을 조회·삽입하지 않는다. 원본 마이그레이션의 제약 검증과 설정 초기화는 실행한다.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';
set local search_path = pg_catalog, public, extensions;
set local client_min_messages = warning;

-- 전후 비교는 행 데이터 대신 스키마 정의와 ACL을 같은 쿼리로 수집한다.
create temporary view points_all_catalog as
with namespaces as (
  select oid, nspname, nspowner, nspacl from pg_namespace
  where nspname in ('public', 'private', 'auth', 'storage', 'extensions')
), relations as (
  select c.* from pg_class c join namespaces n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'f', 'v', 'm', 'S')
)
select 'schema' as kind, n.oid::text as object_id,
  jsonb_build_array(n.nspname, n.nspowner, n.nspacl) as definition
from namespaces n
union all
select 'default_acl', d.oid::text, to_jsonb(d)
from pg_default_acl d where d.defaclnamespace = 0 or d.defaclnamespace in (select oid from namespaces)
union all
select 'relation', c.oid::text,
  jsonb_build_array(c.relname, c.relnamespace, c.relkind, c.relowner, c.relacl,
    c.relrowsecurity, c.relforcerowsecurity, c.reloptions, c.relpersistence,
    case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid) end)
from relations c
union all
select 'column', concat(a.attrelid, ':', a.attnum),
  jsonb_build_array(to_jsonb(a), pg_get_expr(d.adbin, d.adrelid))
from pg_attribute a join relations c on c.oid = a.attrelid
left join pg_attrdef d on (d.adrelid, d.adnum) = (a.attrelid, a.attnum)
where a.attnum > 0 and not a.attisdropped
union all
select 'constraint', c.oid::text, jsonb_build_array(to_jsonb(c), pg_get_constraintdef(c.oid))
from pg_constraint c join namespaces n on n.oid = c.connamespace
union all
select 'index', i.indexrelid::text, jsonb_build_array(to_jsonb(i), pg_get_indexdef(i.indexrelid))
from pg_index i join relations r on r.oid = i.indrelid
union all
select 'policy', p.oid::text, to_jsonb(p)
from pg_policy p join relations r on r.oid = p.polrelid
union all
select 'trigger', t.oid::text, jsonb_build_array(to_jsonb(t), pg_get_triggerdef(t.oid))
from pg_trigger t join relations r on r.oid = t.tgrelid
union all
select 'function', p.oid::text,
  jsonb_build_array(to_jsonb(p), case when p.prokind <> 'a' then pg_get_functiondef(p.oid) end)
from pg_proc p join namespaces n on n.oid = p.pronamespace;

create temporary table points_all_before as select * from pg_temp.points_all_catalog;
create temporary table points_all_source (
  line_no bigint generated always as identity,
  preflight text,
  migration text
);

-- 두 실행 방식 모두 같은 원본과 검사 함수를 쓴다. CSV 구분자·인용자는 원본에 없는 제어 문자다.
create function pg_temp.points_all_apply(step text, expected text)
returns integer language plpgsql as $apply$
declare
  checked record;
  outcome jsonb;
  phase text := 'preflight';
begin
  if step = 'withdrawal' and encode(sha256(convert_to(replace(
    pg_get_functiondef(to_regprocedure('private.protect_review_row()')), E'\r\n', E'\n'
  ), 'UTF8')), 'hex') = 'ef511b2611b19b8d26a21853d8ee5a658a014c2e137685d662731d50440818d9' then
    truncate pg_temp.points_all_source;
    return 0;
  end if;

  execute (select string_agg(preflight, E'\n' order by line_no) from pg_temp.points_all_source) into checked;
  outcome := to_jsonb(checked)->'result';
  if coalesce(outcome->>'code', outcome #>> '{}') is distinct from expected then
    raise exception 'preflight_result';
  end if;

  phase := 'migration';
  execute (select string_agg(migration, E'\n' order by line_no) from pg_temp.points_all_source);
  truncate pg_temp.points_all_source;
  return 1;
exception when others or query_canceled then
  -- 제약 오류의 DETAIL이나 원본 문장을 출력하지 않는다.
  raise exception using errcode = sqlstate, message = concat(step, '_', phase, ' ', sqlstate);
end;
$apply$;

savepoint points_all_apply;

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/review_author_withdrawal_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229110000_review_author_withdrawal.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'withdrawal' as check_name, pg_temp.points_all_apply('withdrawal', 'REVIEW_AUTHOR_WITHDRAWAL_PREFLIGHT_OK') as value;

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_ledger_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229120000_points_ledger.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'ledger', pg_temp.points_all_apply('ledger', 'POINTS_LEDGER_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_settings_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229130000_points_settings.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'settings', pg_temp.points_all_apply('settings', 'POINT_SETTINGS_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_reservations_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229140000_points_reservations.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'reservations', pg_temp.points_all_apply('reservations', 'POINTS_RESERVATIONS_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_saju_orders_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229150000_points_saju_orders.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'report', pg_temp.points_all_apply('report', 'POINTS_SAJU_ORDERS_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_saju_chat_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229160000_points_saju_chat.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'chat', pg_temp.points_all_apply('chat', 'POINTS_SAJU_CHAT_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_grants_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229170000_points_grants.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'grants', pg_temp.points_all_apply('grants', 'POINT_GRANTS_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_charge_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229180000_points_charge.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'charge', pg_temp.points_all_apply('charge', 'POINT_CHARGE_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_charge_refund_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229190000_points_charge_refund.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'charge_refund', pg_temp.points_all_apply('charge_refund', 'POINT_CHARGE_REFUND_PREFLIGHT_OK');

\copy pg_temp.points_all_source(preflight) from 'supabase/tests/points_charge_purge_preflight.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
\copy pg_temp.points_all_source(migration) from 'supabase/migrations/20261229200000_points_charge_purge.sql' with (format csv, delimiter E'\x01', quote E'\x02', null E'\x03', encoding 'UTF8')
select 'charge_purge', pg_temp.points_all_apply('charge_purge', 'POINT_CHARGE_PURGE_PREFLIGHT_OK');

do $verify$
declare
  r record;
  anon_role oid := 'anon'::regrole;
  service oid := 'service_role'::regrole;
  member oid := 'authenticated'::regrole;
  charge_orders regclass := 'public.point_charge_orders'::regclass;
  charge_refunds regclass := 'public.point_charge_refunds'::regclass;
  charge_counters regclass := 'private.point_charge_order_counters'::regclass;
  caller oid;
  rpcs integer := 0;
  private_functions integer := 0;
begin
  for r in
    select c.oid, c.relowner, c.relacl, c.relrowsecurity
    from unnest(array['public.point_accounts', 'public.point_lots', 'public.point_transactions',
      'public.point_transaction_lots', 'public.point_settings', 'public.point_setting_changes',
      'public.point_charge_refunds']) x(name)
    left join pg_class c on c.oid = to_regclass(x.name)
  loop
    if r.relrowsecurity is distinct from true
      or (select count(*) from pg_policy where polrelid = r.oid) <> 1
      or not exists (
        select from pg_policy p where p.polrelid = r.oid and p.polcmd = 'r'
          and p.polroles = array[service] and pg_get_expr(p.polqual, p.polrelid) = 'true'
      )
      or not has_table_privilege(service, r.oid, 'SELECT')
      or has_table_privilege(service, r.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
      or exists (
        select from aclexplode(coalesce(r.relacl, acldefault('r', r.relowner))) a
        where a.grantee <> r.relowner and
          (a.grantee <> service or a.privilege_type <> 'SELECT' or a.is_grantable)
      )
      or exists (
        select from unnest(array[anon_role, member, service]) x(role_id)
        where (x.role_id <> service and has_any_column_privilege(x.role_id, r.oid, 'SELECT'))
          or has_any_column_privilege(x.role_id, r.oid, 'INSERT, UPDATE, REFERENCES')
      )
    then
      raise exception 'rls %', coalesce(r.oid::regclass::text, 'missing');
    end if;
  end loop;

  -- 충전 주문은 회원에게 일부 열만, 날짜 카운터는 소유자에게만 공개한다.
  if (select count(*) from pg_class where oid in (charge_orders, charge_counters) and relrowsecurity) <> 2
    or (select count(*) from pg_policy where polrelid in (charge_orders, charge_counters)) <> 2
    or not exists (
      select from pg_policy p where p.polrelid = charge_orders and p.polcmd = 'r'
        and p.polpermissive and p.polroles = array[service] and pg_get_expr(p.polqual, p.polrelid) = 'true'
    )
    or not exists (
      select from pg_policy p where p.polrelid = charge_orders and p.polcmd = 'r'
        and p.polpermissive and p.polroles = array[member]
        and regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', '', 'g')
          = '((user_id=(SELECTauth.uid()ASuid))OR(SELECTprivate.is_admin()ASis_admin))'
    )
    or not has_table_privilege(service, charge_orders, 'SELECT')
    or has_table_privilege(service, charge_orders, 'SELECT WITH GRANT OPTION')
    or has_any_column_privilege(anon_role, charge_orders, 'SELECT')
    or exists (
      select from pg_class c cross join lateral aclexplode(c.relacl) acl
      where c.oid in (charge_orders, charge_counters) and acl.grantee <> c.relowner
        and (c.oid <> charge_orders or acl.grantee <> service
          or acl.privilege_type <> 'SELECT' or acl.is_grantable)
    )
    or exists (
      select from pg_class c join pg_attribute a on a.attrelid = c.oid
        cross join lateral aclexplode(a.attacl) acl
      where c.oid in (charge_orders, charge_refunds, charge_counters) and not a.attisdropped
        and acl.grantee <> c.relowner
        and (c.oid <> charge_orders or acl.grantee <> member
          or acl.privilege_type <> 'SELECT' or acl.is_grantable)
    )
    or (
      select array_agg(a.attname::text order by a.attname) from pg_attribute a
      where a.attrelid = charge_orders and a.attnum > 0 and not a.attisdropped
        and has_column_privilege(member, charge_orders, a.attnum, 'SELECT')
    ) is distinct from array['amount', 'bonus_percent', 'bonus_points', 'cancelled_at', 'created_at',
      'deposit_due_at', 'depositor_name', 'id', 'order_no', 'paid_at', 'payment_method',
      'payment_status', 'updated_at', 'user_id']
    or exists (
      select from unnest(array[anon_role, member, service]) x(role_id)
      where has_any_column_privilege(x.role_id, charge_orders, 'INSERT, UPDATE, REFERENCES')
        or has_table_privilege(x.role_id, charge_orders, 'DELETE, TRUNCATE, TRIGGER')
        or has_any_column_privilege(x.role_id, charge_counters, 'SELECT, INSERT, UPDATE, REFERENCES')
        or has_table_privilege(x.role_id, charge_counters, 'DELETE, TRUNCATE, TRIGGER')
    )
  then
    raise exception 'charge_table_acl';
  end if;

  -- CHECK는 NULL을 허용하므로 별도의 NOT NULL이 거래 종류를 필수로 만드는지 확인한다.
  if not exists (
    select from pg_attribute where attrelid = 'public.point_transactions'::regclass
      and attname = 'type' and not attisdropped and attnotnull
  ) then
    raise exception 'point_transaction_type_required';
  end if;

  if not exists (
    select from pg_index i
    where i.indexrelid = to_regclass('public.point_charge_orders_cancelled_created_idx')
      and i.indrelid = charge_orders and i.indisvalid and i.indisready and i.indnatts = 2
      and pg_get_indexdef(i.indexrelid, 1, false) = 'created_at'
      and pg_get_indexdef(i.indexrelid, 2, false) = 'id'
      and pg_get_expr(i.indpred, i.indrelid) = '(payment_status = ''cancelled''::text)'
  ) then
    raise exception 'charge_purge_index';
  end if;

  for r in
    select p.*, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and not exists (
      select from pg_temp.points_all_before b where b.kind = 'function' and b.object_id = p.oid::text
    )
  loop
    if r.nspname = 'public' then
      caller := service;
      rpcs := rpcs + 1;
    else
      -- 결과지 관리자 RLS 도우미만 회원 실행이 필요하다. 나머지는 내부 호출/트리거용이다.
      caller := case when r.proname = 'saju_order_payment_status_unchanged' then member end;
      private_functions := private_functions + 1;
    end if;
    if r.proconfig is distinct from array['search_path=""']
      or r.prosecdef is distinct from (r.proname not in (
        'guard_point_reservation_admin_update', 'saju_order_payment_status_unchanged',
        'is_valid_point_charge_depositor_name', 'normalize_point_charge_bank_reference',
        'point_charge_refund_account', 'lock_point_charge_refund_order', 'calculate_point_charge_refund'
      ))
      or (caller is not null and (
        not has_schema_privilege(caller, r.pronamespace, 'USAGE')
        or not has_function_privilege(caller, r.oid, 'EXECUTE')
      ))
      or exists (
        select from unnest(array['anon'::regrole::oid, member, service]) x(role_id)
        where x.role_id is distinct from caller and has_function_privilege(x.role_id, r.oid, 'EXECUTE')
      )
      or exists (
        select from aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) a
        where a.grantee <> r.proowner and (a.grantee is distinct from caller or a.is_grantable)
      )
    then
      raise exception 'execute %', r.proname;
    end if;
  end loop;
  if (rpcs, private_functions) <> (26, 12) then
    raise exception 'function_count % %', rpcs, private_functions;
  end if;

  if (select count(*) from public.point_settings where key in ('signup_points', 'review_points') and value = 0) <> 2 then
    raise exception 'reward_defaults';
  end if;
  if not exists (
    select from pg_attribute a join pg_attrdef d on (d.adrelid, d.adnum) = (a.attrelid, a.attnum)
    where a.attrelid = 'public.reviews'::regclass and a.attname = 'point_rewarded'
      and not a.attisdropped and a.attnotnull and pg_get_expr(d.adbin, d.adrelid) = 'false'
  ) or exists (
    select from unnest(array['anon'::regrole::oid, member, service]) x(role_id)
    where not has_column_privilege(x.role_id, 'public.reviews', 'point_rewarded', 'SELECT')
      or has_column_privilege(x.role_id, 'public.reviews', 'point_rewarded', 'INSERT, UPDATE, REFERENCES')
  ) then
    raise exception 'reward_column';
  end if;

  for r in select * from (values
    ('public.reservations', 'reservations_guard_points_admin_update', 'private.guard_point_reservation_admin_update()', 19),
    ('public.reviews', 'reviews_reward_member_lock', 'private.reward_review_points()', 7),
    ('public.reviews', 'reviews_reward_points', 'private.reward_review_points()', 5),
    ('public.saju_chat_partial_refunds', 'saju_chat_refund_payment_method_check', 'private.check_saju_chat_refund_payment_method()', 23)
  ) x(relation, trigger_name, fn, event_mask)
  loop
    if not exists (
      select from pg_trigger t where t.tgrelid = to_regclass(r.relation)
        and t.tgname = r.trigger_name and t.tgfoid = to_regprocedure(r.fn)
        and not t.tgisinternal and t.tgenabled in ('O', 'A') and t.tgtype = r.event_mask
        and (r.trigger_name <> 'saju_chat_refund_payment_method_check'
          or pg_get_triggerdef(t.oid) like '%point_restore_id%')
    ) then
      raise exception 'trigger %', r.trigger_name;
    end if;
  end loop;
end;
$verify$;

-- CHECK 식을 카탈로그에서 꺼내 상수만으로 평가한다. 업무 표는 읽거나 쓰지 않는다.
do $payments$
declare
  r record;
  expression text;
  correct boolean;
begin
  for r in select * from (values
    ('public.reservations', 'reservations_payment_method_check',
      $$select payment_method, payment_method <> 'invalid' as expected
        from unnest(array['bank_transfer','card','kcp_test','kcp_live','points','invalid']) payment_method$$),
    ('public.reservations', 'reservations_points_check',
      $$select payment_method, status, confirmed_at, depositor_name,
          payment_method <> 'points' or (status <> 'pending_payment' and confirmed_at is not null and depositor_name is null) as expected
        from unnest(array['points','bank_transfer']) payment_method
        cross join unnest(array['confirmed','completed','cancelled','pending_payment']) status
        cross join unnest(array[now(),null]) confirmed_at
        cross join unnest(array['x',null]) depositor_name$$),
    ('public.saju_orders', 'saju_orders_payment_method_check',
      $$select payment_method, payment_id,
          payment_method <> 'invalid' and (payment_method not like 'kcp_%' or payment_id is not null) as expected
        from unnest(array['portone_test','portone_live','bank_transfer','kcp_test','kcp_live','points','invalid']) payment_method
        cross join unnest(array['x',null]) payment_id$$),
    ('public.saju_orders', 'saju_orders_points_check',
      $$select payment_method, payment_status, payment_id, paid_at, expires_at,
          payment_method <> 'points' or (payment_status <> 'pending' and payment_id is null and paid_at is not null and expires_at is not null) as expected
        from unnest(array['points','bank_transfer']) payment_method
        cross join unnest(array['paid','refunded','pending']) payment_status
        cross join unnest(array['x',null]) payment_id
        cross join unnest(array[now(),null]) paid_at
        cross join unnest(array[now(),null]) expires_at$$),
    ('public.saju_chat_orders', 'saju_chat_orders_payment_method_check',
      $$select payment_method, payment_status, payment_id, depositor_name, deposit_due_at, character_key, deposit_confirmed_by,
          case
            when payment_method = 'points' then payment_status <> 'pending'
              and num_nonnulls(payment_id, depositor_name, deposit_due_at, deposit_confirmed_by) = 0
            when payment_method like 'portone_%' then payment_id is not null
            when payment_method like 'kcp_%' then payment_id is not null
              and num_nonnulls(depositor_name, deposit_due_at, deposit_confirmed_by) = 0
            when payment_method = 'bank_transfer' then payment_id is null
              and coalesce(depositor_name = 'x', false) and deposit_due_at is not null and character_key is not null
              and (deposit_confirmed_by is not null) = (payment_status <> 'pending')
            else false end as expected
        from unnest(array['points','bank_transfer','portone_test','portone_live','kcp_test','kcp_live','invalid']) payment_method
        cross join unnest(array['paid','refunded','pending']) payment_status
        cross join unnest(array['x',null]) payment_id
        cross join unnest(array['x',' ',null]) depositor_name
        cross join unnest(array[now(),null]) deposit_due_at
        cross join unnest(array['x',null]) character_key
        cross join unnest(array[true,null]) deposit_confirmed_by$$),
    ('public.saju_chat_partial_refunds', 'saju_chat_partial_refunds_payment_evidence_check',
      $$select applied_at, applied_by, portone_cancellation_id, bank_refund_reference, point_restore_id,
          case when applied_at is null then num_nonnulls(portone_cancellation_id, bank_refund_reference, point_restore_id) = 0
            else num_nonnulls(portone_cancellation_id, bank_refund_reference, point_restore_id) = 1
              and (bank_refund_reference is null or (bank_refund_reference = 'x' and applied_by is not null))
              and (point_restore_id is null or applied_by is not null) end as expected
        from unnest(array[now(),null]) applied_at
        cross join unnest(array[true,null]) applied_by
        cross join unnest(array['x',null]) portone_cancellation_id
        cross join unnest(array['x',' x',' ',null]) bank_refund_reference
        cross join unnest(array[true,null]) point_restore_id$$),
    ('public.point_transactions', 'point_transactions_type_check',
      $$select type, type <> 'invalid' as expected
        from unnest(array['grant','spend','restore','revoke','expire','refund','refund_cancel','invalid']) type$$),
    ('public.point_transactions', 'point_transactions_charge_refund_ref_check',
      $$select type, ref_type, ref_id,
          type not in ('refund','refund_cancel') or (ref_type is not distinct from 'point_charge' and ref_id is not null) as expected
        from unnest(array['grant','spend','restore','revoke','expire','refund','refund_cancel']) type
        cross join unnest(array['point_charge','reservation',null]) ref_type
        cross join unnest(array['00000000-0000-0000-0000-000000000001'::uuid,null]) ref_id$$),
    ('public.point_charge_orders', 'point_charge_orders_status_check',
      $$with fixture as (
          select timestamptz '2026-01-01 00:00+00' as created_at,
            timestamptz '2026-01-02 00:00+00' as deposit_due_at,
            timestamptz '2026-01-06 00:00+00' as updated_at
        )
        select payment_status, paid_at, deposit_confirmed_by, cancelled_at, created_at, updated_at, deposit_due_at,
          case payment_status
            when 'pending' then num_nonnulls(paid_at, deposit_confirmed_by, cancelled_at) = 0
            when 'paid' then paid_time_ok and deposit_confirmed_by is not null and cancelled_at is null
            when 'cancelled' then cancel_time_ok and num_nonnulls(paid_at, deposit_confirmed_by) = 0
            else false end as expected
        from fixture
        cross join unnest(array['pending','paid','cancelled','invalid',null]) payment_status
        cross join unnest(array['00000000-0000-0000-0000-000000000001'::uuid,null]) deposit_confirmed_by
        cross join (values
          (null::timestamptz, false), ('-infinity', false), ('2025-12-31 23:59:59+00', false),
          ('2026-01-01 00:00+00', true), ('2026-01-04 23:59:59+00', true),
          ('2026-01-05 00:00+00', false), ('2026-01-06 00:00+00', false), ('infinity', false)
        ) paid(paid_at, paid_time_ok)
        cross join (values
          (null::timestamptz, false), ('-infinity', false), ('2025-12-31 23:59:59+00', false),
          ('2026-01-01 00:00+00', true), ('2026-01-06 00:00+00', true),
          ('2026-01-06 00:00:01+00', false), ('infinity', false)
        ) cancelled(cancelled_at, cancel_time_ok)
        union all
        select 'paid', paid_at, '00000000-0000-0000-0000-000000000001'::uuid, null,
          created_at, timestamptz '2026-01-03 00:00+00', deposit_due_at, expected
        from fixture cross join (values
          (timestamptz '2026-01-03 00:00+00', true), ('2026-01-03 00:00:01+00', false)
        ) paid_after_update(paid_at, expected)$$),
    ('public.point_charge_refunds', 'point_charge_refunds_status_check',
      $$with fixture as (
          select timestamptz '2026-01-01 00:00+00' as created_at, timestamptz '2026-01-02 00:00+00' as updated_at
        ), event_times(at, valid) as (values
          (null::timestamptz, false), ('-infinity', false), ('2025-12-31 23:59:59+00', false),
          ('2026-01-01 00:00+00', true), ('2026-01-02 00:00+00', true),
          ('2026-01-02 00:00:01+00', false), ('infinity', false)
        )
        select status, bank_reference, completed_by, completed.at as completed_at, cancelled.at as cancelled_at,
          created_at, updated_at,
          case status
            when 'pending' then num_nonnulls(bank_reference, completed_by, completed.at, cancelled.at) = 0
            when 'completed' then reference_ok and completed_by is not null and completed.valid and cancelled.at is null
            when 'cancelled' then cancelled.valid and num_nonnulls(bank_reference, completed_by, completed.at) = 0
            else false end as expected
        from fixture
        cross join unnest(array['pending','completed','cancelled','invalid',null]) status
        cross join unnest(array['00000000-0000-0000-0000-000000000001'::uuid,null]) completed_by
        cross join event_times completed
        cross join event_times cancelled
        cross join (values
          (null::text, false), ('reference', true), (' ref', false), ('ref ', false),
          ('', false), (' ', false), (E'bad\nref', false), (repeat('x', 121), false)
        ) refs(bank_reference, reference_ok)$$)
  ) x(relation, constraint_name, inputs)
  loop
    select pg_get_expr(c.conbin, c.conrelid) into expression from pg_constraint c
    where c.conrelid = to_regclass(r.relation) and c.conname = r.constraint_name and c.contype = 'c' and c.convalidated;
    if expression is null then
      raise exception 'constraint %', r.constraint_name;
    end if;
    execute format('select bool_and(((%s) is not false) = expected) from (%s) inputs', expression, r.inputs) into correct;
    if correct is distinct from true then
      raise exception 'constraint %', r.constraint_name;
    end if;
  end loop;
end;
$payments$;

-- 실제 보안 주체별 의존 권한. LOCK은 SELECT 외에 어느 한 열의 UPDATE 권한을 요구한다.
-- FOR UPDATE뿐 아니라 FOR KEY SHARE/SHARE/NO KEY UPDATE도 같은 ACL 규칙을 쓴다.
do $privileges$
declare
  r record;
  permission text;
  col text;
  action text;
  actor oid;
  allowed boolean;
begin
  for r in with requirements(subject, relation, permissions) as (values
    ('private.lock_point_account', 'auth.users', 'SELECT:id LOCK'),
    ('restore_points expire_points cancel_point_reservation refund_point_saju_order apply_saju_chat_point_refund consume_saju_chat_pass_use issue_saju_chat_pass private.reward_review_points', 'auth.users', 'SELECT:id LOCK'),
    ('private.delete_own_account', 'auth.users', 'SELECT:id LOCK DELETE'),
    ('grant_signup_points grant_missing_signup_points', 'auth.users', 'SELECT:id,email,email_confirmed_at,is_anonymous LOCK'),
    ('find_point_member', 'auth.users', 'SELECT:id,email'),
    ('find_point_member', 'public.profiles', 'SELECT:id,name'),
    ('cancel_point_reservation refund_point_saju_order apply_saju_chat_point_refund grant_signup_points grant_missing_signup_points', 'public.profiles', 'SELECT:id,role'),
    ('private.delete_own_account', 'public.profiles', 'SELECT:id'),
    ('private.delete_own_account', 'public.reservations', 'SELECT:user_id UPDATE:user_id'),
    ('private.delete_own_account', 'public.orders', 'SELECT:user_id UPDATE:user_id'),
    ('private.delete_own_account', 'public.inquiries', 'SELECT:user_id UPDATE:user_id'),
    ('private.lock_point_account', 'public.point_accounts', 'SELECT:id,user_id INSERT:user_id LOCK'),
    ('restore_points expire_points grant_missing_signup_points', 'public.point_accounts', 'SELECT:id,user_id LOCK'),
    ('get_point_summary apply_saju_chat_point_refund', 'public.point_accounts', 'SELECT:id,user_id'),
    ('private.point_existing_request restore_points cancel_point_reservation', 'public.point_transactions', 'SELECT'),
    ('refund_point_saju_order apply_saju_chat_point_refund grant_signup_points grant_missing_signup_points private.reward_review_points', 'public.point_transactions', 'SELECT'),
    ('grant_points private.take_points restore_points expire_points', 'public.point_transactions', 'INSERT SELECT:id'),
    ('private.point_existing_request restore_points', 'public.point_transaction_lots', 'SELECT'),
    ('grant_points private.take_points restore_points expire_points', 'public.point_transaction_lots', 'INSERT'),
    ('private.point_existing_request private.check_point_credit get_point_summary', 'public.point_lots', 'SELECT'),
    ('grant_points', 'public.point_lots', 'INSERT SELECT:id'),
    ('private.take_points restore_points expire_points', 'public.point_lots', 'SELECT UPDATE:remaining'),
    ('restore_points', 'public.point_lots', 'INSERT'),
    ('get_point_settings grant_signup_points grant_missing_signup_points private.reward_review_points', 'public.point_settings', 'SELECT:key,value'),
    ('update_point_settings', 'public.point_settings', 'SELECT:key,value LOCK UPDATE:value,updated_at,updated_by'),
    ('update_point_settings', 'public.point_setting_changes', 'INSERT'),
    ('create_point_reservation', 'public.reservations', 'SELECT INSERT'),
    ('cancel_point_reservation', 'public.reservations', 'SELECT LOCK UPDATE:status,cancelled_at,cancel_reason'),
    ('create_point_reservation', 'public.counselors', 'SELECT:id,is_active,approval_status LOCK'),
    ('create_point_reservation', 'public.consult_products', 'SELECT LOCK'),
    ('create_point_saju_order', 'public.saju_products', 'SELECT LOCK'),
    ('create_point_saju_order', 'public.saju_orders', 'SELECT INSERT'),
    ('refund_point_saju_order', 'public.saju_orders', 'SELECT LOCK UPDATE:payment_status'),
    ('create_point_saju_chat_pass', 'public.saju_chat_orders', 'SELECT INSERT'),
    ('issue_saju_chat_pass', 'public.saju_chat_orders', 'SELECT LOCK'),
    ('consume_saju_chat_pass release_saju_chat_pass', 'public.saju_chat_orders', 'SELECT:id,payment_method'),
    ('apply_saju_chat_point_refund', 'public.saju_chat_orders', 'SELECT LOCK UPDATE:payment_status'),
    ('create_point_saju_chat_pass issue_saju_chat_pass apply_saju_chat_point_refund', 'public.saju_chat_passes', 'SELECT'),
    ('issue_saju_chat_pass', 'public.saju_chat_passes', 'INSERT'),
    ('apply_saju_chat_point_refund', 'public.saju_chat_passes', 'LOCK UPDATE:payment_status'),
    ('consume_saju_chat_pass release_saju_chat_pass consume_saju_chat_pass_use', 'public.saju_chat_passes', 'SELECT UPDATE:questions_used'),
    ('issue_saju_chat_pass', 'public.saju_chat_partial_refunds', 'SELECT:order_id,voided_at,applied_at'),
    ('consume_saju_chat_pass_use', 'public.saju_chat_partial_refunds', 'SELECT:order_id,voided_at'),
    ('consume_saju_chat_pass_use', 'public.saju_chat_pass_uses', 'SELECT LOCK INSERT:request_id,pass_id,user_id,thread_id'),
    ('consume_saju_chat_pass_use', 'public.saju_chat_threads', 'SELECT:id,user_id LOCK'),
    ('apply_saju_chat_point_refund', 'public.saju_chat_pass_uses', 'SELECT:pass_id,status'),
    ('apply_saju_chat_point_refund', 'public.saju_chat_partial_refunds', 'SELECT LOCK UPDATE:applied_at,point_restore_id,applied_by'),
    ('grant_signup_points grant_missing_signup_points', 'public.reviews', 'SELECT:point_rewarded'),
    ('private.reward_review_points', 'public.reviews', 'SELECT:id UPDATE:point_rewarded'),
    ('create_point_charge_order confirm_point_charge_deposit prepare_point_charge_refund complete_point_charge_refund cancel_point_charge_refund', 'auth.users', 'SELECT:id LOCK'),
    ('confirm_point_charge_deposit cancel_point_charge_order prepare_point_charge_refund complete_point_charge_refund cancel_point_charge_refund', 'public.profiles', 'SELECT:id,role'),
    ('create_point_charge_order', 'public.point_settings', 'SELECT:key,value LOCK'),
    ('create_point_charge_order', 'private.point_charge_order_counters', 'SELECT:day,last_no INSERT:day,last_no UPDATE:last_no'),
    ('create_point_charge_order', 'public.point_charge_orders', 'SELECT INSERT'),
    ('confirm_point_charge_deposit cancel_point_charge_order expire_point_charge_orders', 'public.point_charge_orders', 'SELECT LOCK UPDATE:payment_status,updated_at'),
    ('confirm_point_charge_deposit', 'public.point_charge_orders', 'UPDATE:paid_at,deposit_confirmed_by'),
    ('cancel_point_charge_order expire_point_charge_orders', 'public.point_charge_orders', 'UPDATE:cancelled_at'),
    ('purge_point_charge_orders', 'public.point_charge_orders', 'SELECT:id,payment_status,created_at LOCK DELETE'),
    ('get_point_charge_refund_quote', 'public.point_charge_orders', 'SELECT:id,payment_status,payment_method'),
    ('prepare_point_charge_refund complete_point_charge_refund cancel_point_charge_refund', 'public.point_charge_orders', 'SELECT:id,user_id,payment_status,payment_method LOCK'),
    ('prepare_point_charge_refund complete_point_charge_refund cancel_point_charge_refund', 'public.point_accounts', 'SELECT:id LOCK'),
    ('get_point_charge_refund_quote prepare_point_charge_refund cancel_point_charge_refund', 'public.point_transactions', 'SELECT'),
    ('complete_point_charge_refund', 'public.point_transactions', 'SELECT:id,account_id,type,paid_amount,ref_type,ref_id'),
    ('get_point_charge_refund_quote prepare_point_charge_refund cancel_point_charge_refund', 'public.point_lots', 'SELECT'),
    ('get_point_charge_refund_quote prepare_point_charge_refund cancel_point_charge_refund', 'public.point_transaction_lots', 'SELECT'),
    ('prepare_point_charge_refund cancel_point_charge_refund', 'public.point_transactions', 'INSERT'),
    ('prepare_point_charge_refund cancel_point_charge_refund', 'public.point_transaction_lots', 'INSERT'),
    ('prepare_point_charge_refund cancel_point_charge_refund', 'public.point_lots', 'UPDATE:remaining'),
    ('cancel_point_charge_refund', 'public.point_lots', 'INSERT'),
    ('get_point_charge_refund_quote', 'public.point_charge_refunds', 'SELECT:order_id,status,bonus_deducted'),
    ('prepare_point_charge_refund complete_point_charge_refund cancel_point_charge_refund', 'public.point_charge_refunds', 'SELECT'),
    ('prepare_point_charge_refund', 'public.point_charge_refunds', 'INSERT'),
    ('complete_point_charge_refund', 'public.point_charge_refunds', 'UPDATE:status,bank_reference,completed_by,completed_at,updated_at'),
    ('cancel_point_charge_refund', 'public.point_charge_refunds', 'UPDATE:status,cancelled_at,updated_at'),
    -- Invoker: 환불 준비/검증은 서버 역할, 결과지 RLS와 후기 보호는 회원 역할로 실행된다.
    ('service_role', 'public.saju_chat_orders', 'SELECT LOCK'),
    ('service_role', 'public.saju_chat_passes', 'SELECT LOCK UPDATE:payment_status'),
    ('service_role', 'public.saju_chat_partial_refunds', 'SELECT INSERT UPDATE'),
    ('service_role', 'public.saju_chat_pass_uses', 'SELECT:pass_id,status'),
    ('authenticated', 'public.saju_orders', 'SELECT:id,payment_status'),
    ('authenticated', 'public.reservations', 'SELECT:id,user_id,status,counselor_id,customer_name')
  )
  select s.subject, c.oid as relation, c.relnamespace, c.relrowsecurity, c.relforcerowsecurity,
    c.relowner, x.permissions, roles.oid as invoker, p.proowner, p.prosecdef
  from requirements x cross join lateral unnest(string_to_array(x.subject, ' ')) s(subject)
  left join pg_roles roles on roles.rolname = s.subject and s.subject in ('service_role', 'authenticated')
  left join pg_proc p on p.proname = coalesce(nullif(split_part(s.subject, '.', 2), ''), s.subject)
    and p.pronamespace = case when s.subject like 'private.%' then 'private'::regnamespace else 'public'::regnamespace end
  left join pg_class c on c.oid = to_regclass(x.relation)
  loop
    actor := coalesce(r.invoker, r.proowner);
    if actor is null or r.relation is null or (r.invoker is null and not r.prosecdef)
      or not has_schema_privilege(actor, r.relnamespace, 'USAGE')
    then
      raise exception 'subject %', r.subject;
    end if;
    if r.invoker is null and r.relrowsecurity
      and not (select rolsuper or rolbypassrls from pg_roles where oid = actor)
      and (r.relforcerowsecurity or not pg_has_role(actor, r.relowner, 'USAGE'))
    then
      raise exception 'owner_rls % %', r.subject, r.relation::regclass;
    end if;
    foreach permission in array string_to_array(r.permissions, ' ') loop
      action := split_part(permission, ':', 1);
      if action = 'LOCK' then
        allowed := has_any_column_privilege(actor, r.relation, 'UPDATE');
      elsif strpos(permission, ':') = 0 then
        allowed := has_table_privilege(actor, r.relation, action);
      else
        allowed := true;
        foreach col in array string_to_array(split_part(permission, ':', 2), ',') loop
          allowed := allowed and has_column_privilege(actor, r.relation, col, action);
        end loop;
      end if;
      if allowed is distinct from true then
        raise exception 'table_acl % % %', r.subject, r.relation::regclass, action;
      end if;
    end loop;
  end loop;
end;
$privileges$;

select * from (values ('rls', 9), ('rpc', 26), ('private', 12), ('signup', 0), ('review', 0),
  ('payment_checks', 10), ('triggers', 4), ('table_acl', 1), ('charge_purge_index', 1)) checks(check_name, value);

rollback to savepoint points_all_apply;

do $compare$
declare
  differences integer;
begin
  select count(*) into differences from (
    (select * from pg_temp.points_all_catalog except all select * from pg_temp.points_all_before)
    union all
    (select * from pg_temp.points_all_before except all select * from pg_temp.points_all_catalog)
  ) delta;
  if differences <> 0 then
    raise exception 'rollback_diff %', differences;
  end if;
end;
$compare$;

select 'rollback_diff' as check_name, 0 as value;
rollback;
