-- 적용 전에 psql -X -v ON_ERROR_STOP=1로 실행한다. 개인·거래 내역을 읽지 않는다.
do $preflight$
begin
  if pg_catalog.to_regrole('anon') is null
    or pg_catalog.to_regrole('authenticated') is null
    or pg_catalog.to_regrole('service_role') is null
    or pg_catalog.to_regnamespace('private') is null
    or pg_catalog.to_regclass('auth.users') is null
    or pg_catalog.to_regclass('public.profiles') is null
    or pg_catalog.to_regclass('public.point_charge_orders') is null
    or pg_catalog.to_regclass('public.point_accounts') is null
    or pg_catalog.to_regclass('public.point_lots') is null
    or pg_catalog.to_regclass('public.point_transactions') is null
    or pg_catalog.to_regclass('public.point_transaction_lots') is null
    or pg_catalog.to_regprocedure('private.check_point_credit(uuid,integer,timestamptz)') is null
    or pg_catalog.to_regprocedure('public.confirm_point_charge_deposit(uuid,uuid)') is null
    or not exists (
      select 1 from pg_catalog.pg_index i
      where i.indexrelid = pg_catalog.to_regclass('public.point_transactions_charge_grant_uidx')
        and i.indisvalid and i.indisunique
    )
    or not exists (
      select 1 from pg_catalog.pg_index i
      where i.indexrelid = pg_catalog.to_regclass('public.point_transaction_lots_source_idx')
        and i.indisvalid
    )
  then
    raise exception 'POINT_CHARGE_REFUND_PREREQUISITE_FAILED';
  end if;

  if pg_catalog.to_regtype('public.point_charge_refunds') is not null
    or pg_catalog.to_regclass('public.point_charge_refunds') is not null
    or exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid = 'public.point_transactions'::regclass
        and c.conname = 'point_transactions_charge_refund_ref_check'
    )
    or exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'public' and p.proname in (
        'get_point_charge_refund_quote', 'prepare_point_charge_refund',
        'complete_point_charge_refund', 'cancel_point_charge_refund'
      )) or (n.nspname = 'private' and p.proname in (
        'normalize_point_charge_bank_reference', 'point_charge_refund_account',
        'lock_point_charge_refund_order', 'calculate_point_charge_refund'
      ))
    )
  then
    raise exception 'POINT_CHARGE_REFUND_OBJECT_ALREADY_EXISTS';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.point_transactions'::regclass
      and c.conname = 'point_transactions_type_check' and c.contype = 'c' and c.convalidated
      and pg_catalog.pg_get_constraintdef(c.oid)
        = 'CHECK ((type = ANY (ARRAY[''grant''::text, ''spend''::text, ''restore''::text, ''revoke''::text, ''expire''::text])))'
  ) then
    raise exception 'POINT_CHARGE_REFUND_PREREQUISITE_FAILED';
  end if;

  if not pg_catalog.has_column_privilege(current_user, 'auth.users', 'id', 'SELECT')
    or not pg_catalog.has_any_column_privilege(current_user, 'auth.users', 'UPDATE')
    or not pg_catalog.has_column_privilege(current_user, 'public.profiles', 'role', 'SELECT')
    or not pg_catalog.has_column_privilege(current_user, 'public.point_charge_orders', 'id', 'REFERENCES')
    or not pg_catalog.has_schema_privilege('service_role', 'public', 'USAGE')
  then
    raise exception 'POINT_CHARGE_REFUND_PREREQUISITE_PRIVILEGES';
  end if;
end;
$preflight$;

select 'POINT_CHARGE_REFUND_PREFLIGHT_OK' as result;
