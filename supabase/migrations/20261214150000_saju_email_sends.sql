-- 결과지와 무료 풀이 이메일을 보낸 횟수를 세는 기록이다. 남용 제한은 이후 서버가 행 수로 판단한다.
-- client_key_hash와 recipient_hash는 64자 소문자 hex다. 재조회 실패 기록과 같은 해시 형식이다.
-- 접속 원문과 이메일 원문은 저장하지 않는다.
-- 서버(service_role)만 읽고 쓰고 지운다. public·anon·authenticated에는 권한을 주지 않는다.
-- 만든 지 24시간이 지난 행은 이후 앱 코드가 지운다. 기존 표와 purge_saju_retention은 바꾸지 않는다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_email_sends') is not null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_EMAIL_SENDS_ALREADY_EXISTS';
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
      message = 'SAJU_EMAIL_SENDS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_EMAIL_SENDS_PREREQUISITE_FAILED: public.saju_orders RLS 비활성';
  end if;
end;
$prerequisite$;

create table public.saju_email_sends (
  id bigint generated always as identity primary key,
  kind text not null
    constraint saju_email_sends_kind_check
    check (kind in ('report', 'preview')),
  order_id uuid null references public.saju_orders(id) on delete cascade,
  client_key_hash text not null
    constraint saju_email_sends_client_key_hash_check
    check (client_key_hash ~ '^[0-9a-f]{64}$'),
  recipient_hash text not null
    constraint saju_email_sends_recipient_hash_check
    check (recipient_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint saju_email_sends_kind_order_id_check
    check (
      (kind = 'report' and order_id is not null)
      or (kind = 'preview' and order_id is null)
    )
);

create index saju_email_sends_client_key_created_idx
on public.saju_email_sends (client_key_hash, created_at);

create index saju_email_sends_recipient_created_idx
on public.saju_email_sends (recipient_hash, created_at);

create index saju_email_sends_order_id_created_idx
on public.saju_email_sends (order_id, created_at);

alter table public.saju_email_sends enable row level security;

revoke all on public.saju_email_sends
from public, anon, authenticated, service_role;

grant select, insert, delete on public.saju_email_sends to service_role;

revoke all on sequence public.saju_email_sends_id_seq
from public, anon, authenticated, service_role;

grant usage on sequence public.saju_email_sends_id_seq to service_role;
