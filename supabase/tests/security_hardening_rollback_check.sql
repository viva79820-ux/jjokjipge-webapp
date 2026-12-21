-- 격리 PostgreSQL에서만 실행한다. 기존 스키마에는 1단계가 적용되지 않아야 한다.
begin;

-- BEGIN REVIEW FIXTURES
insert into auth.users (id) values
  ('713db2fb-cbd3-4267-81dc-000000000001'),
  ('713db2fb-cbd3-4267-81dc-000000000002');
update public.profiles set role = 'admin' where id = '713db2fb-cbd3-4267-81dc-000000000002';

insert into public.counselors (id, slug, name, field, fields)
values ('713db2fb-cbd3-4267-81dc-000000000003', 'security-hardening-fixture', '[테스트]', 'saju', array['saju']);
insert into public.consult_products (id, counselor_id, name, minutes, price)
values ('713db2fb-cbd3-4267-81dc-000000000004', '713db2fb-cbd3-4267-81dc-000000000003', '[테스트]', 30, 1000);

insert into public.reservations (
  id, user_id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
  customer_name, customer_phone, customer_email, payment_method, status
)
values ('713db2fb-cbd3-4267-81dc-000000000005', '713db2fb-cbd3-4267-81dc-000000000001',
  '713db2fb-cbd3-4267-81dc-000000000003', '713db2fb-cbd3-4267-81dc-000000000004',
  '[테스트]', 30, 1000, now(), now() + interval '30 minutes',
  U&'\3000별가람\00A0', '010-0000-0000', 'fixture@example.invalid', 'bank_transfer', 'completed');

select pg_catalog.set_config('request.jwt.claim.sub', '713db2fb-cbd3-4267-81dc-000000000001', true);
insert into public.reviews (
  id, counselor_id, author_id, author_name, rating, body, reservation_id, publish_consent, updated_at
)
values (
  '713db2fb-cbd3-4267-81dc-000000000007', '713db2fb-cbd3-4267-81dc-000000000003',
  '713db2fb-cbd3-4267-81dc-000000000001', U&'\3000별가람\00A0', 5, '[테스트] 기존 후기',
  '713db2fb-cbd3-4267-81dc-000000000005', false, '2026-01-01 00:00:00+00'
);
select pg_catalog.set_config('request.jwt.claim.sub', '', true);
-- END REVIEW FIXTURES

-- BEGIN EXACT MIGRATION
-- 마스킹 열을 추가하되 기존 후기 조회 권한은 화면 전환까지 유지한다.
do $preflight$
declare
  violation_count bigint;
begin
  lock table public.reviews in access exclusive mode;

  select count(*) into violation_count
  from public.reviews
  where is_published is true and publish_consent is distinct from true;

  if violation_count <> 0 then
    raise exception 'SECURITY_HARDENING_PUBLISHED_WITHOUT_CONSENT: %', violation_count;
  end if;

  -- 채우기 전후에 기존 트리거를 일반 활성 상태 그대로 유지한다.
  if (
    select count(*) from pg_catalog.pg_trigger
    where tgrelid = 'public.reviews'::regclass
      and tgname in ('reviews_protect_row', 'reviews_set_updated_at')
      and tgenabled = 'O'
  ) <> 2 then
    raise exception 'SECURITY_HARDENING_UNEXPECTED_REVIEW_TRIGGERS';
  end if;
end;
$preflight$;

alter table public.reviews
  add constraint reviews_published_requires_consent
    check (not is_published or (publish_consent is not null and publish_consent = true)),
  add column author_name_masked text;

