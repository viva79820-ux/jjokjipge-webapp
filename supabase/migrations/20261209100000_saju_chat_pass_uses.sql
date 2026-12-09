-- 유료 질문의 차감·답변 저장·복구를 서버가 발급한 요청 ID로 관리한다.
create table public.saju_chat_pass_uses (
  request_id uuid primary key,
  pass_id uuid not null references public.saju_chat_passes (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  thread_id uuid references public.saju_chat_threads (id) on delete set null,
  status text not null default 'consumed'
    check (status in ('consumed', 'committed', 'released')),
  created_at timestamptz not null default pg_catalog.now(),
  settled_at timestamptz,
  constraint saju_chat_pass_uses_settled_at_check
    check ((status = 'consumed') = (settled_at is null))
);

create index saju_chat_pass_uses_pending_idx
on public.saju_chat_pass_uses (user_id, created_at)
where status = 'consumed';

-- 보관 기간 파기와 회원 탈퇴에서 사용 기록 전체를 훑지 않도록 외래키 열을 인덱싱한다.
create index saju_chat_pass_uses_pass_id_idx
on public.saju_chat_pass_uses (pass_id);

create index saju_chat_pass_uses_user_id_idx
on public.saju_chat_pass_uses (user_id)
where user_id is not null;

create index saju_chat_pass_uses_thread_id_idx
on public.saju_chat_pass_uses (thread_id)
where thread_id is not null;

alter table public.saju_chat_pass_uses enable row level security;

revoke all on public.saju_chat_pass_uses
from public, anon, authenticated, service_role;

-- 서버는 기록을 조회할 수 있고, 상태 변경은 아래 함수에서만 한다.
grant select on public.saju_chat_pass_uses to service_role;

alter table public.saju_chat_messages
add column pass_request_id uuid
  references public.saju_chat_pass_uses (request_id) on delete set null;

create unique index saju_chat_messages_pass_request_id_idx
on public.saju_chat_messages (pass_request_id)
where pass_request_id is not null;

create function public.consume_saju_chat_pass_use(
  p_request_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_now timestamptz default pg_catalog.now()
)
returns table (pass_id uuid, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  pass_use public.saju_chat_pass_uses%rowtype;
  chosen_id uuid;
begin
  -- 아직 행이 없는 요청도 같은 ID의 첫 차감을 기다리게 한다.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('saju_chat_pass_use:' || p_request_id::text, 0)
  );

  select * into pass_use
  from public.saju_chat_pass_uses as uses
  where uses.request_id = p_request_id
  for update;

  if found then
    if pass_use.user_id is distinct from p_user_id then
      raise exception 'SAJU_CHAT_PASS_USE_MISMATCH';
    end if;

    if pass_use.status <> 'consumed' then
      raise exception 'SAJU_CHAT_PASS_USE_SETTLED';
    end if;

    return query
    select pass.id, pass.questions_total - pass.questions_used
    from public.saju_chat_passes as pass
    where pass.id = pass_use.pass_id;
    return;
  end if;

  -- 파기 함수와 같은 순서로 대화방을 잡은 뒤 상담권을 고른다.
  perform thread.id
  from public.saju_chat_threads as thread
  where thread.id = p_thread_id
  for key share;

  select candidate.id into chosen_id
  from public.saju_chat_passes as candidate
  where candidate.user_id = p_user_id
    and candidate.payment_status = 'paid'
    and candidate.expires_at > p_now
    and candidate.questions_used < candidate.questions_total
  order by candidate.expires_at asc
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  insert into public.saju_chat_pass_uses (request_id, pass_id, user_id, thread_id)
  values (p_request_id, chosen_id, p_user_id, p_thread_id);

  return query
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used + 1
  where pass.id = chosen_id
  returning pass.id, pass.questions_total - pass.questions_used;
end;
$$;

create function public.save_saju_chat_pass_answer(
  p_request_id uuid,
  p_thread_id uuid,
  p_question text,
  p_answer jsonb,
  p_prompt_version text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pass_use public.saju_chat_pass_uses%rowtype;
  message_created_at timestamptz;
  answer_id uuid;
begin
  -- 파기가 대화방·상담권을 잠근 뒤 사용 기록을 갱신하므로, 메시지의
  -- 외래키가 필요로 하는 잠금을 사용 기록보다 먼저 얻는다.
  perform thread.id
  from public.saju_chat_threads as thread
  where thread.id = p_thread_id
  for key share;

  perform pass.id
  from public.saju_chat_passes as pass
  join public.saju_chat_pass_uses as uses on uses.pass_id = pass.id
  where uses.request_id = p_request_id and uses.status = 'consumed'
  for key share of pass;

  select * into pass_use
  from public.saju_chat_pass_uses as uses
  where uses.request_id = p_request_id
  for update;

  if not found or pass_use.thread_id is distinct from p_thread_id then
    raise exception 'SAJU_CHAT_PASS_USE_MISMATCH';
  end if;

  if pass_use.status <> 'consumed' then
    raise exception 'SAJU_CHAT_PASS_USE_SETTLED';
  end if;

  if p_question is null or p_question !~ '[^[:space:]]'
    or pg_catalog.jsonb_typeof(p_answer) is distinct from 'object'
  then
    raise exception 'SAJU_CHAT_PASS_ANSWER_INVALID';
  end if;

  message_created_at := pg_catalog.clock_timestamp();

  insert into public.saju_chat_messages (
    thread_id, role, content, locked, pass_id, created_at
  )
  values (
    p_thread_id, 'user', pg_catalog.jsonb_build_object('text', p_question),
    false, null, message_created_at
  );

  insert into public.saju_chat_messages (
    thread_id, role, content, locked, pass_id, pass_request_id, prompt_version, created_at
  )
  values (
    p_thread_id, 'assistant', p_answer, false, pass_use.pass_id,
    p_request_id, p_prompt_version, message_created_at + interval '1 millisecond'
  )
  returning id into answer_id;

  update public.saju_chat_pass_uses
  set status = 'committed', settled_at = pg_catalog.clock_timestamp()
  where request_id = p_request_id;

  return answer_id;
end;
$$;

create function public.release_saju_chat_pass_use(p_request_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  pass_use public.saju_chat_pass_uses%rowtype;
  remaining integer;
begin
  -- 상담권 삭제가 사용 기록에 연쇄 적용되므로, 삭제와 잠금 순서를 맞춘다.
  perform pass.id
  from public.saju_chat_passes as pass
  join public.saju_chat_pass_uses as uses on uses.pass_id = pass.id
  where uses.request_id = p_request_id and uses.status = 'consumed'
  for no key update of pass;

  select * into pass_use
  from public.saju_chat_pass_uses as uses
  where uses.request_id = p_request_id
  for update;

  if not found or pass_use.status <> 'consumed' then
    return null;
  end if;

  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used - 1
  where pass.id = pass_use.pass_id and pass.questions_used > 0
  returning pass.questions_total - pass.questions_used into remaining;

  if not found then
    select pass.questions_total - pass.questions_used into remaining
    from public.saju_chat_passes as pass
    where pass.id = pass_use.pass_id;
  end if;

  update public.saju_chat_pass_uses
  set status = 'released', settled_at = pg_catalog.clock_timestamp()
  where request_id = p_request_id;

  return remaining;
end;
$$;

create function public.settle_stale_saju_chat_pass_uses(
  p_user_id uuid,
  p_before timestamptz
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  stale_request_id uuid;
  released_count integer := 0;
begin
  -- 동시에 정리하더라도 상담권 잠금 순서를 맞춘다. 상태는 복구 함수가 다시 확인한다.
  for stale_request_id in
    select uses.request_id
    from public.saju_chat_pass_uses as uses
    where uses.user_id = p_user_id
      and uses.status = 'consumed'
      and uses.created_at < p_before
    order by uses.pass_id, uses.request_id
  loop
    if public.release_saju_chat_pass_use(stale_request_id) is not null then
      released_count := released_count + 1;
    end if;
  end loop;

  return released_count;
end;
$$;

revoke all on function
  public.consume_saju_chat_pass_use(uuid, uuid, uuid, timestamptz),
  public.save_saju_chat_pass_answer(uuid, uuid, text, jsonb, text),
  public.release_saju_chat_pass_use(uuid),
  public.settle_stale_saju_chat_pass_uses(uuid, timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  public.consume_saju_chat_pass_use(uuid, uuid, uuid, timestamptz),
  public.save_saju_chat_pass_answer(uuid, uuid, text, jsonb, text),
  public.release_saju_chat_pass_use(uuid),
  public.settle_stale_saju_chat_pass_uses(uuid, timestamptz)
to service_role;

-- 되돌리기: 새 함수를 호출하는 앱을 배포하기 전에 아래 순서로 제거한다.
-- drop function public.settle_stale_saju_chat_pass_uses(uuid, timestamptz);
-- drop function public.save_saju_chat_pass_answer(uuid, uuid, text, jsonb, text);
-- drop function public.release_saju_chat_pass_use(uuid);
-- drop function public.consume_saju_chat_pass_use(uuid, uuid, uuid, timestamptz);
-- drop index public.saju_chat_messages_pass_request_id_idx;
-- alter table public.saju_chat_messages drop column pass_request_id;
-- drop table public.saju_chat_pass_uses;
