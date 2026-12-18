-- 마이그레이션 전에 실행한다(psql -X -v ON_ERROR_STOP=1). 주문 정보는 건수만 읽는다.
do $preflight$
declare
  target record;
  relation_id regclass;
begin
  if exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'expire_saju_kcp_pending_orders',
        'expire_saju_chat_kcp_pending_orders',
        'expire_shop_kcp_pending_orders'
      )
  ) then
    raise exception 'KCP_PENDING_EXPIRY_ALREADY_EXISTS';
  end if;

  for target in
    select * from (values
      ('saju_orders', 'payment_status', 'pending'),
      ('saju_chat_orders', 'payment_status', 'pending'),
      ('orders', 'status', 'pending_payment')
    ) as config(table_name, status_column, pending_status)
  loop
    relation_id := pg_catalog.to_regclass(pg_catalog.format('public.%I', target.table_name));
    if relation_id is null or exists (
      select 1
      from pg_catalog.unnest(
        array[target.status_column, 'payment_method', 'kcp_tno', 'kcp_approval_started_at', 'created_at']
        || case when target.table_name = 'orders' then array['cancelled_at'] else array[]::text[] end
      ) as required(column_name)
      where not exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = relation_id and a.attname = required.column_name
          and a.attnum > 0 and not a.attisdropped
      )
    ) then
      raise exception 'KCP_PENDING_EXPIRY_MISSING_COLUMNS: %', target.table_name;
    end if;

    if not exists (
      select 1 from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
      where c.conrelid = relation_id and c.contype = 'c' and c.convalidated
        and a.attname = target.status_column
        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), pg_catalog.quote_literal(target.pending_status)) > 0
        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''cancelled''') > 0
    ) or not exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid = relation_id and c.contype = 'c' and c.convalidated
        and c.conname = target.table_name || '_payment_method_check'
        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''kcp_test''') > 0
        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''kcp_live''') > 0
    ) then
      raise exception 'KCP_PENDING_EXPIRY_MISSING_CHECK_VALUES: %', target.table_name;
    end if;
  end loop;

  if not exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.orders'::regclass
      and tgfoid = pg_catalog.to_regprocedure('private.enforce_order_transition()')
      and tgenabled in ('O', 'A')
  ) then
    raise exception 'KCP_PENDING_EXPIRY_MISSING_SHOP_TRANSITION';
  end if;
end;
$preflight$;

select pg_catalog.jsonb_build_object(
  'code', 'KCP_PENDING_EXPIRY_PREFLIGHT_OK',
  'saju_orders', (
    select count(*) from public.saju_orders
    where payment_method in ('kcp_test', 'kcp_live')
      and payment_status = 'pending'
      and kcp_tno is null
      and kcp_approval_started_at is null
      and created_at <= pg_catalog.now() - interval '1 hour'
  ),
  'saju_chat_orders', (
    select count(*) from public.saju_chat_orders
    where payment_method in ('kcp_test', 'kcp_live')
      and payment_status = 'pending'
      and kcp_tno is null
      and kcp_approval_started_at is null
      and created_at <= pg_catalog.now() - interval '1 hour'
  ),
  'orders', (
    select count(*) from public.orders
    where payment_method in ('kcp_test', 'kcp_live')
      and status = 'pending_payment'
      and kcp_tno is null
      and kcp_approval_started_at is null
      and created_at <= pg_catalog.now() - interval '1 hour'
  )
) as result;
