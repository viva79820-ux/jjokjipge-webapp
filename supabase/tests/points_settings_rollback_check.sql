-- 사전 검사 통과 후, 아직 마이그레이션을 적용하지 않은 격리 DB에서 실행한다.
-- 첫 오류에 중단한다(psql -X -v ON_ERROR_STOP=1). 오류가 나면 연결을 닫거나 rollback한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- BEGIN EXACT MIGRATION
-- 관리자 식별자는 탈퇴 후에도 보존하도록 외래 키를 걸지 않는다.
create table public.point_settings (
  key text primary key,
  value integer not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint point_settings_key_value_check check (
    case
      when key in ('signup_points', 'review_points') then value between 0 and 10000
      when key in (
        'bonus_percent_10000', 'bonus_percent_30000', 'bonus_percent_50000', 'bonus_percent_100000'
      ) then value between 0 and 30
      else false
    end
  )
);

create table public.point_setting_changes (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  key text not null,
  old_value integer not null,
  new_value integer not null,
  changed_by uuid not null,
  changed_at timestamptz not null default now(),
  constraint point_setting_changes_key_values_check check (
    old_value <> new_value and case
      when key in ('signup_points', 'review_points')
        then old_value between 0 and 10000 and new_value between 0 and 10000
      when key in (
        'bonus_percent_10000', 'bonus_percent_30000', 'bonus_percent_50000', 'bonus_percent_100000'
      ) then old_value between 0 and 30 and new_value between 0 and 30
      else false
    end
  )
);

alter table public.point_settings enable row level security;
alter table public.point_setting_changes enable row level security;

create policy point_settings_service_role_select on public.point_settings
  for select to service_role using (true);
create policy point_setting_changes_service_role_select on public.point_setting_changes
  for select to service_role using (true);

revoke all on table public.point_settings, public.point_setting_changes
from public, anon, authenticated, service_role;

grant select on table public.point_settings, public.point_setting_changes
to service_role;

-- 확정된 가입 1,000·후기 500 포인트는 충전을 열 때까지 지급하지 않는다.
insert into public.point_settings (key, value) values
  ('signup_points', 0),
  ('review_points', 0),
  ('bonus_percent_10000', 0),
  ('bonus_percent_30000', 3),
  ('bonus_percent_50000', 5),
  ('bonus_percent_100000', 10);

create function public.get_point_settings()
returns table (
  signup_points integer,
  review_points integer,
  bonus_percent_10000 integer,
  bonus_percent_30000 integer,
  bonus_percent_50000 integer,
  bonus_percent_100000 integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    max(value) filter (where key = 'signup_points'),
    max(value) filter (where key = 'review_points'),
    max(value) filter (where key = 'bonus_percent_10000'),
    max(value) filter (where key = 'bonus_percent_30000'),
    max(value) filter (where key = 'bonus_percent_50000'),
    max(value) filter (where key = 'bonus_percent_100000')
  from public.point_settings;
$$;

-- 호출 서버에서 권한을 확인한 관리자 ID를 전달한다.
create function public.update_point_settings(
  p_signup_points integer,
  p_review_points integer,
  p_bonus_percent_10000 integer,
  p_bonus_percent_30000 integer,
  p_bonus_percent_50000 integer,
  p_bonus_percent_100000 integer,
  p_admin_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  locked_count integer;
  changed_count integer;
  saved_at timestamptz;
begin
  if p_admin_id is null
    or p_signup_points is null or p_signup_points not between 0 and 10000
    or p_review_points is null or p_review_points not between 0 and 10000
    or p_bonus_percent_10000 is null or p_bonus_percent_10000 not between 0 and 30
    or p_bonus_percent_30000 is null or p_bonus_percent_30000 not between 0 and 30
    or p_bonus_percent_50000 is null or p_bonus_percent_50000 not between 0 and 30
    or p_bonus_percent_100000 is null or p_bonus_percent_100000 not between 0 and 30
  then
    raise exception using errcode = '22023', message = 'POINT_SETTING_INVALID_INPUT';
  end if;

  -- 여섯 행을 같은 순서로 잠근 뒤 새 스냅샷에서 변경 전 값을 읽는다.
  perform 1 from public.point_settings order by key for update;
  get diagnostics locked_count = row_count;
  if locked_count <> 6 then
    raise exception 'POINT_SETTINGS_MISSING_ROWS';
  end if;

  saved_at := pg_catalog.clock_timestamp();

  with requested(key, value) as (values
    ('signup_points', p_signup_points),
    ('review_points', p_review_points),
    ('bonus_percent_10000', p_bonus_percent_10000),
    ('bonus_percent_30000', p_bonus_percent_30000),
    ('bonus_percent_50000', p_bonus_percent_50000),
    ('bonus_percent_100000', p_bonus_percent_100000)
  ), updated as (
    update public.point_settings as s
    set value = requested.value, updated_at = saved_at, updated_by = p_admin_id
    from public.point_settings as previous
    join requested on requested.key = previous.key
    where s.key = previous.key and previous.value <> requested.value
    returning s.key, previous.value as old_value, s.value as new_value
  )
  insert into public.point_setting_changes (key, old_value, new_value, changed_by, changed_at)
  select key, old_value, new_value, p_admin_id, saved_at from updated;

  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

revoke all on function
  public.get_point_settings(),
  public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.get_point_settings(),
  public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid)
to service_role;

-- 되돌리기: 변경 기록이 생긴 뒤에는 표를 삭제하지 않는다.
-- BEGIN ROLLBACK SQL
-- begin;
-- lock table public.point_settings, public.point_setting_changes in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.point_setting_changes) then
--     raise exception 'POINT_SETTINGS_ROLLBACK_HAS_CHANGES';
--   end if;
-- end;
-- $guard$;
-- drop function public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid);
-- drop function public.get_point_settings();
-- drop table public.point_setting_changes, public.point_settings;
-- commit;
-- END ROLLBACK SQL
-- END EXACT MIGRATION

