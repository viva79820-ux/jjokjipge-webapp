-- 입금 기한 경과 되돌림 검사.
-- 반영 담당이 운영 DB에서 이 파일 전체를 한 번에 실행한다. 이 작업에서는 실행하지 않는다.
-- 한 트랜잭션에서 임시 매장·상담사·상담 상품·예약을 넣고, 마지막 성공 예외로 전체를 되돌린다.
-- 고정 UUID와 example.invalid 메일을 쓴다. storage 객체는 만들지 않는다.
-- SQL 편집기의 테이블 소유자 역할로 실행한다. anon·authenticated에는 예약 insert가 없다.
-- 기한 경과 UPDATE는 lib/reservations/expire-reservations.ts 의 cancelExpiredDeposits 와 같다.
-- status가 pending_payment이고 created_at이 now()보다 24시간 이상 오래된 행을
-- status cancelled, cancel_reason '입금 기한 경과'로 바꾼다. bookingConfig.depositHours는 24다.
-- 같은 조건의 운영 행이 있으면 이 트랜잭션 안에서 함께 바뀌고, 성공 예외로 되돌아간다.
-- 입금 확인 UPDATE는 lib/admin/reservation-actions.ts 가 거는 id·status·updated_at 조건과 같다.
-- 확정 패치는 읽은 status가 pending_payment일 때만 만든다(lib/admin/reservation-rules.ts).
-- 성공은 SQLSTATE P0001과 DEPOSIT_EXPIRY_CHECK_OK 예외뿐이다. 변경을 남기지 않는다.
rollback;
begin;

do $deposit_expiry_check$
<<deposit_expiry_check>>
declare
  store_id uuid := 'a1111111-1111-4111-8111-111111111111';
  counselor_id uuid := 'a2222222-2222-4222-8222-222222222222';
  product_id uuid := 'a3333333-3333-4333-8333-333333333333';
  reservation_a uuid := 'a4444444-4444-4444-8444-444444444444';
  reservation_b uuid := 'a5555555-5555-4555-8555-555555555555';
  reservation_c uuid := 'a6666666-6666-4666-8666-666666666666';
  reservation_d uuid := 'a7777777-7777-4777-8777-777777777777';
  slot_start timestamptz := timestamptz '2099-06-01 01:00:00+09';
  slot_end timestamptz := timestamptz '2099-06-01 01:30:00+09';
  a_version timestamptz;
  affected bigint;
  a_status text;
  a_reason text;
  a_cancelled timestamptz;
  b_status text;
  b_reason text;
  b_cancelled timestamptz;
  b_created timestamptz;
  c_status text;
  c_reason text;
  c_cancelled timestamptz;
  c_confirmed timestamptz;