create function private.set_review_author_name_masked()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- ECMAScript String.trim()의 공백과 줄바꿈 문자. PostgreSQL 기본 trim과 다르다.
  name text := pg_catalog.btrim(new.author_name,
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  size integer := pg_catalog.char_length(name);
begin
  new.author_name_masked := case
    when size = 0 then '*'
    when size <= 2 then pg_catalog.left(name, 1) || '*'
    else pg_catalog.left(name, 1)
      || pg_catalog.repeat('*', size - 2)
      || pg_catalog.right(name, 1)
  end;
  return new;
end;
$$;

revoke all on function private.set_review_author_name_masked()
from public, anon, authenticated, service_role;

create trigger reviews_set_author_name_masked
before insert or update on public.reviews
for each row execute function private.set_review_author_name_masked();

-- 새 열만 채운다. 기존 회원 확인과 수정 시각 트리거는 같은 트랜잭션에서 복원한다.
alter table public.reviews
  disable trigger reviews_protect_row,
  disable trigger reviews_set_updated_at;

update public.reviews set author_name_masked = null;

alter table public.reviews
  enable trigger reviews_protect_row,
  enable trigger reviews_set_updated_at,
  alter column author_name_masked set not null;

grant select (author_name_masked) on public.reviews to anon, authenticated;

alter table private.reservation_counters enable row level security;

create function public.release_shop_kcp_approval(p_order_no text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders
  set kcp_approval_started_at = null
  where kcp_order_no = p_order_no
    and status = 'pending_payment'
    and kcp_tno is null
    and kcp_approval_started_at is not null;
  return found;
end;
$$;

revoke all on function public.release_shop_kcp_approval(text)
from public, anon, authenticated, service_role;
grant execute on function public.release_shop_kcp_approval(text) to service_role;

-- 되돌리기: 2단계와 이 열·함수를 쓰는 화면/호출을 먼저 되돌린 뒤 한 트랜잭션에서 실행한다.
-- drop function public.release_shop_kcp_approval(text);
-- alter table private.reservation_counters disable row level security; -- 적용 전에 꺼져 있던 경우만
-- drop trigger reviews_set_author_name_masked on public.reviews;
-- drop function private.set_review_author_name_masked();
-- alter table public.reviews
--   drop column author_name_masked,
--   drop constraint reviews_published_requires_consent;
-- END EXACT MIGRATION

-- 실제 트리거를 테스트 전용 표에 붙여 기반 표에서 허용하지 않는 빈 이름까지 대조한다.
create temporary table security_hardening_mask_cases (
  author_name text,
  author_name_masked text,
  expected text
) on commit drop;

create trigger security_hardening_test_mask
before insert or update on pg_temp.security_hardening_mask_cases
for each row execute function private.set_review_author_name_masked();

insert into pg_temp.security_hardening_mask_cases (author_name, expected)
select entry ->> 0, entry ->> 1
from pg_catalog.jsonb_array_elements($mask_cases$[
  ["", "*"],
  [" \t\n　", "*"],
  ["별", "별*"],
  ["천사", "천*"],
  ["  홍길동  ", "홍*동"],
  ["\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff별\ufeff", "별*"],
  ["\u0085가\u180e", "\u0085*\u180e"],
  ["😀", "😀*"],
  ["😀한", "😀*"],
  ["😀한😀", "😀*😀"],
  ["e\u0301 나", "e**나"],
  ["A 👩‍💻 Z", "A*****Z"]
]$mask_cases$::jsonb) as cases(entry);

update pg_temp.security_hardening_mask_cases set author_name_masked = '변조';

do $reviews$
declare
  got_constraint text;
  existing_id constant uuid := '713db2fb-cbd3-4267-81dc-000000000007';
  new_id uuid;
begin
  if exists (
    select 1 from pg_temp.security_hardening_mask_cases
    where author_name_masked is distinct from expected
  ) or not exists (
    select 1 from public.reviews
    where id = existing_id and author_name_masked = '별*람' and not is_published
      and updated_at = '2026-01-01 00:00:00+00'
  ) then
    raise exception 'SECURITY_HARDENING_MASK_OR_BACKFILL_FAILED';
  end if;

  perform pg_catalog.set_config('request.jwt.claim.sub', '713db2fb-cbd3-4267-81dc-000000000002', true);
  set local role authenticated;
  begin
    update public.reviews set is_published = true where id = existing_id;
    raise exception 'SECURITY_HARDENING_PUBLISHED_WITHOUT_CONSENT_ACCEPTED';
  exception when check_violation then
    get stacked diagnostics got_constraint = constraint_name;
    if got_constraint is distinct from 'reviews_published_requires_consent' then
      raise;
    end if;
  end;
  reset role;

  -- 새 예약번호가 RLS 활성화 뒤에도 발급되고, 회원이 동의한 후기는 공개된다.
  insert into public.reservations (
    id, user_id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, status
  ) values (
    '713db2fb-cbd3-4267-81dc-000000000008', '713db2fb-cbd3-4267-81dc-000000000001',
    '713db2fb-cbd3-4267-81dc-000000000003', '713db2fb-cbd3-4267-81dc-000000000004',
    '[테스트]', 30, 1000, now(), now() + interval '30 minutes',
    '😀한림', '010-0000-0000', 'fixture@example.invalid', 'bank_transfer', 'completed'
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', '713db2fb-cbd3-4267-81dc-000000000001', true);
  set local role authenticated;
  insert into public.reviews (counselor_id, author_id, author_name, rating, body, reservation_id, publish_consent)
  values (
    '713db2fb-cbd3-4267-81dc-000000000003', '713db2fb-cbd3-4267-81dc-000000000001',
    '😀한림', 5, '[테스트] 새 후기', '713db2fb-cbd3-4267-81dc-000000000008', true
  ) returning id into new_id;
  update public.reviews set body = '[테스트] 수정' where id = new_id;
  if not exists (
    select 1 from public.reviews
    where id = new_id and author_name_masked = '😀*림' and is_published and body = '[테스트] 수정'
  ) then
    raise exception 'SECURITY_HARDENING_REVIEW_WRITE_FAILED';
  end if;
  reset role;

  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  if not exists (
    select 1 from public.reviews
    where id = new_id and author_name = '😀한림' and author_name_masked = '😀*림'
  ) or exists (
    select 1 from public.reviews where id = existing_id
  ) then
    raise exception 'SECURITY_HARDENING_REVIEW_READ_CHANGED';
  end if;
  reset role;
end;
$reviews$;

do $release$
declare
  fn constant regprocedure := 'public.release_shop_kcp_approval(text)'::regprocedure;
  pending_id constant uuid := '713db2fb-cbd3-4267-81dc-000000000011';
  paid_id constant uuid := '713db2fb-cbd3-4267-81dc-000000000012';
  cancelled_id constant uuid := '713db2fb-cbd3-4267-81dc-000000000013';
  pending_no text := 's' || replace(pending_id::text, '-', '');
  paid_no text := 's' || replace(paid_id::text, '-', '');
  cancelled_no text := 's' || replace(cancelled_id::text, '-', '');
  test_role text;
begin
  if not exists (
    select 1 from pg_catalog.pg_class
    where oid = 'private.reservation_counters'::regclass and relrowsecurity
  ) or exists (
    select 1 from pg_catalog.pg_policy where polrelid = 'private.reservation_counters'::regclass
  ) then
    raise exception 'SECURITY_HARDENING_COUNTER_RLS_FAILED';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid = fn and p.prosecdef and p.proconfig @> array['search_path=""']
      and not exists (
        select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
        where a.grantee not in (p.proowner, 'service_role'::regrole)
          and a.privilege_type = 'EXECUTE'
      )
  ) then
    raise exception 'SECURITY_HARDENING_RELEASE_ACL_FAILED';
  end if;

  insert into public.orders (
    id, request_key, customer_name, customer_phone, customer_email, postal_code, address_line1,
    subtotal, shipping_fee, total, payment_method, status, kcp_order_no, payment_confirmed_at,
    kcp_tno, kcp_approval_started_at
  )
  select id, id, '[테스트]', '010-0000-0000', 'fixture@example.invalid', '12345', '[테스트]',
    1000, 0, 1000, 'kcp_test', status, order_no, case when tno is not null then now() end, tno, now()
  from (values
    (pending_id, 'pending_payment', pending_no, null),
    (paid_id, 'payment_confirmed', paid_no, 'fixture-tno'),
    (cancelled_id, 'cancelled', cancelled_no, null)
  ) as fixture(id, status, order_no, tno);

  foreach test_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(test_role, fn, 'EXECUTE') then
      raise exception 'SECURITY_HARDENING_RELEASE_EXECUTE_GRANTED: %', test_role;
    end if;
    execute pg_catalog.format('set local role %I', test_role);
    begin
      perform public.release_shop_kcp_approval(pending_no);
      raise exception 'SECURITY_HARDENING_RELEASE_UNEXPECTED_ACCESS';
    exception when insufficient_privilege then
      null;
    end;
    reset role;
  end loop;

  set local role service_role;
  if public.release_shop_kcp_approval(pending_no) is distinct from true then
    raise exception 'SECURITY_HARDENING_RELEASE_NO_CHANGE';
  end if;
  if public.release_shop_kcp_approval(pending_no) is distinct from false
    or public.release_shop_kcp_approval(paid_no) is distinct from false
    or public.release_shop_kcp_approval(cancelled_no) is distinct from false
    or public.release_shop_kcp_approval('missing') is distinct from false
  then
    raise exception 'SECURITY_HARDENING_RELEASE_CHANGED_INELIGIBLE_ROW';
  end if;
  reset role;

  if not exists (
    select 1 from public.orders
    where id = pending_id and kcp_approval_started_at is null and status = 'pending_payment'
  ) or (
    select count(*) from public.orders
    where id in (paid_id, cancelled_id) and kcp_approval_started_at = now()
  ) <> 2 then
    raise exception 'SECURITY_HARDENING_RELEASE_WRONG_STATE';
  end if;
end;
$release$;

rollback;

do $verify_rollback$
begin
  if pg_catalog.to_regprocedure('public.release_shop_kcp_approval(text)') is not null
    or pg_catalog.to_regprocedure('private.set_review_author_name_masked()') is not null
    or exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.reviews'::regclass
        and attname = 'author_name_masked' and attnum > 0 and not attisdropped
    ) or exists (
      select 1 from public.reviews where id = '713db2fb-cbd3-4267-81dc-000000000007'
    ) or exists (
      select 1 from public.orders where id = '713db2fb-cbd3-4267-81dc-000000000011'
    ) then
    raise exception 'SECURITY_HARDENING_ROLLBACK_LEFT_TRACES';
  end if;
end;
$verify_rollback$;

select 'SECURITY_HARDENING_ROLLBACK_OK' as result;
