-- 권한과 스키마만 읽는다. 열 ACL의 직접 부여 여부는 되돌리기에 사용한다.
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
    pg_catalog.has_column_privilege('anon', 'public.reviews', 'author_name', 'SELECT') as anon_raw_select,
    pg_catalog.has_column_privilege('authenticated', 'public.reviews', 'author_name', 'SELECT') as authenticated_raw_select,
    pg_catalog.has_table_privilege('service_role', 'public.reviews', 'SELECT') as service_role_table_select,
    (
      select pg_catalog.jsonb_object_agg(
        a.attname, pg_catalog.has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT')
      )
      from pg_catalog.pg_attribute a
      where a.attrelid = 'public.reviews'::regclass and a.attnum > 0 and not a.attisdropped
    ) as service_role_column_select,
    (
      select coalesce(pg_catalog.jsonb_agg(a.attname order by a.attnum), '[]'::jsonb)
      from pg_catalog.pg_attribute a
      where a.attrelid = 'public.reviews'::regclass and a.attnum > 0 and not a.attisdropped
        and exists (
          select 1 from pg_catalog.aclexplode(a.attacl) acl
          where acl.grantee = 'service_role'::regrole and acl.privilege_type = 'SELECT'
        )
    ) as service_role_direct_column_select
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not phase_one_ready then 'REVIEWS_SERVICE_ROLE_SELECT_PHASE_ONE_REQUIRED'
    when not anon_raw_select or not authenticated_raw_select then 'REVIEWS_SERVICE_ROLE_SELECT_UNEXPECTED_BROWSER_GRANTS'
    else 'REVIEWS_SERVICE_ROLE_SELECT_PREFLIGHT_OK'
  end
) as result
from checks;
