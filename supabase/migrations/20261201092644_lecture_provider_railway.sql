-- 강의 영상 provider에 railway를 허용한다.
-- 차시 저장 권한(20261130125523_lecture_service_role_grants.sql)은 이미 적용된 전제다.
-- lecture_lessons_provider_check만 바꾼다. 권한, 정책, 트리거, 다른 칸은 그대로 둔다.

do $prerequisite$
declare
  definition text;
begin
  if to_regclass('public.lecture_lessons') is null then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: public.lecture_lessons';
  end if;

  if to_regrole('service_role') is null
    or has_table_privilege('service_role', 'public.teachers', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT') is not true
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: 20261130125523 service_role 선생님·동의 조회와 차시 저장 권한이 먼저 필요하다';
  end if;

  select pg_get_constraintdef(oid)
  into definition
  from pg_constraint
  where conrelid = 'public.lecture_lessons'::regclass
    and conname = 'lecture_lessons_provider_check';

  if definition is null then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: lecture_lessons_provider_check';
  end if;

  if position('railway' in definition) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ALREADY_APPLIED: lecture_lessons_provider_check';
  end if;

  if position('mock' in definition) = 0
    or position('bunny' in definition) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: provider 제한이 mock, bunny가 아니다';
  end if;
end;
$prerequisite$;

alter table public.lecture_lessons
  drop constraint lecture_lessons_provider_check;

alter table public.lecture_lessons
  add constraint lecture_lessons_provider_check
  check (provider in ('mock', 'bunny', 'railway'));
