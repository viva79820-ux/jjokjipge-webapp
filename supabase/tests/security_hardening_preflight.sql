-- 마이그레이션 권한으로 실행한다. 기존 후기에서는 공개·동의 상태의 위반 건수만 읽는다.
with checks as (
  select
    exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.reviews'::regclass
        and attname = 'author_name_masked' and attnum > 0 and not attisdropped
    ) as column_exists,
    exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where (n.nspname, p.proname) in (
        ('public', 'release_shop_kcp_approval'),
        ('private', 'set_review_author_name_masked')
      )
    ) as function_name_exists,
    exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = 'public.reviews'::regclass
        and conname = 'reviews_published_requires_consent'
    ) or exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = 'public.reviews'::regclass and tgname = 'reviews_set_author_name_masked'
    ) as other_name_exists,
    (
      select count(*) = 2 from pg_catalog.pg_trigger
      where tgrelid = 'public.reviews'::regclass
        and tgname in ('reviews_protect_row', 'reviews_set_updated_at')
        and tgenabled = 'O'
    ) as existing_triggers_ok,
    (
      select count(*) from public.reviews
      where is_published is true and publish_consent is distinct from true
    ) as published_without_consent,
    (
      select relrowsecurity from pg_catalog.pg_class
      where oid = 'private.reservation_counters'::regclass
    ) as counter_rls_already_enabled
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when published_without_consent <> 0 then 'SECURITY_HARDENING_PUBLISHED_WITHOUT_CONSENT'
    when column_exists or function_name_exists or other_name_exists then 'SECURITY_HARDENING_NAME_COLLISION'
    when not existing_triggers_ok then 'SECURITY_HARDENING_UNEXPECTED_REVIEW_TRIGGERS'
    else 'SECURITY_HARDENING_PREFLIGHT_OK'
  end
) as result
from checks;
