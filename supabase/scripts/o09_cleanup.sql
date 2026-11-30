-- O-09 오픈 직전 테스트 자료 정리.
-- 이 파일은 마이그레이션이 아니다. supabase/scripts 에 두므로 main에 있어도 자동 적용되지 않는다.
-- 파일을 통째로 한 번 실행한다. 문장만 골라 실행하지 않는다.
-- 먼저 o09_cleanup_dryrun.sql 결과와 아래 기대 행 수가 같은지 확인하고, 사용자 승인 뒤에 실행한다.
-- 기대와 다르면 예외로 트랜잭션이 중단되고 삭제는 남지 않는다.
-- 지운 행은 되돌릴 수 없다. storage 객체는 지우지 않는다. 대상 행에 파일이 있으면 중단한다.
-- 선생님 권한 회수는 파일 맨 아래 주석이다. 기본 실행에 포함되지 않는다.

rollback;
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 실행 전 확인용 SELECT. 기대 행 수와 다르면 아래 블록이 예외로 중단한다.
-- BEGIN COUNT SUMMARY
select
  check_row.target,
  check_row.actual_count,
  check_row.expected_count,
  check_row.actual_count = check_row.expected_count as count_matches
from (
  select
    10 as sort_order,
    'reservations'::text as target,
    count(*)::integer as actual_count,
    1 as expected_count
  from public.reservations
  where reservation_no = 'R-20261126-0001'
  union all
  select
    20,
    'reviews',
    count(*)::integer,
    1
  from public.reviews as review
  join public.reservations as reservation
    on reservation.id = review.reservation_id
  where reservation.reservation_no = 'R-20261126-0001'
    and review.body = '[테스트] 후기 작성 확인'
  union all
  select
    30,
    'reviews_other_on_reservation',
    count(*)::integer,
    0
  from public.reviews as review
  join public.reservations as reservation
    on reservation.id = review.reservation_id
  where reservation.reservation_no = 'R-20261126-0001'
    and review.body is distinct from '[테스트] 후기 작성 확인'
  union all
  select
    40,
    'orders',
    count(*)::integer,
    1
  from public.orders
  where order_no = 'O-20261126-0001'
  union all
  select
    50,
    'order_items',
    count(*)::integer,
    1
  from public.order_items as item
  join public.orders as shop_order
    on shop_order.id = item.order_id
  where shop_order.order_no = 'O-20261126-0001'
  union all
  select
    60,
    'inquiries',
    count(*)::integer,
    4
  from public.inquiries
  where inquiry_no in (
    'I-20261127-0001',
    'I-20261126-0001',
    'I-20261106-0002',
    'I-20261106-0001'
  )
  union all
  select
    70,
    'consult_products',
    count(*)::integer,
    1
  from public.consult_products as product
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
  union all
  select
    80,
    'reservation_product_link',
    count(*)::integer,
    1
  from public.reservations as reservation
  join public.consult_products as product
    on product.id = reservation.product_id
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where reservation.reservation_no = 'R-20261126-0001'
    and counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
  union all
  select
    90,
    'other_reservations_on_product',
    count(*)::integer,
    0
  from public.reservations as reservation
  join public.consult_products as product
    on product.id = reservation.product_id
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
    and reservation.reservation_no <> 'R-20261126-0001'
  union all
  select
    100,
    'storage_objects',
    count(*)::integer,
    0
  from storage.objects as object
  where exists (
    select 1
    from (
      select reservation.id::text as object_key
      from public.reservations as reservation
      where reservation.reservation_no = 'R-20261126-0001'
      union all
      select product.id::text
      from public.consult_products as product
      join public.counselors as counselor
        on counselor.id = product.counselor_id
      where counselor.name = '청남'
        and product.name = '[테스트] 사주 상담 30분'
      union all
      select shop_order.id::text
      from public.orders as shop_order
      where shop_order.order_no = 'O-20261126-0001'
      union all
      select item.id::text
      from public.order_items as item
      join public.orders as shop_order
        on shop_order.id = item.order_id
      where shop_order.order_no = 'O-20261126-0001'
      union all
      select inquiry.id::text
      from public.inquiries as inquiry
      where inquiry.inquiry_no in (
        'I-20261127-0001',
        'I-20261126-0001',
        'I-20261106-0002',
        'I-20261106-0001'
      )
      union all
      select review.id::text
      from public.reviews as review
      join public.reservations as reservation
        on reservation.id = review.reservation_id
      where reservation.reservation_no = 'R-20261126-0001'
        and review.body = '[테스트] 후기 작성 확인'
    ) as target
    where strpos(lower(object.name), lower(target.object_key)) > 0
  )
  union all
  select
    110,
    'mail_log_tables',
    count(*)::integer,
    0
  from pg_catalog.pg_class as relation
  join pg_catalog.pg_namespace as schema
    on schema.oid = relation.relnamespace
  where relation.relkind in ('r', 'p')
    and schema.nspname in ('public', 'private')
    and relation.relname ~* '(mail|email|notif)'
  union all
  select
    120,
    'inquiry_reply_tables',
    count(*)::integer,
    0
  from pg_catalog.pg_class as relation
  join pg_catalog.pg_namespace as schema
    on schema.oid = relation.relnamespace
  where relation.relkind in ('r', 'p')
    and schema.nspname in ('public', 'private')
    and relation.relname ~* '(^|_)(repl(y|ies)|answers?)($|_)'
  union all
  select
    130,
    'target_file_columns',
    count(*)::integer,
    0
  from information_schema.columns
  where table_schema = 'public'
    and table_name in (
      'reservations',
      'orders',
      'order_items',
      'reviews',
      'inquiries',
      'consult_products'
    )
    and column_name ~* '(image|_path|file|storage)'
) as check_row
order by check_row.sort_order;
-- END COUNT SUMMARY

