-- 사전 검사 code가 MEMBER_SAJU_PROFILES_PREFLIGHT_OK인 뒤에 실행한다.
-- 아직 이 표를 적용하지 않은 데이터베이스에서 실행한다.
-- 첫 오류에 중단한다(psql -X -v ON_ERROR_STOP=1).
-- 성공도 예외 MEMBER_SAJU_PROFILES_ROLLBACK_OK로 끝내며 commit은 없다.
-- 검수 계정은 그 예외로 함께 되돌아간다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- BEGIN EXACT MIGRATION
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
-- END EXACT MIGRATION

create function pg_temp.assert_true(ok boolean, label text)
returns void
language plpgsql
as $$
begin
  if ok is not true then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: ' || label;
  end if;
end;
$$;

create function pg_temp.expect_check(command text, expected text)
returns void
language plpgsql
as $$
declare
  rejected text;
begin
  execute command;
  raise exception using
    errcode = 'P0001',
    message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 제약을 통과함 '
      || expected;
exception
  when check_violation then
    get stacked diagnostics rejected = constraint_name;
    if rejected is distinct from expected then
      raise exception using
        errcode = 'P0001',
        message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 제약 '
          || coalesce(rejected, '')
          || ' / 예상 '
          || expected;
    end if;
end;
$$;

select pg_temp.assert_true(
  (
    select c.relrowsecurity and not c.relforcerowsecurity
    from pg_class as c
    where c.oid = 'public.member_saju_profiles'::regclass
  ),
  'RLS'
);
select pg_temp.assert_true(
  (
    select count(*) = 4
    from pg_policies
    where tablename = 'member_saju_profiles'
  ),
  '정책 4개'
);
select pg_temp.assert_true(
  not exists (
    select 1
    from pg_policies
    where tablename = 'member_saju_profiles'
      and (
        policyname like '%admin%'
        or coalesce(qual, '') like '%is_admin%'
        or coalesce(with_check, '') like '%is_admin%'
      )
  ),
  '관리자 정책 없음'
);
select pg_temp.assert_true(
  has_table_privilege(
    'authenticated', 'public.member_saju_profiles', 'SELECT'
  )
  and has_table_privilege(
    'authenticated', 'public.member_saju_profiles', 'INSERT'
  )
  and has_table_privilege(
    'authenticated', 'public.member_saju_profiles', 'UPDATE'
  )
  and has_table_privilege(
    'authenticated', 'public.member_saju_profiles', 'DELETE'
  )
  and not has_table_privilege('anon', 'public.member_saju_profiles', 'SELECT')
  and not has_table_privilege('anon', 'public.member_saju_profiles', 'INSERT')
  and not has_table_privilege(
    'service_role', 'public.member_saju_profiles', 'SELECT'
  )
  and not has_table_privilege(
    'service_role', 'public.member_saju_profiles', 'INSERT'
  )
  and not has_table_privilege(
    'service_role', 'public.member_saju_profiles', 'UPDATE'
  )
  and not has_table_privilege(
    'service_role', 'public.member_saju_profiles', 'DELETE'
  ),
  '권한'
);
select pg_temp.assert_true(
  (
    select confdeltype = 'c'
    from pg_constraint
    where conname = 'member_saju_profiles_user_id_fkey'
      and conrelid = 'public.member_saju_profiles'::regclass
  ),
  'cascade'
);
select pg_temp.assert_true(
  exists (
    select 1
    from pg_trigger
    where tgname = 'member_saju_profiles_set_updated_at'
      and tgrelid = 'public.member_saju_profiles'::regclass
      and not tgisinternal
  ),
  'updated_at 트리거'
);

insert into auth.users (id, email, raw_user_meta_data)
values
  (
    'b16a0000-0000-4000-8000-0000000000a1',
    'member-saju-profile-a@example.invalid',
    '{"name":"[테스트]사주프로필"}'::jsonb
  ),
  (
    'b16a0000-0000-4000-8000-0000000000a2',
    'member-saju-profile-b@example.invalid',
    '{"name":"[테스트]사주프로필"}'::jsonb
  );

update public.profiles
set role = 'admin'
where id = 'b16a0000-0000-4000-8000-0000000000a2';

select pg_temp.assert_true(
  (
    select role = 'user'
    from public.profiles
    where id = 'b16a0000-0000-4000-8000-0000000000a1'
  )
  and (
    select role = 'admin'
    from public.profiles
    where id = 'b16a0000-0000-4000-8000-0000000000a2'
  ),
  '검수 계정 역할'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'b16a0000-0000-4000-8000-0000000000a1',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"b16a0000-0000-4000-8000-0000000000a1","role":"authenticated"}',
  true
);

do $member$
declare
  seen integer;
  changed integer;
