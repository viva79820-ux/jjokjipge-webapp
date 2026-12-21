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
    pg_catalog.has_column_privilege('authenticated', 'public.reviews', 'author_name', 'SELECT') as authenticated_raw_select,
    pg_catalog.has_table_privilege('service_role', 'public.reviews', 'SELECT') as service_role_table_select,
    (
      select pg_catalog.jsonb_object_agg(
        a.attname, pg_catalog.has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT')
      )
      from pg_catalog.pg_attribute a
      where a.attrelid = 'public.reviews'::regclass
        and a.attnum > 0 and not a.attisdropped
    ) as service_role_column_select,
    (
      select coalesce(pg_catalog.jsonb_agg(a.attname order by a.attnum), '[]'::jsonb)
      from pg_catalog.pg_attribute a
      where a.attrelid = 'public.reviews'::regclass
        and a.attnum > 0 and not a.attisdropped
        and exists (
          select 1 from pg_catalog.aclexplode(a.attacl) acl
          where acl.grantee = 'service_role'::regrole and acl.privilege_type = 'SELECT'
        )
    ) as service_role_direct_column_select
), prerequisites as (
  select checks.*,
    service_role_direct_column_select ?& array[
      'id', 'counselor_id', 'product_id', 'rating', 'body', 'created_at',
      'author_name', 'is_published', 'publish_consent', 'updated_at'
    ] as service_role_grant_ready
  from checks
)
select pg_catalog.to_jsonb(prerequisites) || pg_catalog.jsonb_build_object(
  'code', case
    when not phase_one_ready then 'REVIEWS_AUTHOR_REVOKE_PHASE_ONE_REQUIRED'
    when not service_role_grant_ready then 'REVIEWS_AUTHOR_REVOKE_SERVICE_ROLE_GRANT_REQUIRED'
    when anon_raw_select and authenticated_raw_select then 'REVIEWS_AUTHOR_REVOKE_PREFLIGHT_OK'
    when not anon_raw_select and not authenticated_raw_select then 'REVIEWS_AUTHOR_REVOKE_ALREADY_APPLIED'
    else 'REVIEWS_AUTHOR_REVOKE_UNEXPECTED_GRANTS'
  end
) as result
from prerequisites;
