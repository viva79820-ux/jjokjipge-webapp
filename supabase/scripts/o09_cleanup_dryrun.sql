-- O-09 정리 대상 확인. SELECT만 있다.
-- 파일을 통째로 한 번 실행한다. 읽기 전용 트랜잭션이라 행을 바꾸지 못하고, 마지막에 되돌린다.
-- 결과의 count_matches가 모두 true이고 아래 목록이 기대와 같을 때만 o09_cleanup.sql 실행을 승인한다.
-- 답변은 inquiries.answer 열이다. 별도 답변 테이블이 없고, 답변 본문은 여기에 조회하지 않는다.
-- storage 객체는 조회만 한다.

rollback;
begin read only;
set local statement_timeout = '30s';

-- 대상별 행 수. o09_cleanup.sql 의 확인용 SELECT와 같다.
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

-- 지울 예약
select
  reservation.reservation_no,
  reservation.status,
  reservation.product_name
from public.reservations as reservation
where reservation.reservation_no = 'R-20261126-0001';

-- 그 예약의 후기. 본문이 기대 문장과 다른 행이 있으면 정리 스크립트는 중단한다.
select
  reservation.reservation_no,
  review.body,
  review.is_published
from public.reviews as review
join public.reservations as reservation
  on reservation.id = review.reservation_id
where reservation.reservation_no = 'R-20261126-0001'
order by review.body;

-- 지울 주문
select shop_order.order_no, shop_order.status
from public.orders as shop_order
where shop_order.order_no = 'O-20261126-0001';

-- 그 주문의 주문 상품. 타로샵 상품 행은 대상이 아니다.
select shop_order.order_no, item.line_no, item.product_name
from public.order_items as item
join public.orders as shop_order
  on shop_order.id = item.order_id
where shop_order.order_no = 'O-20261126-0001'
order by item.line_no;

-- 지울 문의. has_answer가 true이면 답변 열이 같은 행에 있다.
select
  inquiry.inquiry_no,
  inquiry.status,
  inquiry.answer is not null as has_answer
from public.inquiries as inquiry
where inquiry.inquiry_no in (
  'I-20261127-0001',
  'I-20261126-0001',
  'I-20261106-0002',
  'I-20261106-0001'
)
order by inquiry.inquiry_no;

-- 지울 상담 상품. 상담사 행은 대상이 아니다.
select counselor.name as counselor_name, product.name as product_name
from public.consult_products as product
join public.counselors as counselor
  on counselor.id = product.counselor_id
where counselor.name = '청남'
  and product.name = '[테스트] 사주 상담 30분';

-- 같은 상담 상품을 가리키는 다른 예약. 행이 있으면 정리 스크립트는 중단한다.
select reservation.reservation_no
from public.reservations as reservation
join public.consult_products as product
  on product.id = reservation.product_id
join public.counselors as counselor
  on counselor.id = product.counselor_id
where counselor.name = '청남'
  and product.name = '[테스트] 사주 상담 30분'
  and reservation.reservation_no <> 'R-20261126-0001'
order by reservation.reservation_no;

-- 대상 행 id가 이름에 들어간 storage 객체. 행이 있으면 정리 스크립트는 중단한다.
select object.bucket_id, object.name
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
order by object.bucket_id, object.name;

-- 알림 메일 기록으로 볼 테이블. 행이 있으면 정리 스크립트는 중단한다.
select schema.nspname, relation.relname
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as schema
  on schema.oid = relation.relnamespace
where relation.relkind in ('r', 'p')
  and schema.nspname in ('public', 'private')
  and relation.relname ~* '(mail|email|notif)'
order by schema.nspname, relation.relname;

-- 문의 답변을 따로 담는 테이블. 행이 있으면 정리 스크립트는 중단한다.
select schema.nspname, relation.relname
from pg_catalog.pg_class as relation
join pg_catalog.pg_namespace as schema
  on schema.oid = relation.relnamespace
where relation.relkind in ('r', 'p')
  and schema.nspname in ('public', 'private')
  and relation.relname ~* '(^|_)(repl(y|ies)|answers?)($|_)'
order by schema.nspname, relation.relname;

-- 대상 테이블의 파일 경로 열. 행이 있으면 정리 스크립트는 중단한다.
select columns.table_name, columns.column_name
from information_schema.columns as columns
where columns.table_schema = 'public'
  and columns.table_name in (
    'reservations',
    'orders',
    'order_items',
    'reviews',
    'inquiries',
    'consult_products'
  )
  and columns.column_name ~* '(image|_path|file|storage)'
order by columns.table_name, columns.column_name;

rollback;
