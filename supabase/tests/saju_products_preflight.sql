-- AI 사주 결과지 상품 테이블이 아직 없는 DB에서 전체 실행한다.
-- 마지막 SQLSTATE P0001과 SAJU_PRODUCTS_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외 DETAIL의 baseline JSON을 별도로 보관한 뒤 롤백 확인 SQL에 입력한다.
-- 관리자는 기존 관리자 profile을 쓴다. 일반 회원은 같은 트랜잭션의 임시 auth.users다.
-- 임시 계정은 고정 UUID와 example.invalid 메일이며, profile은 가입 트리거가 만들면 그대로 쓰고 없으면 role=user로 넣는다.
-- 원본 보존 검사 전에 임시 사용자·profile을 지우고, 성공 예외로 트랜잭션 전체를 롤백한다.
-- 실제 계정·profile·기존 업무 행은 바꾸지 않는다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

do $preflight$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_products') is not null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ALREADY_EXISTS';
  end if;

  if to_regclass('public.profiles') is null then
    missing := array_append(missing, 'public.profiles');
  end if;
  if to_regclass('auth.users') is null then
    missing := array_append(missing, 'auth.users');
  end if;
  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
  end if;
  if to_regrole('anon') is null then
    missing := array_append(missing, 'anon');
  end if;
  if to_regrole('authenticated') is null then
    missing := array_append(missing, 'authenticated');
  end if;
  if to_regrole('service_role') is null then
    missing := array_append(missing, 'service_role');
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not exists (select 1 from public.profiles where role = 'admin') then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: 기존 관리자 profile 필요';
  end if;

  if exists (
    select 1
    from auth.users
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
      or email = 'saju-products-member@example.invalid'
  )
  or exists (
    select 1
    from public.profiles
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
  )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: 임시 검사 계정을 만들 수 없습니다';
  end if;
end;
$preflight$;

-- BEGIN EXACT SNAPSHOT
create or replace function pg_temp.saju_products_snapshot()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $snapshot$
declare
  state jsonb := '{}'::jsonb;
  component jsonb;
begin
  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.profiles t;
  state := state || jsonb_build_object('profiles_rows', component);

  select jsonb_build_object(
    'columns', (
      select md5(coalesce(string_agg(md5(to_jsonb(s)::text), '' order by s.attnum), ''))
      from (
        select
          a.attnum,
          a.attname,
          format_type(a.atttypid, a.atttypmod) as data_type,
          a.attnotnull,
          pg_get_expr(d.adbin, d.adrelid) as default_expression
        from pg_attribute a
        left join pg_attrdef d
          on d.adrelid = a.attrelid
          and d.adnum = a.attnum
        where a.attrelid = 'public.profiles'::regclass
          and a.attnum > 0
          and not a.attisdropped
      ) s
    ),
    'policies', (
      select md5(coalesce(string_agg(md5(to_jsonb(p)::text), '' order by p.policyname), ''))
      from pg_policies p
      where p.schemaname = 'public'
        and p.tablename = 'profiles'
    )
  )
  into component;
  state := state || jsonb_build_object('profiles_catalog', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(u)::text), '' order by u.id::text), ''))
  )
  into component
  from auth.users u;
  state := state || jsonb_build_object('auth_users', component);

  return state;
end;
$snapshot$;
-- END EXACT SNAPSHOT

create temporary table saju_products_baseline as
select jsonb_build_object(
  'format', 'saju-products-preflight-v1',
  'eligible', true,
  'state', pg_temp.saju_products_snapshot()
) as snapshot;

-- BEGIN EXACT MIGRATION
-- AI 사주 결과지 상품은 두 개로 고정한다. 화면 노출은 is_visible로만 바꾼다.
-- 상품 이름에는 연도를 넣지 않는다. 연도는 화면이 붙인다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_products') is not null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ALREADY_EXISTS';
  end if;

  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
  end if;
  if to_regrole('anon') is null then
    missing := array_append(missing, 'anon');
  end if;
  if to_regrole('authenticated') is null then
    missing := array_append(missing, 'authenticated');
  end if;
  if to_regrole('service_role') is null then
    missing := array_append(missing, 'service_role');
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;
end;
$prerequisite$;

