do $prerequisite$
begin
  -- 20261229110000의 탈퇴 수정이 먼저 적용되어 있어야 한다.
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.protect_review_row()')),
    E'\r\n', E'\n'
  ), 'UTF8')), 'hex') is distinct from 'ef511b2611b19b8d26a21853d8ee5a658a014c2e137685d662731d50440818d9' then
    raise exception 'POINT_GRANTS_REVIEW_WITHDRAWAL_REQUIRED';
  end if;
end;
$prerequisite$;

alter table public.reviews add column point_rewarded boolean not null default false;

do $review_acl$
begin
  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role_name)
    where pg_catalog.has_column_privilege(
      r.role_name, 'public.reviews', 'point_rewarded', 'INSERT, UPDATE, REFERENCES'
    )
  ) then
    raise exception 'POINT_GRANTS_REVIEW_ACL_UNSAFE';
  end if;
end;
$review_acl$;
grant select (point_rewarded) on public.reviews to anon, authenticated, service_role;

create function public.grant_signup_points(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_amount integer;
begin
  select s.value into v_amount from public.point_settings s where s.key = 'signup_points';
  if coalesce(v_amount, 0) = 0 then
    return 0;
  end if;

  -- 이 열의 관계 잠금을 지급 완료까지 유지해 되돌리기와 지급을 직렬화한다.
  perform r.point_rewarded from public.reviews r where false;
  perform 1
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id and u.email ~ '[^[:space:]]'
    and u.email_confirmed_at is not null and u.is_anonymous is false and p.role <> 'admin'
  for key share of u;
  if not found then
    return 0;
  end if;

  -- 장부와 같은 순서(회원 → 포인트 계정)로 잠근 뒤 기존 지급을 확인한다.
  v_account_id := private.lock_point_account(p_user_id, true);
  if exists (
    select 1 from public.point_transactions t
    where t.account_id = v_account_id and t.type = 'grant' and t.ref_type = 'signup'
  ) then
    return 0;
  end if;

  -- 잠금을 기다리는 동안 바뀐 자격과 설정을 지급 직전에 다시 확인한다.
  select s.value into v_amount
  from auth.users u join public.profiles p on p.id = u.id
  cross join public.point_settings s
  where s.key = 'signup_points' and u.id = p_user_id and u.email ~ '[^[:space:]]'
    and u.email_confirmed_at is not null and u.is_anonymous is false and p.role <> 'admin';
  if coalesce(v_amount, 0) = 0 then
    return 0;
  end if;

  perform public.grant_points(
    p_user_id, 'free', v_amount, pg_catalog.clock_timestamp() + interval '1 year',
    '가입 포인트', 'signup:' || v_account_id, null, 'signup', null
  );
  return v_amount;
end;
$$;

create function public.grant_missing_signup_points(p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_account_id uuid;
  v_count integer := 0;
begin
  if not exists (
    select 1 from public.point_settings s where s.key = 'signup_points' and s.value > 0
  ) then
    return 0;
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception using errcode = '22023', message = 'POINT_INVALID_INPUT';
  end if;

  perform r.point_rewarded from public.reviews r where false;
  for v_user_id in
    select u.id from auth.users u join public.profiles p on p.id = u.id
    where u.email ~ '[^[:space:]]' and u.email_confirmed_at is not null
      and u.is_anonymous is false and p.role <> 'admin'
      and not exists (
        select 1 from public.point_accounts a join public.point_transactions t on t.account_id = a.id
        where a.user_id = u.id and t.type = 'grant' and t.ref_type = 'signup'
      )
    order by u.id
  loop
    -- 장부의 회원 잠금과 충돌하는 모드로, 계정을 아직 만드는 중인 회원도 건너뛴다.
    perform 1 from auth.users u where u.id = v_user_id for update skip locked;
    if not found then
      continue;
    end if;
    select a.id into v_account_id from public.point_accounts a where a.user_id = v_user_id;
    if v_account_id is not null then
      perform 1 from public.point_accounts a where a.id = v_account_id for update skip locked;
      if not found then
        continue;
      end if;
    end if;

    if public.grant_signup_points(v_user_id) > 0 then
      v_count := v_count + 1;
      exit when v_count = p_limit;
    elsif not exists (
      select 1 from public.point_settings s where s.key = 'signup_points' and s.value > 0
    ) then
      exit;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.grant_signup_points(uuid), public.grant_missing_signup_points(integer)
from public, anon, authenticated, service_role;
grant execute on function public.grant_signup_points(uuid), public.grant_missing_signup_points(integer)
to service_role;

create function private.reward_review_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount integer;
  v_rewarded boolean;
begin
  if tg_when = 'BEFORE' then
    -- reviews_protect_row가 끝난 뒤, 후기의 프로필 FK 검사보다 먼저 회원을 잠근다.
    perform 1 from auth.users u where u.id = new.author_id for key share;
    if not found then
      raise exception using errcode = '42501', message = 'REVIEW_NOT_ELIGIBLE';
    end if;
    return new;
  end if;

  -- AFTER INSERT: 충돌로 실제 저장되지 않은 후기는 지급하지 않는다.
  if not exists (
    select 1 from public.point_transactions t
    where t.type = 'grant' and t.ref_type = 'review' and t.ref_id = new.reservation_id
  ) then
    select s.value into v_amount from public.point_settings s where s.key = 'review_points';
    if coalesce(v_amount, 0) = 0 then
      return null;
    end if;
    perform private.lock_point_account(new.author_id, true);
    select
      (select s.value from public.point_settings s where s.key = 'review_points'),
      exists (
        select 1 from public.point_transactions t
        where t.type = 'grant' and t.ref_type = 'review' and t.ref_id = new.reservation_id
      )
    into v_amount, v_rewarded;
    if not v_rewarded then
      if coalesce(v_amount, 0) = 0 then
        return null;
      end if;
      begin
        perform public.grant_points(
          new.author_id, 'free', v_amount, pg_catalog.clock_timestamp() + interval '1 year',
          '후기 포인트', 'review:' || new.reservation_id, null, 'review', new.reservation_id
        );
      exception when raise_exception then
        -- 다른 장부 호출이 먼저 같은 예약을 지급한 충돌만 이미 지급으로 처리한다.
        if sqlerrm <> 'POINT_REQUEST_CONFLICT' or not exists (
          select 1 from public.point_transactions t
          where t.type = 'grant' and t.ref_type = 'review' and t.ref_id = new.reservation_id
        ) then
          raise;
        end if;
      end;
    end if;
  end if;

  update public.reviews set point_rewarded = true where id = new.id;
  return null;
end;
$$;

revoke all on function private.reward_review_points() from public, anon, authenticated, service_role;

create trigger reviews_reward_member_lock
before insert on public.reviews
for each row execute function private.reward_review_points();

create trigger reviews_reward_points
after insert on public.reviews
for each row execute function private.reward_review_points();

-- 지급 호출과 후기 쓰기를 중지한 뒤 실행한다. 잠금 뒤 기록을 재검사한다.
-- BEGIN ROLLBACK SQL
-- begin;
-- set local lock_timeout = '5s';
-- lock table public.reviews in access exclusive mode;
-- lock table public.point_transactions in share mode;
-- do $guard$
-- begin
--   if exists (
--     select 1 from public.point_transactions
--     where type = 'grant' and ref_type in ('signup', 'review')
--   ) or exists (select 1 from public.reviews where point_rewarded) then
--     raise exception 'POINT_GRANTS_ROLLBACK_HAS_REWARDS';
--   end if;
-- end;
-- $guard$;
-- drop trigger reviews_reward_points on public.reviews;
-- drop trigger reviews_reward_member_lock on public.reviews;
-- drop function private.reward_review_points();
-- drop function public.grant_missing_signup_points(integer), public.grant_signup_points(uuid);
-- alter table public.reviews drop column point_rewarded;
-- commit;
-- END ROLLBACK SQL
