-- 회원이 직접 저장하는 사주 입력. 회원 1명당 1행.
-- 결과지 주문과 대화방의 생년월일은 복사하지 않는다.
-- 이름, 휴대폰 번호, 사주 명식은 두지 않는다.
-- 시각을 모르면 birth_hour와 birth_minute이 둘 다 null이다.
-- 연도 범위는 입력 폼의 1930년부터 서울 시간 기준 올해까지다.
-- 음력 윤달의 실제 존재, 음력 없는 날, 서머타임에 없던 시각은
-- 앱의 calculateSaju가 막는다. 그 달력 계산은 이 제약에 넣지 않는다.
-- 저장 동의는 이 행의 consent_at, consent_version이다.
-- member_consents는 가입 약관 1.0과 방침 1.0만 남기므로 쓰지 않는다.
-- 관리자 읽기 정책은 없다. 본인 삭제와 auth.users cascade로 지운다.
-- private.delete_own_account()는 바꾸지 않는다.
-- service_role에는 권한을 주지 않는다. 로그인 세션으로 읽고 쓴다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.member_saju_profiles') is not null
    or exists (
      select 1
      from pg_policies
      where policyname in (
        'member_saju_profiles_select_own',
        'member_saju_profiles_insert_own',
        'member_saju_profiles_update_own',
        'member_saju_profiles_delete_own'
      )
      or tablename = 'member_saju_profiles'
    )
    or exists (
      select 1
      from pg_trigger
      where tgname = 'member_saju_profiles_set_updated_at'
        and not tgisinternal
    )
    or exists (
      select 1
      from pg_constraint
      where conname like 'member_saju_profiles%'
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ALREADY_EXISTS';
  end if;

  if to_regclass('auth.users') is null then
    missing := array_append(missing, 'auth.users');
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
      message = 'MEMBER_SAJU_PROFILES_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;
end;
$prerequisite$;

create table public.member_saju_profiles (
  user_id uuid primary key
    constraint member_saju_profiles_user_id_fkey
    references auth.users (id)
    on delete cascade,
  gender text not null
    constraint member_saju_profiles_gender_check
    check (gender in ('female', 'male')),
  calendar text not null
    constraint member_saju_profiles_calendar_check
    check (calendar in ('solar', 'lunar')),
  birth_year smallint not null
    constraint member_saju_profiles_birth_year_check
    check (
      birth_year between 1930 and (
        extract(
          year from pg_catalog.timezone('Asia/Seoul', pg_catalog.now())
        )
      )::integer
    ),
  birth_month smallint not null
    constraint member_saju_profiles_birth_month_check
    check (birth_month between 1 and 12),
  birth_day smallint not null
    constraint member_saju_profiles_birth_day_check
    check (
      (
        calendar = 'solar'
        and birth_day between 1 and (
          case birth_month
            when 2 then
              case
                when birth_year % 4 = 0
                  and (birth_year % 100 <> 0 or birth_year % 400 = 0)
                then 29
                else 28
              end
            when 4 then 30
            when 6 then 30
            when 9 then 30
            when 11 then 30
            else 31
          end
        )
      )
      or (
        calendar = 'lunar'
        and birth_day between 1 and 30
      )
      or calendar not in ('solar', 'lunar')
    ),
  is_leap_month boolean not null
    constraint member_saju_profiles_leap_month_check
    check (calendar = 'lunar' or is_leap_month = false),
  birth_hour smallint,
  birth_minute smallint,
  consent_at timestamptz not null,
  consent_version text not null
    constraint member_saju_profiles_consent_version_check
    check (char_length(consent_version) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_saju_profiles_birth_time_check
    check (
      (
        birth_hour is null
        and birth_minute is null
      )
      or (
        birth_hour between 0 and 23
        and birth_minute between 0 and 59
      )
    )
);

create trigger member_saju_profiles_set_updated_at
before update on public.member_saju_profiles
for each row
execute function private.set_updated_at();

alter table public.member_saju_profiles enable row level security;

create policy member_saju_profiles_select_own
on public.member_saju_profiles
for select
to authenticated
using (user_id = (select auth.uid()));

create policy member_saju_profiles_insert_own
on public.member_saju_profiles
for insert
to authenticated
with check (user_id = (select auth.uid()));

create policy member_saju_profiles_update_own
on public.member_saju_profiles
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy member_saju_profiles_delete_own
on public.member_saju_profiles
for delete
to authenticated
using (user_id = (select auth.uid()));

revoke all on public.member_saju_profiles
from public, anon, authenticated, service_role;

grant select, insert, update, delete
on public.member_saju_profiles
to authenticated;