begin
  if to_regclass('public.stores') is null
    or to_regclass('public.counselors') is null
    or to_regclass('public.consult_products') is null
    or to_regclass('public.reservations') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_PREREQUISITE: stores, counselors, consult_products, reservations';
  end if;

  insert into public.stores (id, slug, name)
  values (store_id, 'deposit-expiry-check-a1111111', '입금기한검사매장');

  insert into public.counselors (id, slug, store_id, name, field, fields)
  values (
    counselor_id,
    'deposit-expiry-check-a2222222',
    store_id,
    '입금기한검사상담사',
    'saju',
    array['saju']::text[]
  );

  insert into public.consult_products (
    id, counselor_id, name, minutes, price
  ) values (
    product_id, counselor_id, '입금기한검사 30분', 30, 30000
  );

  insert into public.reservations (
    id,
    reservation_no,
    counselor_id,
    product_id,
    product_name,
    minutes,
    price,
    starts_at,
    ends_at,
    customer_name,
    customer_phone,
    customer_email,
    payment_method,
    status,
    confirmed_at,
    created_at
  ) values (
    reservation_a,
    'R-DEPOSIT-EXPIRY-CHECK-A',
    counselor_id,
    product_id,
    '입금기한검사 30분',
    30,
    30000,
    slot_start,
    slot_end,
    '검사 고객 A',
    '01000000000',
    'deposit-expiry-a@example.invalid',
    'bank_transfer',
    'pending_payment',
    null,
    now() - interval '25 hours'
  ), (
    reservation_b,
    'R-DEPOSIT-EXPIRY-CHECK-B',
    counselor_id,
    product_id,
    '입금기한검사 30분',
    30,
    30000,
    timestamptz '2099-06-02 01:00:00+09',
    timestamptz '2099-06-02 01:30:00+09',
    '검사 고객 B',
    '01000000000',
    'deposit-expiry-b@example.invalid',
    'bank_transfer',
    'pending_payment',
    null,
    now() - interval '23 hours'
  ), (
    reservation_c,
    'R-DEPOSIT-EXPIRY-CHECK-C',
    counselor_id,
    product_id,
    '입금기한검사 30분',
    30,
    30000,
    timestamptz '2099-06-03 01:00:00+09',
    timestamptz '2099-06-03 01:30:00+09',
    '검사 고객 C',
    '01000000000',
    'deposit-expiry-c@example.invalid',
    'bank_transfer',
    'confirmed',
    now() - interval '1 hour',
    now() - interval '25 hours'
  );

  select updated_at
  into a_version
  from public.reservations
  where id = reservation_a;

  -- 취소 전에는 겹침 배제가 같은 상담사·같은 시간을 막는지 확인한다.
  begin
    insert into public.reservations (
      id,
      reservation_no,
      counselor_id,
      product_id,
      product_name,
      minutes,
      price,
      starts_at,
      ends_at,
      customer_name,
      customer_phone,
      customer_email,
      payment_method,
      status,
      created_at
    ) values (
      reservation_d,
      'R-DEPOSIT-EXPIRY-CHECK-D',
      counselor_id,
      product_id,
      '입금기한검사 30분',
      30,
      30000,
      slot_start,
      slot_end,
      '검사 고객 D',
      '01000000000',
      'deposit-expiry-d@example.invalid',
      'bank_transfer',
      'pending_payment',
      now()
    );
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_SLOT_HELD: 기한 경과 전 같은 상담사·같은 시간 삽입이 성공함';
  exception
    when exclusion_violation then
      null;
  end;

  update public.reservations
  set
    status = 'cancelled',
    cancelled_at = now(),
    cancel_reason = '입금 기한 경과'
  where status = 'pending_payment'
    and created_at < now() - interval '24 hours';

  select status, cancel_reason, cancelled_at
  into a_status, a_reason, a_cancelled
  from public.reservations
  where id = reservation_a;

  if a_status is distinct from 'cancelled'
    or a_reason is distinct from '입금 기한 경과'
    or a_cancelled is distinct from now()
  then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_A_CANCELLED: 25시간 전 입금 대기가 기한 경과로 취소되지 않음';
  end if;

  select status, cancel_reason, cancelled_at, created_at
  into b_status, b_reason, b_cancelled, b_created
  from public.reservations
  where id = reservation_b;

  if b_status is distinct from 'pending_payment'
    or b_reason is not null
    or b_cancelled is not null
    or b_created is distinct from now() - interval '23 hours'
  then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_B_UNCHANGED: 23시간 전 입금 대기가 바뀜';
  end if;

  select status, cancel_reason, cancelled_at, confirmed_at
  into c_status, c_reason, c_cancelled, c_confirmed
  from public.reservations
  where id = reservation_c;

  if c_status is distinct from 'confirmed'
    or c_reason is not null
    or c_cancelled is not null
    or c_confirmed is distinct from now() - interval '1 hour'
  then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_C_UNCHANGED: 확정 예약이 바뀜';
  end if;

  begin
    insert into public.reservations (
      id,
      reservation_no,
      counselor_id,
      product_id,
      product_name,
      minutes,
      price,
      starts_at,
      ends_at,
      customer_name,
      customer_phone,
      customer_email,
      payment_method,
      status,
      created_at
    ) values (
      reservation_d,
      'R-DEPOSIT-EXPIRY-CHECK-D',
      counselor_id,
      product_id,
      '입금기한검사 30분',
      30,
      30000,
      slot_start,
      slot_end,
      '검사 고객 D',
      '01000000000',
      'deposit-expiry-d@example.invalid',
      'bank_transfer',
      'pending_payment',
      now()
    );
  exception
    when exclusion_violation then
      raise exception using
        errcode = 'P0001',
        message = 'DEPOSIT_EXPIRY_CHECK_SLOT_RELEASED: 취소 뒤에도 같은 상담사·같은 시간 삽입이 거절됨';
  end;

  if not exists (
    select 1
    from public.reservations
    where id = reservation_d
      and reservations.counselor_id = deposit_expiry_check.counselor_id
      and starts_at = slot_start
      and ends_at = slot_end
      and status = 'pending_payment'
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_SLOT_RELEASED: 같은 상담사·같은 시간 예약이 없음';
  end if;

  update public.reservations
  set
    status = 'cancelled',
    cancelled_at = now(),
    cancel_reason = '입금 기한 경과'
  where status = 'pending_payment'
    and created_at < now() - interval '24 hours';
  get diagnostics affected = row_count;

  if affected <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_SECOND_UPDATE_ZERO: 같은 기한 경과 UPDATE가 다시 행을 바꿈';
  end if;

  -- 같은 트랜잭션에서는 now()가 고정이라 updated_at이 그대로여도 status 조건으로 0건이어야 한다.
  update public.reservations
  set
    status = 'confirmed',
    confirmed_at = now()
  where id = reservation_a
    and status = 'pending_payment'
    and updated_at = a_version;
  get diagnostics affected = row_count;

  if affected <> 0
    or (
      select status
      from public.reservations
      where id = reservation_a
    ) is distinct from 'cancelled'
  then
    raise exception using
      errcode = 'P0001',
      message = 'DEPOSIT_EXPIRY_CHECK_CONFIRM_ZERO: 취소된 예약이 입금 확인으로 바뀜';
  end if;

  raise exception using
    errcode = 'P0001',
    message = 'DEPOSIT_EXPIRY_CHECK_OK';
end;
$deposit_expiry_check$;
