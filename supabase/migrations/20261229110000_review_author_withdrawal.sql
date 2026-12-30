-- 포인트 장부보다 먼저, 기존 후기 보호 함수만 바꾼다.
do $prerequisite$
begin
  -- 기준 main(e82f0e50)의 함수 정의가 바뀌었으면 덮어쓰지 않는다.
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.protect_review_row()')),
    E'\r\n', E'\n'
  ), 'UTF8')), 'hex') is distinct from '4116fca53987f50e9773e665303b960538d7ffb41babd92acd70e6deddb04cb9' then
    raise exception 'REVIEW_AUTHOR_WITHDRAWAL_BASELINE_MISMATCH';
  end if;
end;
$prerequisite$;

create or replace function private.protect_review_row()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.author_id is distinct from (select auth.uid())
      or new.product_id is not null
      or new.counselor_id is null
      or new.reservation_id is null
    then
      raise exception using
        errcode = '42501',
        message = 'REVIEW_INSERT_FORBIDDEN';
    end if;

    if not exists (
      select 1
      from public.reservations as reservation
      where reservation.id = new.reservation_id
        and reservation.user_id = (select auth.uid())
        and reservation.status = 'completed'
        and reservation.counselor_id = new.counselor_id
        and reservation.customer_name = new.author_name
    ) then
      raise exception using
        errcode = '42501',
        message = 'REVIEW_NOT_ELIGIBLE';
    end if;

    new.hidden_by_admin := false;
    new.is_published := new.publish_consent;
    return new;
  end if;

  -- 프로필 삭제의 FK 동작만 허용한다. 후기 본문과 지급 표시는 유지한다.
  if pg_catalog.pg_trigger_depth() > 1
    and old.author_id is not null and new.author_id is null
    and pg_catalog.to_jsonb(new) - 'author_id' = pg_catalog.to_jsonb(old) - 'author_id'
  then
    if not exists (select 1 from public.profiles p where p.id = old.author_id) then
      return new;
    end if;
  end if;

  if new.counselor_id is distinct from old.counselor_id
    or new.product_id is distinct from old.product_id
    or new.author_id is distinct from old.author_id
    or new.author_name is distinct from old.author_name
    or new.reservation_id is distinct from old.reservation_id
    or new.created_at is distinct from old.created_at
    or new.hidden_by_admin is distinct from old.hidden_by_admin
  then
    raise exception using
      errcode = '42501',
      message = 'REVIEW_COLUMN_FORBIDDEN';
  end if;

  if (select private.is_admin())
    and new.is_published is distinct from old.is_published
    and new.publish_consent is not distinct from old.publish_consent
    and new.rating is not distinct from old.rating
    and new.body is not distinct from old.body
  then
    new.hidden_by_admin := not new.is_published;
    return new;
  end if;

  if old.author_id is distinct from (select auth.uid()) then
    raise exception using
      errcode = '42501',
      message = 'REVIEW_UPDATE_FORBIDDEN';
  end if;

  new.hidden_by_admin := old.hidden_by_admin;
  if new.hidden_by_admin then
    new.is_published := false;
  elsif new.publish_consent is distinct from old.publish_consent then
    new.is_published := new.publish_consent;
  else
    new.is_published := old.is_published;
  end if;
  return new;
end;
$$;

-- 후속 마이그레이션부터 역순으로 되돌린다. 이미 탈퇴한 회원과 연결은 복원하지 않는다.
-- BEGIN ROLLBACK SQL
-- begin;
-- do $guard$
-- begin
--   if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(
--     pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.protect_review_row()')),
--     E'\r\n', E'\n'
--   ), 'UTF8')), 'hex') is distinct from 'ef511b2611b19b8d26a21853d8ee5a658a014c2e137685d662731d50440818d9' then
--     raise exception 'REVIEW_AUTHOR_WITHDRAWAL_ROLLBACK_MISMATCH';
--   end if;
-- end;
-- $guard$;
-- create or replace function private.protect_review_row()
-- returns trigger
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- begin
--   if tg_op = 'INSERT' then
--     if new.author_id is distinct from (select auth.uid())
--       or new.product_id is not null
--       or new.counselor_id is null
--       or new.reservation_id is null
--     then
--       raise exception using
--         errcode = '42501',
--         message = 'REVIEW_INSERT_FORBIDDEN';
--     end if;
--
--     if not exists (
--       select 1
--       from public.reservations as reservation
--       where reservation.id = new.reservation_id
--         and reservation.user_id = (select auth.uid())
--         and reservation.status = 'completed'
--         and reservation.counselor_id = new.counselor_id
--         and reservation.customer_name = new.author_name
--     ) then
--       raise exception using
--         errcode = '42501',
--         message = 'REVIEW_NOT_ELIGIBLE';
--     end if;
--
--     new.hidden_by_admin := false;
--     new.is_published := new.publish_consent;
--     return new;
--   end if;
--
--   if new.counselor_id is distinct from old.counselor_id
--     or new.product_id is distinct from old.product_id
--     or new.author_id is distinct from old.author_id
--     or new.author_name is distinct from old.author_name
--     or new.reservation_id is distinct from old.reservation_id
--     or new.created_at is distinct from old.created_at
--     or new.hidden_by_admin is distinct from old.hidden_by_admin
--   then
--     raise exception using
--       errcode = '42501',
--       message = 'REVIEW_COLUMN_FORBIDDEN';
--   end if;
--
--   if (select private.is_admin())
--     and new.is_published is distinct from old.is_published
--     and new.publish_consent is not distinct from old.publish_consent
--     and new.rating is not distinct from old.rating
--     and new.body is not distinct from old.body
--   then
--     new.hidden_by_admin := not new.is_published;
--     return new;
--   end if;
--
--   if old.author_id is distinct from (select auth.uid()) then
--     raise exception using
--       errcode = '42501',
--       message = 'REVIEW_UPDATE_FORBIDDEN';
--   end if;
--
--   new.hidden_by_admin := old.hidden_by_admin;
--   if new.hidden_by_admin then
--     new.is_published := false;
--   elsif new.publish_consent is distinct from old.publish_consent then
--     new.is_published := new.publish_consent;
--   else
--     new.is_published := old.is_published;
--   end if;
--   return new;
-- end;
-- $$;
-- commit;
-- END ROLLBACK SQL
