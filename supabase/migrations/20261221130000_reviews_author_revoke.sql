-- 1단계 마이그레이션과 후기 화면 전환이 모두 운영에 반영된 뒤에만 적용한다.
-- 공개 화면은 마스킹 열을, 관리자·회원은 서버에서 권한을 확인한 원본 이름 조회를 사용해야 한다.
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
