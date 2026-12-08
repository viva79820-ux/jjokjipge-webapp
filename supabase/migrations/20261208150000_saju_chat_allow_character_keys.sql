-- 사주 대화방에서 사용할 캐릭터 키를 추가한다.
alter table public.saju_chat_threads
  drop constraint saju_chat_threads_character_key_check,
  add constraint saju_chat_threads_character_key_check
    check (character_key in ('mago', 'seonnyeo', 'todak', 'cheongnam', 'dosa', 'dasibom'));