begin
  if (select auth.uid())
    is distinct from 'b16a0000-0000-4000-8000-0000000000a1'::uuid
  then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 본인 세션';
  end if;

  insert into public.member_saju_profiles (
    user_id,
    gender,
    calendar,
    birth_year,
    birth_month,
    birth_day,
    is_leap_month,
    birth_hour,
    birth_minute,
    consent_at,
    consent_version
  ) values (
    'b16a0000-0000-4000-8000-0000000000a1',
    'female',
    'solar',
    1990,
    1,
    1,
    false,
    null,
    null,
    pg_catalog.now(),
    'profile-save'
  );

  select count(*) into seen from public.member_saju_profiles;
  if seen <> 1 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 본인 조회';
  end if;

  update public.member_saju_profiles
  set birth_hour = 9, birth_minute = 30
  where user_id = (select auth.uid());
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 본인 수정';
  end if;

  if (
    select birth_hour
    from public.member_saju_profiles
  ) is distinct from 9 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 수정 값';
  end if;

  begin
    update public.member_saju_profiles
    set user_id = 'b16a0000-0000-4000-8000-0000000000a2'
    where user_id = (select auth.uid());
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: user_id 변경';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    insert into public.member_saju_profiles (
      user_id,
      gender,
      calendar,
      birth_year,
      birth_month,
      birth_day,
      is_leap_month,
      birth_hour,
      birth_minute,
      consent_at,
      consent_version
    ) values (
      'b16a0000-0000-4000-8000-0000000000a1',
      'male',
      'solar',
      1991,
      2,
      2,
      false,
      null,
      null,
      pg_catalog.now(),
      'profile-save'
    );
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 두 번째 행';
  exception
    when unique_violation then
      null;
  end;
end;
$member$;

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'b16a0000-0000-4000-8000-0000000000a2',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"b16a0000-0000-4000-8000-0000000000a2","role":"authenticated"}',
  true
);

do $other$
declare
  changed integer;
begin
  if (select auth.uid())
    is distinct from 'b16a0000-0000-4000-8000-0000000000a2'::uuid
  then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 타인 세션';
  end if;

  if (select count(*) from public.member_saju_profiles) <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 타인 조회';
  end if;

  update public.member_saju_profiles
  set gender = 'male';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 타인 수정';
  end if;

  delete from public.member_saju_profiles;
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 타인 삭제';
  end if;

  begin
    insert into public.member_saju_profiles (
      user_id,
      gender,
      calendar,
      birth_year,
      birth_month,
      birth_day,
      is_leap_month,
      birth_hour,
      birth_minute,
      consent_at,
      consent_version
    ) values (
      'b16a0000-0000-4000-8000-0000000000a1',
      'female',
      'solar',
      1990,
      1,
      1,
      false,
      null,
      null,
      pg_catalog.now(),
      'profile-save'
    );
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: 타인 행 삽입';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$other$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

do $anon$
begin
  begin
    perform count(*) from public.member_saju_profiles;
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: anon 조회';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$anon$;

reset role;
set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

do $staff$
begin
  begin
    perform count(*) from public.member_saju_profiles;
    raise exception using
      errcode = 'P0001',
      message = 'MEMBER_SAJU_PROFILES_ROLLBACK_FAILED: service_role 조회';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$staff$;

reset role;

insert into public.member_saju_profiles (
  user_id,
  gender,
  calendar,
  birth_year,
  birth_month,
  birth_day,
  is_leap_month,
  birth_hour,
  birth_minute,
  consent_at,
  consent_version
) values (
  'b16a0000-0000-4000-8000-0000000000a2',
  'male',
  'lunar',
  1990,
  5,
  30,
  true,
  null,
  null,
  pg_catalog.now(),
  'profile-save'
);

update public.member_saju_profiles
set
  birth_year = 1932,
  birth_month = 2,
  birth_day = 29,
  birth_hour = null,
  birth_minute = null
where user_id = 'b16a0000-0000-4000-8000-0000000000a1';

select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set gender = 'other'
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_gender_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set calendar = 'lunar_leap', is_leap_month = false
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_calendar_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_year = 1929
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_year_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_year = (
      extract(
        year from pg_catalog.timezone('Asia/Seoul', pg_catalog.now())
      )::integer + 1
    )
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_year_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_month = 0
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_month_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set
      calendar = 'solar',
      birth_year = 1930,
      birth_month = 2,
      birth_day = 29,
      is_leap_month = false
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_day_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_day = 31
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_day_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set calendar = 'solar', birth_month = 1, birth_day = 1, is_leap_month = true
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_leap_month_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_hour = 10
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_time_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_minute = 15
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_time_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set birth_hour = 24, birth_minute = 0
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_birth_time_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set consent_version = ''
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_consent_version_check'
);
select pg_temp.expect_check(
  $sql$
    update public.member_saju_profiles
    set consent_version = repeat('x', 41)
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  $sql$,
  'member_saju_profiles_consent_version_check'
);

delete from auth.users
where id = 'b16a0000-0000-4000-8000-0000000000a1';

select pg_temp.assert_true(
  (
    select count(*) = 0
    from public.member_saju_profiles
    where user_id = 'b16a0000-0000-4000-8000-0000000000a1'
  )
  and (
    select count(*) = 1
    from public.member_saju_profiles
    where user_id = 'b16a0000-0000-4000-8000-0000000000a2'
  ),
  '탈퇴 cascade'
);

do $done$
begin
  raise exception using
    errcode = 'P0001',
    message = 'MEMBER_SAJU_PROFILES_ROLLBACK_OK';
end;
$done$;
