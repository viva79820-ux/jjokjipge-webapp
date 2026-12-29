alter table public.reservations
  drop constraint reservations_payment_method_check,
  add constraint reservations_payment_method_check
    check (payment_method in ('bank_transfer', 'card', 'kcp_test', 'kcp_live', 'points')),
  add constraint reservations_points_check check (
    payment_method <> 'points' or (
      status in ('confirmed', 'completed', 'cancelled')
      and confirmed_at is not null
      and depositor_name is null
    )
  );

alter policy reservations_update_admin on public.reservations
  with check ((select private.is_admin()) and (payment_method <> 'points' or status <> 'cancelled'));

-- WITH CHECK는 새 행만 본다. 직접 수정으로 포인트 결제를 다른 수단으로
-- 바꾸거나, 이미 처리된 예약을 다시 확정하지 못하게 한다.
create function private.guard_point_reservation_admin_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'confirmed' or
    (pg_catalog.to_jsonb(new) - array['status', 'completed_at', 'updated_at'])
      is distinct from (pg_catalog.to_jsonb(old) - array['status', 'completed_at', 'updated_at'])
  then
    raise exception using errcode = '42501', message = 'POINT_RESERVATION_ADMIN_UPDATE_FORBIDDEN';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_point_reservation_admin_update()
  from public, anon, authenticated, service_role;

create trigger reservations_guard_points_admin_update
  before update on public.reservations for each row
  when (current_user = 'authenticated' and (old.payment_method = 'points' or new.payment_method = 'points'))
  execute function private.guard_point_reservation_admin_update();

-- 기존 함수는 예약부터 수정했다. 취소와 같은 순서로 회원을 먼저 잠근다.
-- FOR UPDATE는 포인트 결제·취소가 잡는 회원의 KEY SHARE와도 충돌한다.
create or replace function private.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_id uuid := (select auth.uid());
begin
  if current_id is null then
    raise exception using errcode = '42501', message = '로그인이 필요합니다.';
  end if;

  perform 1 from auth.users where id = current_id for update;
  if not found then
    raise exception using errcode = '42501', message = '계정을 찾을 수 없습니다.';
  end if;

  update public.reservations set user_id = null where user_id = current_id;

  if pg_catalog.to_regclass('public.orders') is not null then
    if not exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = pg_catalog.to_regclass('public.orders')
        and attname = 'user_id'
        and not attisdropped
        and not attnotnull
    ) then
      raise exception using
        errcode = 'P0001',
        message = '주문 회원 연결을 끊을 수 없어 탈퇴를 중단했습니다.';
    end if;

    execute 'update public.orders set user_id = null where user_id = $1' using current_id;
  end if;

  update public.inquiries set user_id = null where user_id = current_id;
  delete from auth.users where id = current_id;

  if exists (select 1 from public.profiles where id = current_id) then
    raise exception using errcode = 'P0001', message = '프로필이 삭제되지 않았습니다.';
  end if;
end;
$$;

