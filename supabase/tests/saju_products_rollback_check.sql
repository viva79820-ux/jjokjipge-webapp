-- SAJU_PRODUCTS_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 전제: 사전 검사 트랜잭션만 롤백되므로 public.saju_products와 임시 사용자는 없어야 한다.
-- 성공 예외 DETAIL의 JSON을 아래 null 대신 $baseline$...$baseline$::jsonb로 붙여 넣는다.
-- 저장소 원본의 baseline은 null로 유지하고 실행 결과 JSON을 커밋하지 않는다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
rollback;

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

do $rollback_check$
declare
  baseline jsonb := null; -- 예: $baseline${"format":...}$baseline$::jsonb
  current_state jsonb;
  component text;
begin
  if baseline is null
    or baseline->>'format' is distinct from 'saju-products-preflight-v1'
    or baseline->'eligible' is distinct from 'true'::jsonb
    or jsonb_typeof(baseline->'state') is distinct from 'object'
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ROLLBACK_BASELINE_REQUIRED: 지정 성공 예외 DETAIL 원본이 필요합니다.';
  end if;

  if to_regclass('public.saju_products') is not null
    or to_regclass('public.saju_products_slug_key') is not null
    or exists (
      select 1
      from pg_policies
      where policyname in (
        'saju_products_select_visible_or_admin',
        'saju_products_update_admin'
      )
    )
    or exists (
      select 1
      from pg_trigger
      where tgname = 'saju_products_set_updated_at'
        and not tgisinternal
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ROLLBACK_FAILED: 새 객체 잔존';
  end if;

  current_state := pg_temp.saju_products_snapshot();
  if (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(current_state) as key
  ) is distinct from (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(baseline->'state') as key
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ROLLBACK_FAILED: baseline 상태 키 불일치';
  end if;

  for component in select jsonb_object_keys(baseline->'state')
  loop
    if current_state->component is distinct from baseline->'state'->component then
      raise exception using
        errcode = 'P0001',
        message = 'SAJU_PRODUCTS_ROLLBACK_FAILED: 기존 데이터·카탈로그 불일치: '
          || component;
    end if;
  end loop;

  if (
    select count(*)
    from auth.users
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
      or email = 'saju-products-member@example.invalid'
  ) <> 0
  or (
    select count(*)
    from public.profiles
    where id = '5a3a0000-0000-4000-8000-000000000001'::uuid
  ) <> 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ROLLBACK_FAILED: 임시 사용자·profile 잔존';
  end if;

  raise notice 'SAJU_PRODUCTS_ROLLBACK_OK: 새 객체 없음. 임시 사용자·profile 잔존 0. 기존 profile·인증 사용자 원본 일치.';
end;
$rollback_check$;

select 'SAJU_PRODUCTS_ROLLBACK_OK' as result;
