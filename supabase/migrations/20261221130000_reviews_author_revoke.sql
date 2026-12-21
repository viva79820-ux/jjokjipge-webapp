-- 1단계 마이그레이션과 후기 화면 전환이 모두 운영에 반영된 뒤에만 적용한다.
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

-- 관리자 후기 목록과 공개 동의 확인에 필요한 열만 더한다. 기존 권한은 철회하지 않는다.
grant select (
  id,
  counselor_id,
  product_id,
  rating,
  body,
  created_at,
  author_name,
  is_published,
  publish_consent,
  updated_at
) on public.reviews to service_role;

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

-- 되돌리기: 1단계 적용 직후 권한으로 복원한다. 원본 이름이 다시 공개 조회 가능해진다.
-- grant select (author_name) on public.reviews to anon, authenticated;
-- service_role은 적용 전 권한 기록을 기준으로 이번에 새로 추가한 열 권한만 철회한다.