do $schema$
declare
  target regclass;
  routine regprocedure;
begin
  foreach target in array array[
    'public.point_settings'::regclass, 'public.point_setting_changes'::regclass
  ] loop
    if not (select relrowsecurity from pg_catalog.pg_class where oid = target)
      or exists (
        select 1 from pg_catalog.pg_constraint where conrelid = target and contype = 'f'
      )
    then
      raise exception 'POINT_SETTINGS_BAD_TABLE_SCHEMA: %', target;
    end if;
  end loop;

  foreach routine in array array[
    'public.get_point_settings()'::regprocedure,
    'public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid)'::regprocedure
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc
      where oid = routine and prosecdef and proconfig @> array['search_path=""']
    ) then
      raise exception 'POINT_SETTINGS_BAD_FUNCTION_SCHEMA: %', routine;
    end if;
  end loop;
end;
$schema$;

do $denied$
declare
  role_name text;
  command text;
  table_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    execute pg_catalog.format('set local role %I', role_name);
    foreach command in array array[
      'select * from public.get_point_settings()',
      $$select public.update_point_settings(1, 0, 0, 3, 5, 10, '00000000-0000-4000-8000-000000000001')$$,
      'select * from public.point_settings',
      'select * from public.point_setting_changes'
    ] loop
      begin
        execute command;
        raise exception 'POINT_SETTINGS_UNEXPECTED_ACCESS: %: %', role_name, command;
      exception when insufficient_privilege then
        null;
      end;
    end loop;
    reset role;
  end loop;

  set local role service_role;
  foreach table_name in array array['point_settings', 'point_setting_changes'] loop
    foreach command in array array[
      'insert into public.%1$I select * from public.%1$I where false',
      'update public.%I set key = key where false',
      'delete from public.%I where false',
      'truncate public.%I'
    ] loop
      begin
        execute pg_catalog.format(command, table_name);
        raise exception 'POINT_SETTINGS_UNEXPECTED_DIRECT_WRITE: %: %', table_name, command;
      exception when insufficient_privilege then
        null;
      end;
    end loop;
  end loop;
end;
$denied$;

set local role service_role;

do $behavior$
declare
  admin_id constant uuid := '00000000-0000-4000-8000-000000000001';
  other_admin_id constant uuid := '00000000-0000-4000-8000-000000000002';
  unchanged_before jsonb;
  saved_settings jsonb;
  args integer[];
  arg_index integer;
  invalid_value integer;
