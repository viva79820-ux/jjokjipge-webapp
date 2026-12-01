-- 예약 가능 시간 조회와 미입금 생성 시각 조회에 부분 색인을 추가한다.
-- 상태 값은 reservations.status 체크(pending_payment, confirmed, completed, cancelled)와 같은 철자다.
-- 가능 시간은 그중 pending_payment·confirmed만, 미입금 창은 pending_payment만 색인에 남긴다.
-- 트랜잭션 안에서 실행하므로 concurrently는 쓰지 않는다. 예약 표가 작아 잠금은 짧다.

create index if not exists reservations_busy_ends_idx
on public.reservations (counselor_id, ends_at)
include (starts_at)
where status in ('pending_payment', 'confirmed');

create index if not exists reservations_pending_created_idx
on public.reservations (created_at)
where status = 'pending_payment';
