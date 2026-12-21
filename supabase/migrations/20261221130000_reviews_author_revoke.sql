-- 1단계, 2a 서비스 역할 조회 권한, 후기 화면 전환이 모두 운영에 반영된 뒤에만 적용한다.
-- 공개 화면과 내 후기는 마스킹 열을, 권한을 확인한 관리자 서버만 원본 이름을 사용한다.
do $prerequisite$
begin
  if not exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = 'public.reviews'::regclass
      and attname = 'author_name_masked' and attnum > 0 and not attisdropped and attnotnull
  ) or not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.reviews'::regclass
      and conname = 'reviews_published_requires_consent' and convalidated
  ) then
    raise exception 'REVIEWS_AUTHOR_REVOKE_PHASE_ONE_REQUIRED';
  end if;

  -- 표 단위나 PUBLIC에서 상속된 권한이 아닌, 2a의 직접 열 권한을 확인한다.
  if not array[
    'id', 'counselor_id', 'product_id', 'rating', 'body', 'created_at',
    'author_name', 'is_published', 'publish_consent', 'updated_at'
  ] <@ array(
    select a.attname::text
    from pg_catalog.pg_attribute a
    cross join pg_catalog.aclexplode(a.attacl) acl
    where a.attrelid = 'public.reviews'::regclass
      and a.attnum > 0 and not a.attisdropped
      and acl.grantee = 'service_role'::regrole and acl.privilege_type = 'SELECT'
  ) then
    raise exception 'REVIEWS_AUTHOR_REVOKE_SERVICE_ROLE_GRANT_REQUIRED';
  end if;
end;
$prerequisite$;

-- 표 단위 권한을 없애도 기존 열 단위 권한은 남으므로 원본 이름을 별도로 철회한다.
revoke select on public.reviews from public, anon, authenticated;
revoke select (author_name) on public.reviews from public, anon, authenticated;

-- 기존 공개 범위를 넓히지 않는다. 작성자·예약 식별자와 동의 정보는 기존대로 제외한다.
grant select (
  id,
  counselor_id,
  product_id,
  author_name_masked,
  rating,
  body,
  is_published,
  created_at,
  updated_at
) on public.reviews to anon, authenticated;

do $verify_grants$
declare
  browser_role text;
begin
  foreach browser_role in array array['anon', 'authenticated'] loop
    if pg_catalog.has_column_privilege(browser_role, 'public.reviews', 'author_name', 'SELECT')
      or pg_catalog.has_table_privilege(browser_role, 'public.reviews', 'SELECT')
    then
      raise exception 'REVIEWS_AUTHOR_REVOKE_PRIVILEGE_REMAINS: %', browser_role;
    end if;
  end loop;
end;
$verify_grants$;

-- 되돌리기: 기존 브라우저의 원본 이름 조회를 복원한다. 2a의 서비스 역할 권한은 그대로 둔다.
-- grant select (author_name) on public.reviews to anon, authenticated;