create table public.saju_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null
    constraint saju_products_slug_key unique
    constraint saju_products_slug_check
      check (slug ~ '^[a-z0-9-]{1,50}$'),
  name text not null
    constraint saju_products_name_check
      check (
        name = btrim(name)
        and name ~ '[^[:space:]]'
        and char_length(name) <= 60
      ),
  character_key text not null
    constraint saju_products_character_key_check
      check (character_key in ('mago', 'seonnyeo', 'todak')),
  summary text not null default ''
    constraint saju_products_summary_check
      check (char_length(summary) <= 500),
  list_price integer
    constraint saju_products_list_price_check
      check (list_price is null or list_price >= 1),
  price integer not null
    constraint saju_products_price_check
      check (price between 1 and 10000000),
  toc jsonb not null default '[]'::jsonb
    constraint saju_products_toc_check
      check (
        jsonb_typeof(toc) = 'array'
        and jsonb_array_length(toc) <= 10
      ),
  is_visible boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.saju_products enable row level security;

create trigger saju_products_set_updated_at
before update on public.saju_products
for each row execute function private.set_updated_at();

create policy saju_products_select_visible_or_admin
on public.saju_products
for select
to anon, authenticated
using (is_visible or (select private.is_admin()));

create policy saju_products_update_admin
on public.saju_products
for update
to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

revoke all on public.saju_products
from public, anon, authenticated, service_role;

grant select on public.saju_products
to anon, authenticated, service_role;

grant update (
  name,
  summary,
  list_price,
  price,
  toc,
  is_visible,
  sort_order
) on public.saju_products to authenticated;

insert into public.saju_products (
  slug,
  name,
  character_key,
  summary,
  list_price,
  price,
  toc,
  is_visible,
  sort_order
)
values
  (
    'love-marriage',
    '연애·결혼 사주',
    'seonnyeo',
    '',
    79000,
    39800,
    '["배우자 상과 끌리는 이성","인연이 오는 시기","반복되는 갈등과 해결","결혼 준비","궁합과 관계 흐름"]'::jsonb,
    false,
    1
  ),
  (
    'newyear',
    '신년 종합운',
    'mago',
    '',
    89000,
    39800,
    '["달마다의 흐름","재물과 소비","직업·학업·이직","대인관계와 귀인","개운과 분기별 할 일"]'::jsonb,
    false,
    2
  );
-- END EXACT MIGRATION

create temporary table saju_product_actors (
  kind text primary key,
  id uuid not null unique
);
insert into saju_product_actors (kind, id)
select 'admin', id
from public.profiles
where role = 'admin'
order by id
limit 1;
insert into saju_product_actors (kind, id)
values ('member', '5a3a0000-0000-4000-8000-000000000001');

insert into auth.users (id, email)
values (
  '5a3a0000-0000-4000-8000-000000000001',
  'saju-products-member@example.invalid'
);

insert into public.profiles (id, role)
select actor.id, 'user'
from saju_product_actors as actor
where actor.kind = 'member'
  and not exists (
    select 1
    from public.profiles as profile
    where profile.id = actor.id
  );

do $temp_profile$
begin
  if (
    select count(*)
    from public.profiles as profile
    join saju_product_actors as actor on actor.id = profile.id
    where actor.kind = 'member'
      and profile.role = 'user'
  ) <> 1
  or (select count(*) from saju_product_actors) <> 2
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: 임시 일반 회원 profile 필요';
  end if;
end;
$temp_profile$;

create function pg_temp.saju_products_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception 'SAJU_PRODUCTS_ASSERT_FAILED: %', label;
  end if;
end;
$$;