do $o09$
declare
  reservation_count integer;
  review_count integer;
  review_other_count integer;
  order_count integer;
  order_item_count integer;
  inquiry_count integer;
  product_count integer;
  link_count integer;
  other_reservation_count integer;
  storage_count integer;
  mail_table_count integer;
  mail_table_names text;
  reply_table_count integer;
  reply_table_names text;
  file_column_count integer;
  deleted_count integer;
begin
  -- 부모 행을 먼저 잠근 뒤 자식 행을 잠근다.
  perform product.id
  from public.consult_products as product
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
  order by product.id
  for update of product;

  perform shop_order.id
  from public.orders as shop_order
  where shop_order.order_no = 'O-20261126-0001'
  for update;

  perform reservation.id
  from public.reservations as reservation
  where reservation.reservation_no = 'R-20261126-0001'
  for update;

  perform item.id
  from public.order_items as item
  join public.orders as shop_order
    on shop_order.id = item.order_id
  where shop_order.order_no = 'O-20261126-0001'
  order by item.id
  for update of item;

  perform review.id
  from public.reviews as review
  join public.reservations as reservation
    on reservation.id = review.reservation_id
  where reservation.reservation_no = 'R-20261126-0001'
  order by review.id
  for update of review;

  perform inquiry.id
  from public.inquiries as inquiry
  where inquiry.inquiry_no in (
    'I-20261127-0001',
    'I-20261126-0001',
    'I-20261106-0002',
    'I-20261106-0001'
  )
  order by inquiry.inquiry_no
  for update;

  select count(*) into reservation_count
  from public.reservations
  where reservation_no = 'R-20261126-0001';
  if reservation_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH reservations expected 1 actual %',
      reservation_count;
  end if;

  select count(*) into review_count
  from public.reviews as review
  join public.reservations as reservation
    on reservation.id = review.reservation_id
  where reservation.reservation_no = 'R-20261126-0001'
    and review.body = '[테스트] 후기 작성 확인';
  if review_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH reviews expected 1 actual %',
      review_count;
  end if;

  select count(*) into review_other_count
  from public.reviews as review
  join public.reservations as reservation
    on reservation.id = review.reservation_id
  where reservation.reservation_no = 'R-20261126-0001'
    and review.body is distinct from '[테스트] 후기 작성 확인';
  if review_other_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH reviews_other_on_reservation expected 0 actual %',
      review_other_count;
  end if;

  select count(*) into order_count
  from public.orders
  where order_no = 'O-20261126-0001';
  if order_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH orders expected 1 actual %',
      order_count;
  end if;

  select count(*) into order_item_count
  from public.order_items as item
  join public.orders as shop_order
    on shop_order.id = item.order_id
  where shop_order.order_no = 'O-20261126-0001';
  if order_item_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH order_items expected 1 actual %',
      order_item_count;
  end if;

  select count(*) into inquiry_count
  from public.inquiries
  where inquiry_no in (
    'I-20261127-0001',
    'I-20261126-0001',
    'I-20261106-0002',
    'I-20261106-0001'
  );
  if inquiry_count <> 4 then
    raise exception
      'O09_COUNT_MISMATCH inquiries expected 4 actual %',
      inquiry_count;
  end if;

  select count(*) into product_count
  from public.consult_products as product
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분';
  if product_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH consult_products expected 1 actual %',
      product_count;
  end if;

  select count(*) into link_count
  from public.reservations as reservation
  join public.consult_products as product
    on product.id = reservation.product_id
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where reservation.reservation_no = 'R-20261126-0001'
    and counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분';
  if link_count <> 1 then
    raise exception
      'O09_COUNT_MISMATCH reservation_product_link expected 1 actual %',
      link_count;
  end if;

  select count(*) into other_reservation_count
  from public.reservations as reservation
  join public.consult_products as product
    on product.id = reservation.product_id
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
    and reservation.reservation_no <> 'R-20261126-0001';
  if other_reservation_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH other_reservations_on_product expected 0 actual %',
      other_reservation_count;
  end if;

  select count(*) into storage_count
  from storage.objects as object
  where exists (
    select 1
    from (
      select reservation.id::text as object_key
      from public.reservations as reservation
      where reservation.reservation_no = 'R-20261126-0001'
      union all
      select product.id::text
      from public.consult_products as product
      join public.counselors as counselor
        on counselor.id = product.counselor_id
      where counselor.name = '청남'
        and product.name = '[테스트] 사주 상담 30분'
      union all
      select shop_order.id::text
      from public.orders as shop_order
      where shop_order.order_no = 'O-20261126-0001'
      union all
      select item.id::text
      from public.order_items as item
      join public.orders as shop_order
        on shop_order.id = item.order_id
      where shop_order.order_no = 'O-20261126-0001'
      union all
      select inquiry.id::text
      from public.inquiries as inquiry
      where inquiry.inquiry_no in (
        'I-20261127-0001',
        'I-20261126-0001',
        'I-20261106-0002',
        'I-20261106-0001'
      )
      union all
      select review.id::text
      from public.reviews as review
      join public.reservations as reservation
        on reservation.id = review.reservation_id
      where reservation.reservation_no = 'R-20261126-0001'
        and review.body = '[테스트] 후기 작성 확인'
    ) as target
    where strpos(lower(object.name), lower(target.object_key)) > 0
  );
  if storage_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH storage_objects expected 0 actual %',
      storage_count;
  end if;

  select
    count(*)::integer,
    string_agg(
      schema.nspname || '.' || relation.relname,
      ', '
      order by schema.nspname, relation.relname
    )
  into mail_table_count, mail_table_names
  from pg_catalog.pg_class as relation
  join pg_catalog.pg_namespace as schema
    on schema.oid = relation.relnamespace
  where relation.relkind in ('r', 'p')
    and schema.nspname in ('public', 'private')
    and relation.relname ~* '(mail|email|notif)';
  if mail_table_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH mail_log_tables expected 0 actual % (%). 조건 없이 알림 메일 기록은 지우지 않는다.',
      mail_table_count,
      mail_table_names;
  end if;

  select
    count(*)::integer,
    string_agg(
      schema.nspname || '.' || relation.relname,
      ', '
      order by schema.nspname, relation.relname
    )
  into reply_table_count, reply_table_names
  from pg_catalog.pg_class as relation
  join pg_catalog.pg_namespace as schema
    on schema.oid = relation.relnamespace
  where relation.relkind in ('r', 'p')
    and schema.nspname in ('public', 'private')
    and relation.relname ~* '(^|_)(repl(y|ies)|answers?)($|_)';
  if reply_table_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH inquiry_reply_tables expected 0 actual % (%). 답변 테이블이 있으면 문의만 지우지 않는다.',
      reply_table_count,
      reply_table_names;
  end if;

  select count(*) into file_column_count
  from information_schema.columns
  where table_schema = 'public'
    and table_name in (
      'reservations',
      'orders',
      'order_items',
      'reviews',
      'inquiries',
      'consult_products'
    )
    and column_name ~* '(image|_path|file|storage)';
  if file_column_count <> 0 then
    raise exception
      'O09_COUNT_MISMATCH target_file_columns expected 0 actual %',
      file_column_count;
  end if;

  -- 답변은 inquiries.answer 열이다. 문의 행을 지우면 답변도 함께 지워진다.
  -- 외래 키 때문에 후기, 주문 상품, 예약, 주문, 문의, 상담 상품 순서로 지운다.
  delete from public.reviews as review
  using public.reservations as reservation
  where review.reservation_id = reservation.id
    and reservation.reservation_no = 'R-20261126-0001'
    and review.body = '[테스트] 후기 작성 확인';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception
      'O09_DELETE_MISMATCH reviews expected 1 actual %',
      deleted_count;
  end if;

  delete from public.order_items as item
  using public.orders as shop_order
  where item.order_id = shop_order.id
    and shop_order.order_no = 'O-20261126-0001';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception
      'O09_DELETE_MISMATCH order_items expected 1 actual %',
      deleted_count;
  end if;

  delete from public.reservations
  where reservation_no = 'R-20261126-0001';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception
      'O09_DELETE_MISMATCH reservations expected 1 actual %',
      deleted_count;
  end if;

  delete from public.orders
  where order_no = 'O-20261126-0001';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception
      'O09_DELETE_MISMATCH orders expected 1 actual %',
      deleted_count;
  end if;

  delete from public.inquiries
  where inquiry_no in (
    'I-20261127-0001',
    'I-20261126-0001',
    'I-20261106-0002',
    'I-20261106-0001'
  );
  get diagnostics deleted_count = row_count;
  if deleted_count <> 4 then
    raise exception
      'O09_DELETE_MISMATCH inquiries expected 4 actual %',
      deleted_count;
  end if;

  delete from public.consult_products as product
  using public.counselors as counselor
  where product.counselor_id = counselor.id
    and counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분'
    and not exists (
      select 1
      from public.reservations as reservation
      where reservation.product_id = product.id
    );
  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception
      'O09_DELETE_MISMATCH consult_products expected 1 actual %',
      deleted_count;
  end if;

  select count(*) into reservation_count
  from public.reservations
  where reservation_no = 'R-20261126-0001';
  if reservation_count <> 0 then
    raise exception
      'O09_DELETE_MISMATCH reservations remaining expected 0 actual %',
      reservation_count;
  end if;

  select count(*) into order_count
  from public.orders
  where order_no = 'O-20261126-0001';
  if order_count <> 0 then
    raise exception
      'O09_DELETE_MISMATCH orders remaining expected 0 actual %',
      order_count;
  end if;

  select count(*) into inquiry_count
  from public.inquiries
  where inquiry_no in (
    'I-20261127-0001',
    'I-20261126-0001',
    'I-20261106-0002',
    'I-20261106-0001'
  );
  if inquiry_count <> 0 then
    raise exception
      'O09_DELETE_MISMATCH inquiries remaining expected 0 actual %',
      inquiry_count;
  end if;

  select count(*) into product_count
  from public.consult_products as product
  join public.counselors as counselor
    on counselor.id = product.counselor_id
  where counselor.name = '청남'
    and product.name = '[테스트] 사주 상담 30분';
  if product_count <> 0 then
    raise exception
      'O09_DELETE_MISMATCH consult_products remaining expected 0 actual %',
      product_count;
  end if;
end;
$o09$;

commit;

-- 선생님 권한 회수는 기본 실행에서 빼 둔다.
-- 실제 선생님 계정이 정해진 뒤, 아래 문장의 주석만 풀고 이 문장만 따로 실행한다.
-- 강의와 업로드 동의 행은 지우지 않는다. viva79820@gmail.com 의 teachers 권한 행만 대상이다.
-- delete from public.teachers
-- where user_id = (
--   select users.id
--   from auth.users as users
--   where users.email = 'viva79820@gmail.com'
-- );