begin
  if (select row(g.*) from public.get_point_settings() as g)
    is distinct from row(0, 0, 0, 3, 5, 10)
    or (select count(*) from public.point_settings where updated_by is null) <> 6
    or exists (select 1 from public.point_setting_changes)
  then
    raise exception 'POINT_SETTINGS_BAD_INITIAL_STATE';
  end if;

  select jsonb_object_agg(key, to_jsonb(s)) into unchanged_before
  from public.point_settings as s where key not in ('signup_points', 'bonus_percent_50000');

  if public.update_point_settings(
    p_signup_points => 1000, p_review_points => 0, p_bonus_percent_10000 => 0,
    p_bonus_percent_30000 => 3, p_bonus_percent_50000 => 7, p_bonus_percent_100000 => 10,
    p_admin_id => admin_id
  ) is distinct from 2 then
    raise exception 'POINT_SETTINGS_BAD_PARTIAL_COUNT';
  end if;

  if (select row(g.*) from public.get_point_settings() as g)
    is distinct from row(1000, 0, 0, 3, 7, 10)
    or unchanged_before is distinct from (
      select jsonb_object_agg(key, to_jsonb(s))
      from public.point_settings as s where key not in ('signup_points', 'bonus_percent_50000')
    )
    or (select count(*) from public.point_setting_changes) <> 2
    or exists (
      select 1
      from (values ('signup_points', 0, 1000), ('bonus_percent_50000', 5, 7))
        as expected(key, old_value, new_value)
      where not exists (
        select 1
        from public.point_setting_changes as log
        join public.point_settings as s on s.key = log.key
        where log.key = expected.key
          and log.old_value = expected.old_value and log.new_value = expected.new_value
          and log.changed_by = admin_id and s.updated_by = admin_id
          and log.changed_at = s.updated_at
      )
    )
  then
    raise exception 'POINT_SETTINGS_BAD_PARTIAL_CHANGE';
  end if;

  select jsonb_object_agg(key, to_jsonb(s)) into saved_settings from public.point_settings as s;
  if public.update_point_settings(1000, 0, 0, 3, 7, 10, other_admin_id) is distinct from 0 then
    raise exception 'POINT_SETTINGS_BAD_NOOP_COUNT';
  end if;

  for arg_index in 1..6 loop
    foreach invalid_value in array array[null::integer, -1, case when arg_index <= 2 then 10001 else 31 end]
    loop
      args := array[250, 500, 1, 4, 6, 11];
      args[arg_index] := invalid_value;
      begin
        perform public.update_point_settings(args[1], args[2], args[3], args[4], args[5], args[6], admin_id);
        raise exception 'POINT_SETTINGS_INVALID_VALUE_ACCEPTED: %: %', arg_index, invalid_value;
      exception when invalid_parameter_value then
        if sqlerrm <> 'POINT_SETTING_INVALID_INPUT' then
          raise;
        end if;
      end;
    end loop;
  end loop;

  begin
    perform public.update_point_settings(250, 500, 1, 4, 6, 11, null);
    raise exception 'POINT_SETTINGS_NULL_ADMIN_ACCEPTED';
  exception when invalid_parameter_value then
    if sqlerrm <> 'POINT_SETTING_INVALID_INPUT' then
      raise;
    end if;
  end;

  if saved_settings is distinct from (select jsonb_object_agg(key, to_jsonb(s)) from public.point_settings as s)
    or (select count(*) from public.point_setting_changes) <> 2
  then
    raise exception 'POINT_SETTINGS_NOOP_OR_INVALID_INPUT_CHANGED_ROWS';
  end if;

  if public.update_point_settings(10000, 10000, 30, 30, 30, 30, other_admin_id) is distinct from 6 then
    raise exception 'POINT_SETTINGS_UPPER_BOUND_REJECTED';
  end if;
end;
$behavior$;

reset role;

do $table_checks$
declare
  command text;
begin
  foreach command in array array[
    $$update public.point_settings set key = 'unknown' where key = 'signup_points'$$,
    $$update public.point_settings set value = 10001 where key = 'signup_points'$$,
    $$update public.point_settings set value = 31 where key = 'bonus_percent_10000'$$,
    $$update public.point_setting_changes set key = 'unknown' where key = 'signup_points'$$
  ] loop
    begin
      execute command;
      raise exception 'POINT_SETTINGS_EXPECTED_CHECK_VIOLATION: %', command;
    exception when check_violation then
      null;
    end;
  end loop;
end;
$table_checks$;

rollback;

do $verify_rollback$
begin
  if pg_catalog.to_regclass('public.point_settings') is not null
    or pg_catalog.to_regclass('public.point_setting_changes') is not null
    or pg_catalog.to_regprocedure('public.get_point_settings()') is not null
    or pg_catalog.to_regprocedure(
      'public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid)'
    ) is not null
  then
    raise exception 'POINT_SETTINGS_ROLLBACK_LEFT_OBJECTS';
  end if;
end;
$verify_rollback$;

-- 동시 저장은 마이그레이션만 적용한 새 격리 DB에서 service_role 연결 두 개로 확인한다.
-- A: begin; select public.update_point_settings(1000, 0, 0, 3, 7, 10, '00000000-0000-4000-8000-000000000001');
-- B: select public.update_point_settings(300, 500, 0, 3, 5, 10, '00000000-0000-4000-8000-000000000002');
-- B가 대기하면 A를 commit한다. A는 2, B는 3을 반환해야 한다.
-- 가입은 0 → 1000 → 300, 5만원 보너스는 5 → 7 → 5, 후기는 0 → 500으로 기록되어야 한다.

select 'POINT_SETTINGS_ROLLBACK_OK' as result;
