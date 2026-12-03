-- AI 호출 한 번을 한 행으로 남긴다. 결과지와 1월 대화가 함께 쓰고, 월 비용 한도를 이 표로 계산한다.
-- 요청·응답 본문, 이름, 연락처, 생년월일은 넣지 않는다. 서버(service_role)만 읽고 쓴다.
-- 재조회를 같은 기기에서 10분에 5번 틀리면 잠그기 위해 실패 시각만 남긴다.
-- 기기 식별값은 서버가 해시해서 넣고, 연락처 원문은 넣지 않는다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.ai_usage_log') is not null
    or to_regclass('public.saju_lookup_attempts') is not null
  then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_ALREADY_EXISTS';
  end if;

  if to_regclass('public.saju_orders') is null then
    missing := array_append(missing, 'public.saju_orders');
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
      message = 'AI_SAJU_LOGS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREREQUISITE_FAILED: public.saju_orders RLS 비활성';
  end if;
end;
$prerequisite$;

create table public.ai_usage_log (
  id bigint generated always as identity primary key,
  kind text not null constraint ai_usage_log_kind_check
    check (kind in ('report', 'chat', 'eval')),
  order_id uuid null references public.saju_orders(id) on delete set null,
  provider text not null constraint ai_usage_log_provider_check
    check (provider in ('gemini', 'openai', 'mock')),
  model text not null constraint ai_usage_log_model_check
    check (char_length(model) between 1 and 100),
  ok boolean not null,
  error_code text null constraint ai_usage_log_error_code_check
    check (
      error_code is null
      or char_length(error_code) between 1 and 40
    ),
  input_tokens integer not null default 0
    constraint ai_usage_log_input_tokens_check
    check (input_tokens >= 0),
  output_tokens integer not null default 0
    constraint ai_usage_log_output_tokens_check
    check (output_tokens >= 0),
  cost_usd numeric(12,6) null constraint ai_usage_log_cost_usd_check
    check (cost_usd is null or cost_usd >= 0),
  latency_ms integer not null constraint ai_usage_log_latency_ms_check
    check (latency_ms >= 0),
  prompt_version text null constraint ai_usage_log_prompt_version_check
    check (
      prompt_version is null
      or char_length(prompt_version) between 1 and 40
    ),
  created_at timestamptz not null default now(),
  constraint ai_usage_log_ok_error_code_check
    check (not ok or error_code is null)
);

create table public.saju_lookup_attempts (
  id bigint generated always as identity primary key,
  client_key_hash text not null
    constraint saju_lookup_attempts_client_key_hash_check
    check (client_key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index ai_usage_log_created_at_idx
on public.ai_usage_log (created_at);

create index ai_usage_log_order_id_idx
on public.ai_usage_log (order_id);

create index saju_lookup_attempts_client_key_created_idx
on public.saju_lookup_attempts (client_key_hash, created_at);

alter table public.ai_usage_log enable row level security;
alter table public.saju_lookup_attempts enable row level security;

revoke all on public.ai_usage_log, public.saju_lookup_attempts
from public, anon, authenticated, service_role;

grant select, insert on public.ai_usage_log to service_role;
grant select, insert, delete on public.saju_lookup_attempts to service_role;

revoke all on sequence public.ai_usage_log_id_seq,
  public.saju_lookup_attempts_id_seq
from public, anon, authenticated, service_role;

grant usage on sequence public.ai_usage_log_id_seq to service_role;
grant usage on sequence public.saju_lookup_attempts_id_seq to service_role;
