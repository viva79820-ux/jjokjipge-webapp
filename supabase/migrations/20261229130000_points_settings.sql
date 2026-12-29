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