create function pg_temp.saju_products_expected_error(
  command text,
  expected_state text,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate <> expected_state then
      raise;
    end if;
    return;
  end;
  raise exception 'SAJU_PRODUCTS_EXPECTED_ERROR_MISSING: %', label;
end;
$$;

create function pg_temp.saju_products_no_rows(command text, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  affected integer;
begin
  execute command;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'SAJU_PRODUCTS_EXPECTED_NO_ROWS: % (% rows)', label, affected;
  end if;
end;
$$;

grant select on saju_product_actors to anon, authenticated, service_role;
grant execute on function pg_temp.saju_products_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_products_expected_error(text, text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_products_no_rows(text, text)
to anon, authenticated, service_role;

select pg_temp.saju_products_assert(
  (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_products'::regclass
  )
  and exists (
    select 1
    from pg_trigger
    where tgrelid = 'public.saju_products'::regclass
      and tgname = 'saju_products_set_updated_at'
      and not tgisinternal
      and pg_get_triggerdef(oid) ilike '%private.set_updated_at%'
  ),
  'RLS와 updated_at 트리거'
);
select pg_temp.saju_products_assert(
  (
    select count(*) = 7
    from pg_constraint
    where conrelid = 'public.saju_products'::regclass
      and contype = 'c'
      and conname in (
        'saju_products_slug_check',
        'saju_products_name_check',
        'saju_products_character_key_check',
        'saju_products_summary_check',
        'saju_products_list_price_check',
        'saju_products_price_check',
        'saju_products_toc_check'
      )
  )
  and exists (
    select 1
    from pg_constraint
    where conrelid = 'public.saju_products'::regclass
      and contype = 'u'
      and conname = 'saju_products_slug_key'
  ),
  '검사 제약과 slug 고유'
);
select pg_temp.saju_products_assert(
  (
    select count(*) = 2
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_products'
  )
  and exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_products'
      and policyname = 'saju_products_select_visible_or_admin'
      and cmd = 'SELECT'
      and roles @> array['anon', 'authenticated']::name[]
      and roles <@ array['anon', 'authenticated']::name[]
      and qual ilike '%is_visible%'
      and qual ilike '%is_admin%'
  )
  and exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_products'
      and policyname = 'saju_products_update_admin'
      and cmd = 'UPDATE'
      and roles = array['authenticated']::name[]
      and qual ilike '%is_admin%'
      and with_check ilike '%is_admin%'
  )
  and not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_products'
      and cmd in ('INSERT', 'DELETE', 'ALL')
  ),
  '조회·수정 정책만 있음'
);
select pg_temp.saju_products_assert(
  has_table_privilege('anon', 'public.saju_products', 'SELECT')
  and has_table_privilege('anon', 'public.saju_products', 'INSERT') is not true
  and has_table_privilege('anon', 'public.saju_products', 'UPDATE') is not true
  and has_table_privilege('anon', 'public.saju_products', 'DELETE') is not true
  and has_table_privilege('authenticated', 'public.saju_products', 'SELECT')
  and has_table_privilege('authenticated', 'public.saju_products', 'INSERT') is not true
  and has_table_privilege('authenticated', 'public.saju_products', 'DELETE') is not true
  and has_table_privilege('service_role', 'public.saju_products', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_products', 'INSERT') is not true
  and has_table_privilege('service_role', 'public.saju_products', 'UPDATE') is not true
  and has_table_privilege('service_role', 'public.saju_products', 'DELETE') is not true
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'name', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'summary', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'list_price', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'price', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'toc', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'is_visible', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'sort_order', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'id', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'slug', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'character_key', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'created_at', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_products', 'updated_at', 'UPDATE'
  ) is not true
  and not exists (
    select 1
    from pg_class as rel
    join pg_namespace as nsp on nsp.oid = rel.relnamespace
    cross join lateral aclexplode(rel.relacl) as acl
    where nsp.nspname = 'public'
      and rel.relname = 'saju_products'
      and acl.grantee = 0
  ),
  'select와 관리자 update 열만 허용'
);
select pg_temp.saju_products_assert(
  (
    select
      count(*) = 2
      and bool_and(not is_visible)
      and bool_and(summary = '')
      and bool_and(price = 39800)
    from public.saju_products
  )
  and (
    select
      name = '연애·결혼 사주'
      and character_key = 'seonnyeo'
      and list_price = 79000
      and sort_order = 1
      and toc = '[
        "배우자 상과 끌리는 이성",
        "인연이 오는 시기",
        "반복되는 갈등과 해결",
        "결혼 준비",
        "궁합과 관계 흐름"
      ]'::jsonb
    from public.saju_products
    where slug = 'love-marriage'
  )
  and (
    select
      name = '신년 종합운'
      and character_key = 'mago'
      and list_price = 89000
      and sort_order = 2
      and toc = '[
        "달마다의 흐름",
        "재물과 소비",
        "직업·학업·이직",
        "대인관계와 귀인",
        "개운과 분기별 할 일"
      ]'::jsonb
    from public.saju_products
    where slug = 'newyear'
  ),
  '초기 2행'
);
select pg_temp.saju_products_expected_error(
  'update public.saju_products set character_key = ''nope'' where slug = ''love-marriage''',
  '23514',
  '잘못된 character_key 거부'
);

