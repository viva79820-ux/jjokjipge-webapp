-- 마스킹 열을 추가하되 기존 후기 조회 권한은 화면 전환까지 유지한다.
do $preflight$
declare
  violation_count bigint;
begin
  lock table public.reviews in access exclusive mode;

  select count(*) into violation_count
  from public.reviews
  where is_published is true and publish_consent is distinct from true;

  if violation_count <> 0 then
    raise exception 'SECURITY_HARDENING_PUBLISHED_WITHOUT_CONSENT: %', violation_count;
  end if;

  -- 채우기 전후에 기존 트리거를 일반 활성 상태 그대로 유지한다.
  if (
    select count(*) from pg_catalog.pg_trigger
    where tgrelid = 'public.reviews'::regclass
      and tgname in ('reviews_protect_row', 'reviews_set_updated_at')
      and tgenabled = 'O'
  ) <> 2 then
    raise exception 'SECURITY_HARDENING_UNEXPECTED_REVIEW_TRIGGERS';
  end if;
end;
$preflight$;

alter table public.reviews
  add constraint reviews_published_requires_consent
    check (not is_published or (publish_consent is not null and publish_consent = true)),
  add column author_name_masked text;

create function private.set_review_author_name_masked()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- ECMAScript String.trim()의 공백과 줄바꿈 문자. PostgreSQL 기본 trim과 다르다.
  name text := pg_catalog.btrim(new.author_name,
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  size integer := pg_catalog.char_length(name);
begin
  new.author_name_masked := case
    when size = 0 then '*'
    when size <= 2 then pg_catalog.left(name, 1) || '*'
    else pg_catalog.left(name, 1)
      || pg_catalog.repeat('*', size - 2)
      || pg_catalog.right(name, 1)
  end;
  return new;
end;
$$;

revoke all on function private.set_review_author_name_masked()
from public, anon, authenticated, service_role;

create trigger reviews_set_author_name_masked
before insert or update on public.reviews
for each row execute function private.set_review_author_name_masked();

-- 새 열만 채운다. 기존 회원 확인과 수정 시각 트리거는 같은 트랜잭션에서 복원한다.
alter table public.reviews
  disable trigger reviews_protect_row,
  disable trigger reviews_set_updated_at;

update public.reviews set author_name_masked = null;

alter table public.reviews
  enable trigger reviews_protect_row,
  enable trigger reviews_set_updated_at,
  alter column author_name_masked set not null;

grant select (author_name_masked) on public.reviews to anon, authenticated;

alter table private.reservation_counters enable row level security;

create function public.release_shop_kcp_approval(p_order_no text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders
  set kcp_approval_started_at = null
  where kcp_order_no = p_order_no
    and status = 'pending_payment'
    and kcp_tno is null
    and kcp_approval_started_at is not null;
  return found;
end;
$$;

revoke all on function public.release_shop_kcp_approval(text)
from public, anon, authenticated, service_role;
grant execute on function public.release_shop_kcp_approval(text) to service_role;

-- 되돌리기: 2단계와 이 열·함수를 쓰는 화면/호출을 먼저 되돌린 뒤 한 트랜잭션에서 실행한다.
-- drop function public.release_shop_kcp_approval(text);
-- alter table private.reservation_counters disable row level security; -- 적용 전에 꺼져 있던 경우만
-- drop trigger reviews_set_author_name_masked on public.reviews;
-- drop function private.set_review_author_name_masked();
-- alter table public.reviews
--   drop column author_name_masked,
--   drop constraint reviews_published_requires_consent;
