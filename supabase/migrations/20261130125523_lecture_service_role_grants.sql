-- 차시 행을 service_role로 넣을 때 트리거가 선생님과 업로드 동의 행을 읽는다.
-- 두 테이블의 service_role SELECT가 없어 차시 저장이 권한 오류로 실패한다.
-- 그 SELECT만 추가한다. 다른 역할의 권한과 정책, 트리거는 그대로 둔다.

grant select on public.teachers, public.lecture_upload_consents to service_role;
