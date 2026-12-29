-- 기준 main의 후기 보호 함수인지 적용 전에 읽기 전용으로 확인한다.
do $preflight$
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.protect_review_row()')),
    E'\r\n', E'\n'
  ), 'UTF8')), 'hex') is distinct from '4116fca53987f50e9773e665303b960538d7ffb41babd92acd70e6deddb04cb9' then
    raise exception 'REVIEW_AUTHOR_WITHDRAWAL_BASELINE_MISMATCH';
  end if;
end;
$preflight$;

select 'REVIEW_AUTHOR_WITHDRAWAL_PREFLIGHT_OK' as result;
