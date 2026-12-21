-- 격리 PostgreSQL에서만 실행한다. 1단계 적용 뒤, 2a 적용 전에 사용한다.
begin;

create temporary view reviews_service_select_test_acl as
select
  pg_catalog.jsonb_build_array(c.relacl, (
    select pg_catalog.jsonb_agg(a.attacl order by a.attnum)
    from pg_catalog.pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  )) as full_acl,
  (
    select pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_array(
        browser.name, a.attname,
        pg_catalog.has_column_privilege(browser.name, a.attrelid, a.attnum, 'SELECT')
      ) order by browser.name, a.attnum
    )
    from (values ('anon'), ('authenticated')) as browser(name)
    cross join pg_catalog.pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  ) as browser_select
from pg_catalog.pg_class c where c.oid = 'public.reviews'::regclass;

create temporary table reviews_service_select_test_before on commit drop as
select * from pg_temp.reviews_service_select_test_acl;

savepoint before_service_role_grant;

-- BEGIN EXACT MIGRATION
-- 1단계 뒤, 후기 화면 전환 전에 적용한다. 손님·회원의 조회 권한은 그대로 둔다.
-- 관리자 후기 목록과 공개 동의 확인에 필요한 열만 추가한다.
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

-- 되돌리기: 사전 검사에서 직접 부여되지 않았던 열만 아래 예시에서 골라 철회한다.
-- 이전 후기 화면으로 먼저 되돌린 뒤 실행한다.
-- revoke select (id, counselor_id, product_id, rating, body, created_at,
--   author_name, is_published, publish_consent, updated_at) on public.reviews from service_role;
-- END EXACT MIGRATION

do $checks$
declare
  member_id constant uuid := '73e5390e-8e1d-4072-8158-000000000001';
  counselor_id constant uuid := '73e5390e-8e1d-4072-8158-000000000002';
  product_id constant uuid := '73e5390e-8e1d-4072-8158-000000000003';
  reservation_id constant uuid := '73e5390e-8e1d-4072-8158-000000000004';
  review_id uuid;
  admin_review record;
begin
  if (select browser_select from pg_temp.reviews_service_select_test_acl)
    is distinct from (select browser_select from pg_temp.reviews_service_select_test_before)
  then
    raise exception 'REVIEWS_SERVICE_ROLE_SELECT_BROWSER_GRANTS_CHANGED';
  end if;

  insert into auth.users (id) values (member_id);
  insert into public.counselors (id, slug, name, field, fields)
  values (counselor_id, 'reviews-service-role-select-fixture', '[테스트]', 'saju', array['saju']);
  insert into public.consult_products (id, counselor_id, name, minutes, price)
  values (product_id, counselor_id, '[테스트]', 30, 1000);
  insert into public.reservations (
    id, user_id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, status
  ) values (
    reservation_id, member_id, counselor_id, product_id, '[테스트]', 30, 1000,
    now(), now() + interval '30 minutes', '별가람', '010-0000-0000',
    'fixture@example.invalid', 'bank_transfer', 'completed'
  );

  perform pg_catalog.set_config('request.jwt.claim.sub', member_id::text, true);
  set local role authenticated;
  insert into public.reviews (counselor_id, author_id, author_name, rating, body, reservation_id, publish_consent)
  values (counselor_id, member_id, '별가람', 5, '[테스트]', reservation_id, false)
  returning id into review_id;
  reset role;

  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  set local role service_role;
  select r.id, r.counselor_id, r.product_id, r.rating, r.body, r.created_at,
    r.author_name, r.is_published, r.publish_consent, r.updated_at
  into admin_review
  from public.reviews r where r.id = review_id;
  if not found or admin_review.author_name is distinct from '별가람'
    or admin_review.is_published is distinct from false
    or admin_review.publish_consent is distinct from false
  then
    raise exception 'REVIEWS_SERVICE_ROLE_SELECT_ADMIN_READ_FAILED';
  end if;
  reset role;
end;
$checks$;

rollback to savepoint before_service_role_grant;

do $verify_acl$
begin
  if (select full_acl from pg_temp.reviews_service_select_test_acl)
    is distinct from (select full_acl from pg_temp.reviews_service_select_test_before)
  then
    raise exception 'REVIEWS_SERVICE_ROLE_SELECT_ROLLBACK_ACL_NOT_RESTORED';
  end if;
end;
$verify_acl$;

rollback;

do $verify_rollback$
begin
  if exists (
    select 1 from public.reservations where id = '73e5390e-8e1d-4072-8158-000000000004'
  ) or exists (
    select 1 from public.reviews where reservation_id = '73e5390e-8e1d-4072-8158-000000000004'
  ) then
    raise exception 'REVIEWS_SERVICE_ROLE_SELECT_ROLLBACK_FIXTURE_REMAINS';
  end if;
end;
$verify_rollback$;

select 'REVIEWS_SERVICE_ROLE_SELECT_ROLLBACK_OK' as result;
