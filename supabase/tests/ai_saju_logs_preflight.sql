-- AI 호출 기록과 재조회 실패 기록을 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 전제: 20261203130000_saju_products.sql 다음 20261203130100_saju_orders.sql이 이미 적용되어 있다.
-- 그 두 마이그레이션은 이 파일에 다시 넣지 않는다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261203130200_ai_saju_logs.sql 본문이다.
-- anon·authenticated의 select·insert는 거부되고, service_role의 insert·select는 된다.
-- ok가 true인데 error_code가 있거나 client_key_hash 형식이 틀리면 거부된다.
-- 마지막 SQLSTATE P0001과 AI_SAJU_LOGS_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외로 트랜잭션이 중단되므로 테이블과 검사 행은 남지 않는다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- service_role은 RLS를 우회한다(Supabase service_role 기본).
-- 실제 로그인·Auth 세션·Data API·AI 호출 검증이 아니다.
rollback;
begin;

create function pg_temp.ai_saju_logs_privileges(actor text, relation regclass)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    pg_catalog.array_agg(privilege order by privilege),
    '{}'::text[]
  )
  from pg_catalog.unnest(array[
    'SELECT',
    'INSERT',
    'UPDATE',
    'DELETE',
    'TRUNCATE',
    'REFERENCES',
    'TRIGGER'
  ]::text[]) as privilege
  where pg_catalog.has_table_privilege(actor, relation, privilege);
$$;

create function pg_temp.ai_saju_logs_sequence_privileges(
  actor text,
  sequence regclass
)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    pg_catalog.array_agg(privilege order by privilege),
    '{}'::text[]
  )
  from pg_catalog.unnest(array[
    'SELECT',
    'UPDATE',
    'USAGE'
  ]::text[]) as privilege
  where pg_catalog.has_sequence_privilege(actor, sequence, privilege);
$$;

create function pg_temp.ai_saju_logs_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception 'AI_SAJU_LOGS_ASSERT_FAILED: %', label;
  end if;
end;
$$;

