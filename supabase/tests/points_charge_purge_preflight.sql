-- 마이그레이션 전에 실행한다. 주문 데이터는 읽지 않는다.
do $preflight$
declare
  v_orders regclass := pg_catalog.to_regclass('public.point_charge_orders');
begin
  if v_orders is null
    or pg_catalog.to_regrole('anon') is null
    or pg_catalog.to_regrole('authenticated') is null
    or pg_catalog.to_regrole('service_role') is null
    or pg_catalog.to_regprocedure('public.expire_point_charge_orders(timestamptz)') is null
    or (
      select count(*) from pg_catalog.pg_attribute a
      where a.attrelid = v_orders and not a.attisdropped and a.attnotnull
        and (a.attname, a.atttypid) in (
          ('id', 'uuid'::regtype),
          ('payment_status', 'text'::regtype),
          ('created_at', 'timestamptz'::regtype)
        )
    ) <> 3
  then
    raise exception 'POINT_CHARGE_PURGE_PREREQUISITE_FAILED';
  end if;

  if pg_catalog.to_regprocedure('public.purge_point_charge_orders(timestamptz)') is not null
    or pg_catalog.to_regclass('public.point_charge_orders_cancelled_created_idx') is not null
  then
    raise exception 'POINT_CHARGE_PURGE_OBJECT_ALREADY_EXISTS';
  end if;
end;
$preflight$;

select 'POINT_CHARGE_PURGE_PREFLIGHT_OK' as result;
