-- 마이그레이션 전에 실행한다(psql -X -v ON_ERROR_STOP=1). 데이터는 읽거나 바꾸지 않는다.
do $preflight$
begin
  if pg_catalog.to_regrole('anon') is null
    or pg_catalog.to_regrole('authenticated') is null
    or pg_catalog.to_regrole('service_role') is null
    or not pg_catalog.has_schema_privilege('service_role', 'public', 'USAGE')
  then
    raise exception 'POINT_SETTINGS_MISSING_ROLES_OR_SCHEMA_ACCESS';
  end if;

  if pg_catalog.to_regclass('public.point_settings') is not null
    or pg_catalog.to_regclass('public.point_setting_changes') is not null
    or pg_catalog.to_regtype('public.point_settings') is not null
    or pg_catalog.to_regtype('public.point_setting_changes') is not null
    or exists (
      select 1
      from pg_catalog.pg_proc as p
      join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('get_point_settings', 'update_point_settings')
    )
  then
    raise exception 'POINT_SETTINGS_ALREADY_EXISTS';
  end if;
end;
$preflight$;

select 'POINT_SETTINGS_PREFLIGHT_OK' as result;