create function pg_temp.ai_saju_logs_expected_error(
  command text,
  expected_state text,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate <> expected_state then
      raise;
    end if;
    return;
  end;
  raise exception 'AI_SAJU_LOGS_EXPECTED_ERROR_MISSING: %', label;
end;
$$;

grant execute on function pg_temp.ai_saju_logs_privileges(text, regclass)
to anon, authenticated, service_role;
grant execute on function pg_temp.ai_saju_logs_sequence_privileges(text, regclass)
to anon, authenticated, service_role;
grant execute on function pg_temp.ai_saju_logs_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.ai_saju_logs_expected_error(text, text, text)
to anon, authenticated, service_role;

-- BEGIN EXACT MIGRATION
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
-- END EXACT MIGRATION

select pg_temp.ai_saju_logs_assert(
  (
    select array_agg(attname::text order by attnum)
    from pg_attribute
    where attrelid = 'public.ai_usage_log'::regclass
      and attnum > 0
      and not attisdropped
  ) = array[
    'id',
    'kind',
    'order_id',
    'provider',
    'model',
    'ok',
    'error_code',
    'input_tokens',
    'output_tokens',
    'cost_usd',
    'latency_ms',
    'prompt_version',
    'created_at'
  ]::text[]
  and (
    select array_agg(attname::text order by attname)
    from pg_attribute
    where attrelid = 'public.ai_usage_log'::regclass
      and attnum > 0
      and not attisdropped
      and attnotnull
  ) = array[
    'created_at',
    'id',
    'input_tokens',
    'kind',
    'latency_ms',
    'model',
    'ok',
    'output_tokens',
    'provider'
  ]::text[]
  and (
    select array_agg(attname::text order by attnum)
    from pg_attribute
    where attrelid = 'public.saju_lookup_attempts'::regclass
      and attnum > 0
      and not attisdropped
  ) = array['id', 'client_key_hash', 'created_at']::text[]
  and (
    select bool_and(attnotnull)
    from pg_attribute
    where attrelid = 'public.saju_lookup_attempts'::regclass
      and attnum > 0
      and not attisdropped
  )
  and (
    select attidentity = 'a' and atttypid = 'bigint'::regtype
    from pg_attribute
    where attrelid = 'public.ai_usage_log'::regclass
      and attname = 'id'
  )
  and (
    select attidentity = 'a' and atttypid = 'bigint'::regtype
    from pg_attribute
    where attrelid = 'public.saju_lookup_attempts'::regclass
      and attname = 'id'
  )
  and (
    select format_type(atttypid, atttypmod) = 'numeric(12,6)'
    from pg_attribute
    where attrelid = 'public.ai_usage_log'::regclass
      and attname = 'cost_usd'
  ),
  '열·identity·numeric(12,6)'
);

select pg_temp.ai_saju_logs_assert(
  (
    select pg_get_expr(d.adbin, d.adrelid) = '0'
    from pg_attrdef d
    join pg_attribute a
      on a.attrelid = d.adrelid
      and a.attnum = d.adnum
    where a.attrelid = 'public.ai_usage_log'::regclass
      and a.attname = 'input_tokens'
  )
  and (
    select pg_get_expr(d.adbin, d.adrelid) = '0'
    from pg_attrdef d
    join pg_attribute a
      on a.attrelid = d.adrelid
      and a.attnum = d.adnum
    where a.attrelid = 'public.ai_usage_log'::regclass
      and a.attname = 'output_tokens'
  )
  and (
    select pg_get_expr(d.adbin, d.adrelid) = 'now()'
    from pg_attrdef d
    join pg_attribute a
      on a.attrelid = d.adrelid
      and a.attnum = d.adnum
    where a.attrelid = 'public.ai_usage_log'::regclass
      and a.attname = 'created_at'
  )
  and (
    select pg_get_expr(d.adbin, d.adrelid) = 'now()'
    from pg_attrdef d
    join pg_attribute a
      on a.attrelid = d.adrelid
      and a.attnum = d.adnum
    where a.attrelid = 'public.saju_lookup_attempts'::regclass
      and a.attname = 'created_at'
  )
  and not exists (
    select 1
    from pg_attrdef d
    join pg_attribute a
      on a.attrelid = d.adrelid
      and a.attnum = d.adnum
    where a.attrelid = 'public.ai_usage_log'::regclass
      and a.attname in ('latency_ms', 'ok', 'kind', 'model', 'provider')
  ),
  '기본값'
);

do $constraints$
declare
  expected text[] := array[
    'ai_usage_log_kind_check',
    'ai_usage_log_provider_check',
    'ai_usage_log_model_check',
    'ai_usage_log_error_code_check',
    'ai_usage_log_input_tokens_check',
    'ai_usage_log_output_tokens_check',
    'ai_usage_log_cost_usd_check',
    'ai_usage_log_latency_ms_check',
    'ai_usage_log_prompt_version_check',
    'ai_usage_log_ok_error_code_check',
    'saju_lookup_attempts_client_key_hash_check'
  ];
  name text;
  def text;
begin
  foreach name in array expected
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = name
        and contype = 'c'
    ) then
      raise exception using
        errcode = 'P0001',
        message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: 제약 없음 ' || name;
    end if;
  end loop;

  select pg_get_constraintdef(oid)
  into def
  from pg_constraint
  where conname = 'ai_usage_log_kind_check';
  if position('report' in lower(def)) = 0
    or position('chat' in lower(def)) = 0
    or position('eval' in lower(def)) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: kind 제약 ' || def;
  end if;

  select pg_get_constraintdef(oid)
  into def
  from pg_constraint
  where conname = 'ai_usage_log_provider_check';
  if position('gemini' in lower(def)) = 0
    or position('openai' in lower(def)) = 0
    or position('mock' in lower(def)) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: provider 제약 ' || def;
  end if;

  select pg_get_constraintdef(oid)
  into def
  from pg_constraint
  where conname = 'ai_usage_log_ok_error_code_check';
  if position('error_code' in lower(def)) = 0
    or position('ok' in lower(def)) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: ok error_code 제약 ' || def;
  end if;

  select pg_get_constraintdef(oid)
  into def
  from pg_constraint
  where conname = 'saju_lookup_attempts_client_key_hash_check';
  if position('[0-9a-f]{64}' in lower(def)) = 0 then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: 해시 제약 ' || def;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.ai_usage_log'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%references saju_orders(id)%'
      and pg_get_constraintdef(oid) ilike '%on delete set null%'
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: saju_orders 참조';
  end if;

  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'ai_usage_log_created_at_idx'
      and indexdef like '%(created_at)%'
  )
  or not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'ai_usage_log_order_id_idx'
      and indexdef like '%(order_id)%'
  )
  or not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_lookup_attempts_client_key_created_idx'
      and indexdef like '%(client_key_hash, created_at)%'
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: 인덱스';
  end if;
