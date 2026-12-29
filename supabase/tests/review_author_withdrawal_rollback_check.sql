-- 격리 PostgreSQL 전용. 적용 전 psql -X -v ON_ERROR_STOP=1로 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';

create temporary table review_author_withdrawal_before on commit drop as
select p.oid, p.proowner, p.proacl, pg_catalog.pg_get_functiondef(p.oid) as definition,
  (
    select jsonb_agg(to_jsonb(t) order by t.oid) from pg_catalog.pg_trigger t
    where t.tgrelid = 'public.reviews'::regclass
  ) as triggers
from pg_catalog.pg_proc p
where p.oid = 'private.protect_review_row()'::regprocedure;

savepoint before_review_author_withdrawal;
\ir ../migrations/20261229110000_review_author_withdrawal.sql

do $verify$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_temp.review_author_withdrawal_before b on b.oid = p.oid
    where p.proowner = b.proowner and p.proacl is not distinct from b.proacl
      and pg_catalog.pg_get_functiondef(p.oid) <> b.definition
      and b.triggers is not distinct from (
        select jsonb_agg(to_jsonb(t) order by t.oid) from pg_catalog.pg_trigger t
        where t.tgrelid = 'public.reviews'::regclass
      )
  ) then
    raise exception 'REVIEW_AUTHOR_WITHDRAWAL_UNEXPECTED_CHANGE';
  end if;
end;
$verify$;

rollback to savepoint before_review_author_withdrawal;

do $verify$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_temp.review_author_withdrawal_before b on b.oid = p.oid
    where pg_catalog.pg_get_functiondef(p.oid) = b.definition
  ) then
    raise exception 'REVIEW_AUTHOR_WITHDRAWAL_ROLLBACK_MISMATCH';
  end if;
end;
$verify$;
rollback;

select 'REVIEW_AUTHOR_WITHDRAWAL_ROLLBACK_OK' as result;
