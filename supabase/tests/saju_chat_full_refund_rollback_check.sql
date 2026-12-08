-- 사전 검사에서 SAJU_CHAT_FULL_REFUND_PREFLIGHT_OK를 확인한 뒤 별도로 실행한다.
do $verify$
begin
  if to_regprocedure('public.apply_saju_chat_full_refund(uuid,text,integer)') is not null then
    raise exception '사전 검사에서 만든 환불 함수가 남아 있음';
  end if;

  if to_regprocedure('public.issue_saju_chat_pass(uuid)') is null
    or to_regprocedure('public.consume_saju_chat_pass(uuid,timestamptz)') is null
    or to_regprocedure('public.release_saju_chat_pass(uuid)') is null
  then
    raise exception '기존 상담권 함수 누락';
  end if;

  if exists (
    select 1 from public.saju_chat_orders where payment_id like 'saju-chat-full-refund-preflight-%'
  ) or exists (
    select 1 from public.saju_chat_passes where payment_id like 'saju-chat-full-refund-preflight-%'
  ) or exists (
    select 1 from auth.users where email like 'saju-chat-full-refund-preflight-%@example.invalid'
  ) then
    raise exception '사전 검사 데이터가 남아 있음';
  end if;
end;
$verify$;

select 'SAJU_CHAT_FULL_REFUND_ROLLBACK_OK' as result;
