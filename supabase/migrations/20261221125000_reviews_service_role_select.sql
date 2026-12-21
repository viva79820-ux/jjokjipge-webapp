-- 1단계 뒤, 후기 화면 전환 전에 적용한다. 손님·회원의 조회 권한은 그대로 둔다.
-- 관리자 후기 목록과 공개 동의 확인에 필요한 열만 추가한다.
grant select (
  id,
  counselor_id,
  product_id,
  rating,
  body,
  created_at,
  author_name,
  is_published,
  publish_consent,
  updated_at
) on public.reviews to service_role;

-- 되돌리기: 사전 검사에서 직접 부여되지 않았던 열만 아래 예시에서 골라 철회한다.
-- 이전 후기 화면으로 먼저 되돌린 뒤 실행한다.
-- revoke select (id, counselor_id, product_id, rating, body, created_at,
--   author_name, is_published, publish_consent, updated_at) on public.reviews from service_role;
