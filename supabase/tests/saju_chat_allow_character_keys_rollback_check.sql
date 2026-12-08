-- 사전 검사에서 ROLLBACK까지 성공한 뒤 같은 연결에서 실행한다.
-- 첫 오류에 중단하는 방식으로 실행한다(psql -X -v ON_ERROR_STOP=1).
begin read only;
set local lock_timeout = '2s';
set local statement_timeout = '10s';
lock table public.saju_chat_threads in access share mode;

do $verify$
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
    raise exception '기존 대화방 캐릭터 제약이 복원되지 않았습니다.';
  end if;

  if to_regclass('pg_temp.saju_chat_character_keys_fixture') is not null then
    raise exception '임시 대화방 검수 테이블이 남아 있습니다.';
  end if;
end;
$verify$;

rollback;

select 'SAJU_CHAT_ALLOW_CHARACTER_KEYS_ROLLBACK_OK' as result;