end;
$constraints$;

select pg_temp.ai_saju_logs_assert(
  (
    select relrowsecurity and not relforcerowsecurity
    from pg_class
    where oid = 'public.ai_usage_log'::regclass
  )
  and (
    select relrowsecurity and not relforcerowsecurity
    from pg_class
    where oid = 'public.saju_lookup_attempts'::regclass
  )
  and (
    select count(*) = 0
    from pg_policies
    where schemaname = 'public'
      and tablename in ('ai_usage_log', 'saju_lookup_attempts')
  ),
  'RLS는 켜고 정책은 없다'
);

do $privileges$
declare
  actor text;
  relation text;
begin
  foreach actor in array array['public', 'anon', 'authenticated']
  loop
    foreach relation in array array['ai_usage_log', 'saju_lookup_attempts']
    loop
      if pg_temp.ai_saju_logs_privileges(
        actor,
        format('public.%s', relation)::regclass
      ) <> '{}'::text[] then
        raise exception using
          errcode = 'P0001',
          message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: '
            || actor || ' ' || relation || ' 권한';
      end if;
      if pg_temp.ai_saju_logs_sequence_privileges(
        actor,
        format('public.%s_id_seq', relation)::regclass
      ) <> '{}'::text[] then
        raise exception using
          errcode = 'P0001',
          message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: '
            || actor || ' ' || relation || ' 시퀀스 권한';
      end if;
    end loop;
  end loop;

  if pg_temp.ai_saju_logs_privileges(
    'service_role',
    'public.ai_usage_log'::regclass
  ) <> array['INSERT', 'SELECT']::text[] then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: service_role ai_usage_log 권한';
  end if;
  if pg_temp.ai_saju_logs_privileges(
    'service_role',
    'public.saju_lookup_attempts'::regclass
  ) <> array['DELETE', 'INSERT', 'SELECT']::text[] then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: service_role saju_lookup_attempts 권한';
  end if;
  if pg_temp.ai_saju_logs_sequence_privileges(
    'service_role',
    'public.ai_usage_log_id_seq'::regclass
  ) <> array['USAGE']::text[]
  or pg_temp.ai_saju_logs_sequence_privileges(
    'service_role',
    'public.saju_lookup_attempts_id_seq'::regclass
  ) <> array['USAGE']::text[] then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_PREFLIGHT_FAILED: service_role 시퀀스 usage';
  end if;
end;
$privileges$;

set local role service_role;
insert into public.ai_usage_log (
  kind,
  provider,
  model,
  ok,
  latency_ms
) values (
  'report',
  'mock',
  'mock-model',
  true,
  5
);
insert into public.ai_usage_log (
  kind,
  provider,
  model,
  ok,
  error_code,
  input_tokens,
  output_tokens,
  cost_usd,
  latency_ms,
  prompt_version
) values (
  'eval',
  'openai',
  'gpt-test',
  false,
  'timeout',
  3,
  4,
  0,
  9,
  'v1'
);
insert into public.saju_lookup_attempts (client_key_hash)
values (repeat('a', 64));
select pg_temp.ai_saju_logs_assert(
  (
    select count(*) = 2
    from public.ai_usage_log
  )
  and exists (
    select 1
    from public.ai_usage_log
    where kind = 'report'
      and order_id is null
      and provider = 'mock'
      and model = 'mock-model'
      and ok
      and error_code is null
      and input_tokens = 0
      and output_tokens = 0
      and cost_usd is null
      and latency_ms = 5
      and prompt_version is null
  )
  and exists (
    select 1
    from public.ai_usage_log
    where kind = 'eval'
      and provider = 'openai'
      and model = 'gpt-test'
      and not ok
      and error_code = 'timeout'
      and input_tokens = 3
      and output_tokens = 4
      and cost_usd = 0
      and latency_ms = 9
      and prompt_version = 'v1'
  )
  and (
    select count(*) = 1
    from public.saju_lookup_attempts
    where client_key_hash = repeat('a', 64)
  ),
  'service_role insert·select'
);
reset role;

