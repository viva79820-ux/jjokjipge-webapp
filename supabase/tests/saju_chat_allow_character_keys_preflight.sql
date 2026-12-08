-- 마이그레이션 적용 전 새 연결에서 테이블 소유자 권한으로 전체를 실행한다.
-- 첫 오류에 중단하는 방식으로 실행한다(psql -X -v ON_ERROR_STOP=1).
-- 검수 행은 임시 테이블에만 넣는다. 오류로 실행이 멈추면 ROLLBACK으로 끝낸다.
begin;
-- 동시에 진행 중인 읽기·쓰기를 오래 막지 않도록 잠금 대기는 2초,
-- 기존 행 검증을 포함한 각 문장의 실행 시간은 10초로 제한한다.
set local lock_timeout = '2s';
set local statement_timeout = '10s';
lock table public.saju_chat_threads in access exclusive mode;

do $before$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.saju_chat_threads'::regclass
      and conname = 'saju_chat_threads_character_key_check'
      and contype = 'c'
      and convalidated
      and pg_catalog.pg_get_constraintdef(oid) =
        'CHECK ((character_key = ANY (ARRAY[''mago''::text, ''seonnyeo''::text, ''todak''::text])))'
  ) then
    raise exception '사전 검사에 필요한 기존 대화방 캐릭터 제약과 다릅니다.';
  end if;
end;
$before$;

-- EXACT MIGRATION: 20261208150000_saju_chat_allow_character_keys.sql
-- 사주 대화방에서 사용할 캐릭터 키를 추가한다.
alter table public.saju_chat_threads
  drop constraint saju_chat_threads_character_key_check,
  add constraint saju_chat_threads_character_key_check
    check (character_key in ('mago', 'seonnyeo', 'todak', 'cheongnam', 'dosa', 'dasibom'));
-- END EXACT MIGRATION

create temporary table saju_chat_character_keys_fixture (
  like public.saju_chat_threads including defaults including constraints
) on commit drop;

do $verify$
declare
  member_id constant uuid := '00000000-0000-0000-0000-000000000001';
  invalid_row record;
  rejected_constraint text;
begin
  insert into pg_temp.saju_chat_character_keys_fixture (
    user_id, guest_key_hash, character_key, gender, birth_input, chart, chart_version
  )
  select owners.user_id, owners.guest_key_hash, characters.key, 'female', '{}', '{}', 'test'
  from (values (member_id, null::text), (null::uuid, repeat('a', 64)))
    as owners(user_id, guest_key_hash)
  cross join (values ('mago'), ('seonnyeo'), ('todak'), ('cheongnam'), ('dosa'), ('dasibom'))
    as characters(key);

  for invalid_row in
    select *
    from (values
      (repeat('a', 64), 'unknown-character', 'saju_chat_threads_character_key_check'),
      (null, 'cheongnam', 'saju_chat_threads_owner_check'),
      ('short', 'cheongnam', 'saju_chat_threads_guest_key_hash_check')
    ) as cases(guest_key_hash, character_key, expected_constraint)
  loop
    begin
      insert into pg_temp.saju_chat_character_keys_fixture (
        guest_key_hash, character_key, gender, birth_input, chart, chart_version
      )
      values (invalid_row.guest_key_hash, invalid_row.character_key, 'female', '{}', '{}', 'test');
      raise exception '대화방 제약에 어긋난 검수 행이 저장됐습니다. 예상 제약: %',
        invalid_row.expected_constraint;
    exception when check_violation then
      get stacked diagnostics rejected_constraint = constraint_name;
      if rejected_constraint is distinct from invalid_row.expected_constraint then
        raise;
      end if;
    end;
  end loop;
end;
$verify$;

rollback;

select 'SAJU_CHAT_ALLOW_CHARACTER_KEYS_PREFLIGHT_OK' as result;