select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);
set local role anon;
select pg_temp.saju_products_assert(
  (select count(*) = 0 from public.saju_products),
  '익명에게 숨김 상품이 안 보임'
);
select pg_temp.saju_products_expected_error(
  'insert into public.saju_products (slug, name, character_key, price) values (''temp-extra'', ''임시 상품'', ''todak'', 1)',
  '42501',
  '익명 insert 거부'
);
select pg_temp.saju_products_expected_error(
  'delete from public.saju_products where slug = ''love-marriage''',
  '42501',
  '익명 delete 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_product_actors where kind = 'member'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_product_actors where kind = 'member'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_products_assert(
  (select count(*) = 0 from public.saju_products),
  '일반 회원에게 숨김 상품이 안 보임'
);
select pg_temp.saju_products_no_rows(
  'update public.saju_products set name = ''바꿈'' where slug = ''love-marriage''',
  '일반 회원 update 거부'
);
select pg_temp.saju_products_expected_error(
  'insert into public.saju_products (slug, name, character_key, price) values (''temp-extra'', ''임시 상품'', ''todak'', 1)',
  '42501',
  '일반 회원 insert 거부'
);
select pg_temp.saju_products_expected_error(
  'delete from public.saju_products where slug = ''love-marriage''',
  '42501',
  '일반 회원 delete 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_product_actors where kind = 'admin'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_product_actors where kind = 'admin'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_products_assert(
  (select count(*) = 2 from public.saju_products),
  '관리자에게는 보임'
);
update public.saju_products
set is_visible = true
where slug = 'love-marriage';
select pg_temp.saju_products_expected_error(
  'update public.saju_products set price = 0 where slug = ''love-marriage''',
  '23514',
  'price 0 거부'
);
select pg_temp.saju_products_expected_error(
  'update public.saju_products set character_key = ''nope'' where slug = ''love-marriage''',
  '42501',
  '관리자 character_key 변경 거부'
);
select pg_temp.saju_products_expected_error(
  'insert into public.saju_products (slug, name, character_key, price) values (''temp-extra'', ''임시 상품'', ''todak'', 1)',
  '42501',
  '관리자 insert 거부'
);
select pg_temp.saju_products_expected_error(
  'delete from public.saju_products where slug = ''love-marriage''',
  '42501',
  '관리자 delete 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role anon;
select pg_temp.saju_products_assert(
  (
    select count(*) = 1 and bool_and(slug = 'love-marriage')
    from public.saju_products
  ),
  '익명은 공개 상품만 본다'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_product_actors where kind = 'member'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_product_actors where kind = 'member'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_products_no_rows(
  'update public.saju_products set name = ''바꿈'' where slug = ''love-marriage''',
  '공개해도 일반 회원 update 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_product_actors where kind = 'admin'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_product_actors where kind = 'admin'),
    'role', 'authenticated'
  )::text,
  true
);
update public.saju_products
set is_visible = false
where slug = 'love-marriage';
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role anon;
select pg_temp.saju_products_assert(
  (select count(*) = 0 from public.saju_products),
  '다시 숨기면 익명에게 안 보임'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role service_role;
select pg_temp.saju_products_assert(
  (select count(*) = 2 from public.saju_products),
  'service_role은 숨김 상품도 조회'
);
select pg_temp.saju_products_expected_error(
  'insert into public.saju_products (slug, name, character_key, price) values (''temp-extra'', ''임시 상품'', ''todak'', 1)',
  '42501',
  'service_role insert 거부'
);
select pg_temp.saju_products_expected_error(
  'delete from public.saju_products where slug = ''love-marriage''',
  '42501',
  'service_role delete 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

select pg_temp.saju_products_assert(
  (
    select
      count(*) = 2
      and bool_and(not is_visible)
      and bool_and(summary = '')
      and bool_and(price = 39800)
      and bool_and(character_key in ('seonnyeo', 'mago'))
    from public.saju_products
  ),
  '초기 2행이 그대로'
);

delete from auth.users
where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
  or email = 'saju-products-member@example.invalid';
select pg_temp.saju_products_assert(
  (
    select count(*) = 0
    from auth.users
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
      or email = 'saju-products-member@example.invalid'
  )
  and (
    select count(*) = 0
    from public.profiles
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
  ),
  '임시 사용자·profile을 원본 보존 검사 전에 제거'
);
select pg_temp.saju_products_assert(
  pg_temp.saju_products_snapshot() = (
    select snapshot->'state'
    from saju_products_baseline
  ),
  '기존 profile·인증 사용자 원본 보존'
);

do $success$
declare
  baseline jsonb;
begin
  select snapshot into baseline from saju_products_baseline;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_PRODUCTS_PREFLIGHT_OK: 테이블·제약·정책·권한, 초기 2행, 익명 숨김, 관리자 조회, 일반 회원 update 거부, 잘못된 character_key·price 0 거부 통과. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API 검증이 아니다. 일반 회원은 임시 auth.users·profile의 DB 역할 검사다.',
    detail = baseline::text;
end;
$success$;
