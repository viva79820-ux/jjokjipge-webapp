-- 권한과 스키마만 읽는다. 화면 전환의 운영 반영 여부는 이 SQL로 판정할 수 없다.
with checks as (
  select
    exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.reviews'::regclass
        and attname = 'author_name_masked' and attnum > 0 and not attisdropped and attnotnull
    ) and exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = 'public.reviews'::regclass
        and conname = 'reviews_published_requires_consent' and convalidated
    ) as phase_one_ready,
    pg_catalog.has_table_privilege('anon', 'public.reviews', 'SELECT') as anon_table_select,
    pg_catalog.has_table_privilege('authenticated', 'public.reviews', 'SELECT') as authenticated_table_select,
    pg_catalog.has_column_privilege('anon', 'public.reviews', 'author_name', 'SELECT') as anon_raw_select,
    pg_catalog.has_column_privilege('authenticated', 'public.reviews', 'author_name', 'SELECT') as authenticated_raw_select
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not phase_one_ready then 'REVIEWS_AUTHOR_REVOKE_PHASE_ONE_REQUIRED'
    when anon_raw_select and authenticated_raw_select then 'REVIEWS_AUTHOR_REVOKE_PREFLIGHT_OK'
    when not anon_raw_select and not authenticated_raw_select then 'REVIEWS_AUTHOR_REVOKE_ALREADY_APPLIED'
    else 'REVIEWS_AUTHOR_REVOKE_UNEXPECTED_GRANTS'
  end
) as result
from checks;
