create function public.begin_saju_chat_pass_use(
  p_request_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_now timestamptz default pg_catalog.now()
)
returns table (pass_id uuid, remaining integer, use_state text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  existing_use record;
begin
  -- 기존 차감 함수와 같은 잠금으로 요청의 첫 처리 여부를 판단한다.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('saju_chat_pass_use:' || p_request_id::text, 0)
  );

  -- 상태와 잔여 수를 한 번에 읽어 저장·복구와 겹쳐도 같은 시점의 값을 돌려준다.
  select uses.user_id, uses.thread_id, uses.status,
    pass.id as pass_id, pass.questions_total - pass.questions_used as remaining
  into existing_use
  from public.saju_chat_pass_uses as uses
  join public.saju_chat_passes as pass on pass.id = uses.pass_id
  where uses.request_id = p_request_id;

  if found then
    if existing_use.user_id is distinct from p_user_id
      or existing_use.thread_id is distinct from p_thread_id
    then
      raise exception 'SAJU_CHAT_PASS_USE_MISMATCH';
    end if;

    return query
    select existing_use.pass_id, existing_use.remaining,
      case existing_use.status
        when 'consumed' then 'in_progress'
        else existing_use.status
      end;
    return;
  end if;

  return query
  select consumed.pass_id, consumed.remaining, 'started'::text
  from public.consume_saju_chat_pass_use(p_request_id, p_user_id, p_thread_id, p_now)
    as consumed;
end;
$$;

revoke all on function public.begin_saju_chat_pass_use(uuid, uuid, uuid, timestamptz)
from public, anon, authenticated, service_role;

grant execute on function public.begin_saju_chat_pass_use(uuid, uuid, uuid, timestamptz)
to service_role;

-- 되돌리기
-- drop function public.begin_saju_chat_pass_use(uuid, uuid, uuid, timestamptz);
