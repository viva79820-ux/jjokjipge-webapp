-- 적용 전에 psql -X -v ON_ERROR_STOP=1로 실행한다. 개인·주문 데이터는 읽지 않는다.
do $preflight$
begin
  if pg_catalog.to_regrole('anon') is null
    or pg_catalog.to_regrole('authenticated') is null
    or pg_catalog.to_regrole('service_role') is null
    or pg_catalog.to_regnamespace('private') is null
    or pg_catalog.to_regclass('auth.users') is null
    or pg_catalog.to_regclass('public.profiles') is null
    or pg_catalog.to_regclass('public.point_settings') is null
    or pg_catalog.to_regprocedure('private.is_admin()') is null
    or pg_catalog.to_regprocedure('auth.uid()') is null
    or pg_catalog.to_regprocedure(
      'public.grant_points(uuid,text,integer,timestamptz,text,text,uuid,text,uuid)'
    ) is null
    or not exists (
      select 1 from pg_catalog.pg_index i
      where i.indexrelid = pg_catalog.to_regclass('public.point_transactions_charge_grant_uidx')
        and i.indisvalid and i.indisunique
    )
  then
    raise exception 'POINT_CHARGE_PREREQUISITE_FAILED';
  end if;

  if not pg_catalog.has_column_privilege(current_user, 'auth.users', 'id', 'SELECT')
    or not pg_catalog.has_column_privilege(current_user, 'auth.users', 'id', 'REFERENCES')
    or not pg_catalog.has_any_column_privilege(current_user, 'auth.users', 'UPDATE')
    or not pg_catalog.has_schema_privilege('service_role', 'public', 'USAGE')
  then
    raise exception 'POINT_CHARGE_PREREQUISITE_PRIVILEGES';
  end if;

  if (select count(*) from public.point_settings where key in (
    'bonus_percent_10000', 'bonus_percent_30000', 'bonus_percent_50000', 'bonus_percent_100000'
  )) <> 4 then
    raise exception 'POINT_SETTINGS_MISSING_ROWS';
  end if;

  if pg_catalog.to_regtype('public.point_charge_orders') is not null
    or pg_catalog.to_regclass('public.point_charge_orders') is not null
    or pg_catalog.to_regtype('private.point_charge_order_counters') is not null
    or pg_catalog.to_regclass('private.point_charge_order_counters') is not null
    or exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where (
        n.nspname = 'public' and p.proname in (
          'create_point_charge_order', 'confirm_point_charge_deposit',
          'cancel_point_charge_order', 'expire_point_charge_orders'
        )
      ) or (n.nspname = 'private' and p.proname = 'is_valid_point_charge_depositor_name')
    )
  then
    raise exception 'POINT_CHARGE_OBJECT_ALREADY_EXISTS';
  end if;
end;
$preflight$;

select 'POINT_CHARGE_PREFLIGHT_OK' as result;