set local role anon;
select pg_temp.ai_saju_logs_expected_error(
  $cmd$select id from public.ai_usage_log$cmd$,
  '42501',
  'anon ai_usage_log select'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.ai_usage_log (
      kind,
      provider,
      model,
      ok,
      latency_ms
    ) values ('chat', 'gemini', 'gemini-test', true, 1)
  $cmd$,
  '42501',
  'anon ai_usage_log insert'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$select id from public.saju_lookup_attempts$cmd$,
  '42501',
  'anon saju_lookup_attempts select'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.saju_lookup_attempts (client_key_hash)
    values ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')
  $cmd$,
  '42501',
  'anon saju_lookup_attempts insert'
);
reset role;

set local role authenticated;
select pg_temp.ai_saju_logs_expected_error(
  $cmd$select id from public.ai_usage_log$cmd$,
  '42501',
  'authenticated ai_usage_log select'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.ai_usage_log (
      kind,
      provider,
      model,
      ok,
      latency_ms
    ) values ('chat', 'gemini', 'gemini-test', true, 1)
  $cmd$,
  '42501',
  'authenticated ai_usage_log insert'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$select id from public.saju_lookup_attempts$cmd$,
  '42501',
  'authenticated saju_lookup_attempts select'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.saju_lookup_attempts (client_key_hash)
    values ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')
  $cmd$,
  '42501',
  'authenticated saju_lookup_attempts insert'
);
reset role;

set local role service_role;
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.ai_usage_log (
      kind,
      provider,
      model,
      ok,
      error_code,
      latency_ms
    ) values ('report', 'mock', 'mock-model', true, 'boom', 0)
  $cmd$,
  '23514',
  'ok true error_code'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.saju_lookup_attempts (client_key_hash)
    values ('abc')
  $cmd$,
  '23514',
  '짧은 해시'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.saju_lookup_attempts (client_key_hash)
    values (repeat('A', 64))
  $cmd$,
  '23514',
  '대문자 해시'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.ai_usage_log (
      kind,
      provider,
      model,
      ok,
      latency_ms
    ) values ('nope', 'mock', 'mock-model', true, 0)
  $cmd$,
  '23514',
  'kind'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    insert into public.ai_usage_log (
      kind,
      provider,
      model,
      ok,
      input_tokens,
      latency_ms
    ) values ('report', 'mock', 'mock-model', true, -1, 0)
  $cmd$,
  '23514',
  'input_tokens'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    update public.ai_usage_log
    set latency_ms = 0
    where kind = 'report'
  $cmd$,
  '42501',
  'service_role ai_usage_log update'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$delete from public.ai_usage_log$cmd$,
  '42501',
  'service_role ai_usage_log delete'
);
select pg_temp.ai_saju_logs_expected_error(
  $cmd$
    update public.saju_lookup_attempts
    set client_key_hash = repeat('b', 64)
  $cmd$,
  '42501',
  'service_role saju_lookup_attempts update'
);
delete from public.saju_lookup_attempts
where client_key_hash = repeat('a', 64);
select pg_temp.ai_saju_logs_assert(
  (
    select count(*) = 0
    from public.saju_lookup_attempts
  )
  and (
    select count(*) = 2
    from public.ai_usage_log
  ),
  'service_role saju_lookup_attempts delete'
);
reset role;

do $preflight_ok$
begin
  raise exception using
    errcode = 'P0001',
    message = 'AI_SAJU_LOGS_PREFLIGHT_OK: 제약·권한, anon·authenticated select·insert 거부, service_role insert·select, ok와 error_code, 해시 형식 검사를 통과. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API·AI 호출 검증이 아니다.';
end;
$preflight_ok$;
