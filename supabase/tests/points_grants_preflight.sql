-- 마이그레이션 적용 전 격리 PostgreSQL에서 실행한다. 기존 구조와 설정만 읽는다.
do $preflight$
begin
  if pg_catalog.to_regclass('public.point_accounts') is null
    or pg_catalog.to_regclass('public.point_transactions') is null
    or pg_catalog.to_regclass('public.point_settings') is null
    or pg_catalog.to_regclass('public.profiles') is null
    or pg_catalog.to_regprocedure('private.lock_point_account(uuid,boolean)') is null
    or pg_catalog.to_regprocedure(
      'public.grant_points(uuid,text,integer,timestamptz,text,text,uuid,text,uuid)'
    ) is null
    or (
      select count(*) <> 2 from pg_catalog.pg_index i
      where i.indrelid = pg_catalog.to_regclass('public.point_transactions')
        and i.indisunique and i.indisvalid
        and i.indexrelid in (
          pg_catalog.to_regclass('public.point_transactions_signup_grant_uidx'),
          pg_catalog.to_regclass('public.point_transactions_review_grant_uidx')
        )
    )
    or (
      select count(*) <> 3 from pg_catalog.pg_attribute a
      where a.attrelid = pg_catalog.to_regclass('auth.users')
        and a.attname in ('email', 'email_confirmed_at', 'is_anonymous')
        and not a.attisdropped
    )
    or not exists (
      select 1 from pg_catalog.pg_trigger t
      where t.tgrelid = pg_catalog.to_regclass('public.reviews')
        and t.tgname = 'reviews_protect_row' and t.tgenabled in ('O', 'A')
        and t.tgfoid = pg_catalog.to_regprocedure('private.protect_review_row()')
    )
  then
    raise exception 'POINT_GRANTS_PREREQUISITE_FAILED';
  end if;

  -- 20261229110000의 탈퇴 수정이 먼저 적용되어 있어야 한다.
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.protect_review_row()')),
    E'\r\n', E'\n'
  ), 'UTF8')), 'hex') is distinct from 'ef511b2611b19b8d26a21853d8ee5a658a014c2e137685d662731d50440818d9' then
    raise exception 'POINT_GRANTS_REVIEW_WITHDRAWAL_REQUIRED';
  end if;

  if (select count(*) from public.point_settings where key in ('signup_points', 'review_points')) <> 2 then
    raise exception 'POINT_GRANTS_SETTINGS_MISSING';
  end if;

  if pg_catalog.to_regprocedure('public.grant_signup_points(uuid)') is not null
    or pg_catalog.to_regprocedure('public.grant_missing_signup_points(integer)') is not null
    or pg_catalog.to_regprocedure('private.reward_review_points()') is not null
    or exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.reviews'::regclass and attname = 'point_rewarded' and not attisdropped
    )
  then
    raise exception 'POINT_GRANTS_OBJECT_ALREADY_EXISTS';
  end if;

  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role_name)
    where pg_catalog.has_table_privilege(r.role_name, 'public.reviews', 'INSERT, UPDATE, REFERENCES')
  ) then
    raise exception 'POINT_GRANTS_REVIEW_ACL_UNSAFE';
  end if;
end;
$preflight$;

select 'POINT_GRANTS_PREFLIGHT_OK' as result,
  max(value) filter (where key = 'signup_points') as signup_points,
  max(value) filter (where key = 'review_points') as review_points
from public.point_settings;
