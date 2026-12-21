-- 격리 PostgreSQL에서만 실행한다. 1단계와 2a를 적용한 뒤, 2b 적용 전에 사용한다.
begin;

-- 시작 시점의 표·열 ACL을 기록해 기존 서비스 역할 권한까지 그대로 돌아오는지 비교한다.
select pg_catalog.set_config('review_revoke_test.before_acl', (
  select pg_catalog.jsonb_build_array(c.relacl, (
    select pg_catalog.jsonb_agg(a.attacl order by a.attnum)
    from pg_catalog.pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  ))::text
  from pg_catalog.pg_class c where c.oid = 'public.reviews'::regclass
), true);

savepoint before_phase_two;

-- 기준 스키마의 열 단위 권한뿐 아니라 표 단위 권한도 철회되는지 검사한다.
grant select on public.reviews to public, anon, authenticated;

-- BEGIN EXACT MIGRATION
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
-- END EXACT MIGRATION

do $checks$
declare
  member_id constant uuid := '30adfd79-19ee-4d82-b15d-000000000001';
  admin_id constant uuid := '30adfd79-19ee-4d82-b15d-000000000002';
  counselor_id constant uuid := '30adfd79-19ee-4d82-b15d-000000000003';
  product_id constant uuid := '30adfd79-19ee-4d82-b15d-000000000004';
  reservation_id constant uuid := '30adfd79-19ee-4d82-b15d-000000000005';
  review_id uuid;
  admin_review record;
  browser_role text;
  denied_query text;
begin
  insert into auth.users (id) values (member_id), (admin_id);
  update public.profiles set role = 'admin' where id = admin_id;
  insert into public.counselors (id, slug, name, field, fields)
  values (counselor_id, 'reviews-author-revoke-fixture', '[테스트]', 'saju', array['saju']);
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
  values (counselor_id, member_id, '별가람', 5, '[테스트]', reservation_id, true)
  returning id into review_id;
  reset role;

  foreach browser_role in array array['anon', 'authenticated'] loop
    if browser_role = 'anon' then
      perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
    else
      perform pg_catalog.set_config('request.jwt.claim.sub', member_id::text, true);
    end if;
    execute pg_catalog.format('set local role %I', browser_role);

    if not exists (
      select r.id, r.counselor_id, r.product_id, r.author_name_masked, r.rating,
        r.body, r.is_published, r.created_at, r.updated_at
      from public.reviews r where r.id = review_id and r.author_name_masked = '별*람'
    ) then
      raise exception 'REVIEWS_AUTHOR_REVOKE_MASKED_SELECT_FAILED: %', browser_role;
    end if;

    foreach denied_query in array array[
      'select author_name from public.reviews where id = $1',
      'select * from public.reviews where id = $1',
      'select author_id, reservation_id, publish_consent, hidden_by_admin from public.reviews where id = $1'
    ] loop
      begin
        execute denied_query using review_id;
        raise exception 'REVIEWS_AUTHOR_REVOKE_UNEXPECTED_COLUMN_ACCESS: %', browser_role;
      exception when insufficient_privilege then
        null;
      end;
    end loop;
    reset role;
  end loop;

  set local role authenticated;
  update public.reviews set publish_consent = false where id = review_id;
  if not exists (
    select 1 from public.list_my_reviews() r where r.id = review_id and not r.is_published
  ) then
    raise exception 'REVIEWS_AUTHOR_REVOKE_OWNER_RPC_FAILED';
  end if;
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
    raise exception 'REVIEWS_AUTHOR_REVOKE_SERVICE_SELECT_FAILED';
  end if;
  reset role;

  set local role anon;
  if exists (select 1 from public.reviews where id = review_id) then
    raise exception 'REVIEWS_AUTHOR_REVOKE_PRIVATE_ROW_VISIBLE';
  end if;
  reset role;

  perform pg_catalog.set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  if not exists (
    select 1 from public.reviews where id = review_id and author_name_masked = '별*람'
  ) or exists (
    select 1 from public.list_my_reviews() r where r.id = review_id
  ) or pg_catalog.has_column_privilege('public.reviews', 'author_name', 'SELECT') then
    raise exception 'REVIEWS_AUTHOR_REVOKE_ADMIN_OR_OWNER_SCOPE_CHANGED';
  end if;
  reset role;
end;
$checks$;

rollback to savepoint before_phase_two;

do $verify_acl$
declare
  restored_acl jsonb;
begin
  select pg_catalog.jsonb_build_array(c.relacl, (
    select pg_catalog.jsonb_agg(a.attacl order by a.attnum)
    from pg_catalog.pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  )) into restored_acl
  from pg_catalog.pg_class c where c.oid = 'public.reviews'::regclass;

  if restored_acl is distinct from pg_catalog.current_setting('review_revoke_test.before_acl')::jsonb then
    raise exception 'REVIEWS_AUTHOR_REVOKE_ROLLBACK_ACL_NOT_RESTORED';
  end if;
end;
$verify_acl$;

rollback;

do $verify_rollback$
begin
  if not pg_catalog.has_column_privilege('anon', 'public.reviews', 'author_name', 'SELECT')
    or not pg_catalog.has_column_privilege('authenticated', 'public.reviews', 'author_name', 'SELECT')
    or exists (
      select 1 from public.reservations where id = '30adfd79-19ee-4d82-b15d-000000000005'
    ) or exists (
      select 1 from public.reviews where reservation_id = '30adfd79-19ee-4d82-b15d-000000000005'
    ) then
    raise exception 'REVIEWS_AUTHOR_REVOKE_ROLLBACK_NOT_RESTORED';
  end if;
end;
$verify_rollback$;

select 'REVIEWS_AUTHOR_REVOKE_ROLLBACK_OK' as result;