create function public.create_point_reservation(
  p_reservation_id uuid, p_user_id uuid, p_counselor_id uuid, p_product_id uuid,
  p_price integer, p_starts_at timestamptz, p_customer_name text,
  p_customer_phone text, p_customer_email text
)
returns table(reservation_id uuid, reservation_no text, confirmed_at timestamptz, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.reservations%rowtype;
  v_product public.consult_products%rowtype;
  v_confirmed_at timestamptz;
begin
  if private.lock_point_account(p_user_id, false) is null then
    raise exception 'POINT_BALANCE_INSUFFICIENT';
  end if;

  -- 재요청은 원래 저장값과 비교한다. 취소는 이미 있는 예약을 계정보다 먼저
  -- 잠그므로, 여기서는 기존 예약을 잠그지 않는다.
  select r.* into v_reservation from public.reservations r where r.id = p_reservation_id;
  if not found then
    perform 1 from public.counselors c where c.id = p_counselor_id
      and c.is_active and c.approval_status = 'approved' for share;
    if not found then
      raise exception 'POINT_PRODUCT_UNAVAILABLE';
    end if;

    select p.* into v_product from public.consult_products p where p.id = p_product_id
      and p.counselor_id = p_counselor_id and p.is_active for share;
    if not found then
      raise exception 'POINT_PRODUCT_UNAVAILABLE';
    end if;
    if v_product.price is distinct from p_price then
      raise exception 'POINT_PRICE_CHANGED';
    end if;

    v_confirmed_at := pg_catalog.clock_timestamp();
    if p_reservation_id is null or p_starts_at is null
      or not pg_catalog.isfinite(p_starts_at) or p_starts_at <= v_confirmed_at then
      raise exception 'POINT_INVALID_INPUT';
    end if;

    -- 같은 ID를 다른 회원이 동시에 제출한 경우만 별도로 처리한다.
    -- 시간 겹침(23P01)은 기존 배제 제약에서 그대로 전달한다.
    insert into public.reservations as r (
      id, user_id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
      customer_name, customer_phone, customer_email, payment_method, status, confirmed_at
    ) values (
      p_reservation_id, p_user_id, p_counselor_id, v_product.id, v_product.name, v_product.minutes,
      v_product.price, p_starts_at, p_starts_at + pg_catalog.make_interval(mins => v_product.minutes),
      p_customer_name, p_customer_phone, p_customer_email, 'points', 'confirmed', v_confirmed_at
    )
    on conflict (id) do nothing returning r.* into v_reservation;

    if found then
      perform public.spend_points(
        p_user_id, v_product.price, 'reservation', p_reservation_id, 'reservation:' || p_reservation_id
      );
      return query select v_reservation.id, v_reservation.reservation_no, v_reservation.confirmed_at, false;
      return;
    end if;

    select r.* into v_reservation from public.reservations r where r.id = p_reservation_id;
  end if;

  if not found or v_reservation.payment_method <> 'points' or
    (v_reservation.user_id, v_reservation.counselor_id, v_reservation.product_id, v_reservation.price,
      v_reservation.starts_at, v_reservation.customer_name, v_reservation.customer_phone, v_reservation.customer_email)
    is distinct from
    (p_user_id, p_counselor_id, p_product_id, p_price, p_starts_at, p_customer_name, p_customer_phone, p_customer_email)
  then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  return query select v_reservation.id, v_reservation.reservation_no, v_reservation.confirmed_at, true;
end;
$$;

create function public.cancel_point_reservation(
  p_reservation_id uuid, p_admin_id uuid, p_cancel_reason text
)
returns table(reservation_id uuid, restored_amount integer, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.reservations%rowtype;
  v_spend public.point_transactions%rowtype;
  v_reason text := pg_catalog.btrim(p_cancel_reason);
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise exception using errcode = '42501', message = 'POINT_ADMIN_REQUIRED';
  end if;
  if v_reason is null or pg_catalog.char_length(v_reason) not between 1 and 500
    or v_reason !~ '[^[:space:]]' then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  -- 탈퇴가 먼저 끝나면 회원 행은 사라져도 예약과 포인트 계정은 남는다.
  perform 1 from auth.users u join public.reservations r on r.user_id = u.id
  where r.id = p_reservation_id and r.payment_method = 'points'
  for key share of u;

  select r.* into v_reservation from public.reservations r where r.id = p_reservation_id for update;
  if not found or v_reservation.payment_method <> 'points'
    or v_reservation.status not in ('confirmed', 'cancelled') then
    raise exception 'POINT_RESERVATION_INVALID_STATE';
  end if;
  if v_reservation.status = 'cancelled' then
    return query select v_reservation.id, v_reservation.price, true;
    return;
  end if;

  select s.* into v_spend from public.point_transactions s
  where s.type = 'spend' and s.ref_type = 'reservation' and s.ref_id = p_reservation_id;
  if not found then
    raise exception 'POINT_SPEND_NOT_FOUND';
  end if;
  if v_spend.paid_amount::bigint + v_spend.free_amount <> v_reservation.price then
    raise exception 'POINT_RESERVATION_INVALID_STATE';
  end if;

  -- restore_points가 계정을 잠근 뒤에만 예약을 바꾼다. 그 전에는 배제 제약의
  -- 검사에서 이 예약이 확정 상태로 보여 새 결제가 계정 잠금을 쥐고 기다리지 않는다.
  perform public.restore_points(
    v_spend.id, v_reservation.price, '전화상담 예약 취소', 'reservation_refund:' || p_reservation_id, p_admin_id
  );
  update public.reservations r
  set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(), cancel_reason = v_reason
  where r.id = v_reservation.id;
  return query select v_reservation.id, v_reservation.price, false;
end;
$$;

revoke all on function
  public.create_point_reservation(uuid, uuid, uuid, uuid, integer, timestamptz, text, text, text),
  public.cancel_point_reservation(uuid, uuid, text)
from public, anon, authenticated, service_role;
grant execute on function
  public.create_point_reservation(uuid, uuid, uuid, uuid, integer, timestamptz, text, text, text),
  public.cancel_point_reservation(uuid, uuid, text)
to service_role;

-- BEGIN ROLLBACK SQL
-- begin;
-- set local lock_timeout = '5s';
-- lock table public.reservations in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.reservations where payment_method = 'points') then
--     raise exception 'POINT_RESERVATIONS_ROLLBACK_HAS_HISTORY';
--   end if;
-- end;
-- $guard$;
-- drop function public.cancel_point_reservation(uuid, uuid, text),
--   public.create_point_reservation(uuid, uuid, uuid, uuid, integer, timestamptz, text, text, text);
-- drop trigger reservations_guard_points_admin_update on public.reservations;
-- drop function private.guard_point_reservation_admin_update();
-- alter policy reservations_update_admin on public.reservations
--   with check ((select private.is_admin()));
-- alter table public.reservations
--   drop constraint reservations_points_check,
--   drop constraint reservations_payment_method_check,
--   add constraint reservations_payment_method_check
--     check (payment_method in ('bank_transfer', 'card', 'kcp_test', 'kcp_live'));
--
-- create or replace function private.delete_own_account()
-- returns void
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   current_id uuid := (select auth.uid());
-- begin
--   if current_id is null then
--     raise exception using
--       errcode = '42501',
--       message = '로그인이 필요합니다.';
--   end if;
--
--   if not exists (
--     select 1
--     from auth.users
--     where id = current_id
--   ) then
--     raise exception using
--       errcode = '42501',
--       message = '계정을 찾을 수 없습니다.';
--   end if;
--
--   update public.reservations
--   set user_id = null
--   where user_id = current_id;
--
--   if pg_catalog.to_regclass('public.orders') is not null then
--     if not exists (
--       select 1
--       from pg_catalog.pg_attribute
--       where attrelid = pg_catalog.to_regclass('public.orders')
--         and attname = 'user_id'
--         and not attisdropped
--         and not attnotnull
--     ) then
--       raise exception using
--         errcode = 'P0001',
--         message = '주문 회원 연결을 끊을 수 없어 탈퇴를 중단했습니다.';
--     end if;
--
--     execute 'update public.orders set user_id = null where user_id = $1'
--       using current_id;
--   end if;
--
--   update public.inquiries
--   set user_id = null
--   where user_id = current_id;
--
--   delete from auth.users
--   where id = current_id;
--
--   if exists (
--     select 1
--     from public.profiles
--     where id = current_id
--   ) then
--     raise exception using
--       errcode = 'P0001',
--       message = '프로필이 삭제되지 않았습니다.';
--   end if;
-- end;
-- $$;
-- commit;
-- END ROLLBACK SQL
