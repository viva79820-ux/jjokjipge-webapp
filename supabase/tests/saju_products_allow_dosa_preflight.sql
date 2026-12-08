-- 마이그레이션 적용 전 DB에서 테이블 소유자 권한으로 전체를 실행한다.
-- 마지막 성공 결과를 확인한 뒤 롤백 확인 SQL을 실행한다.
begin;
-- 테이블이 사용 중이면 오래 기다리지 않고 검사를 중단한다.
set local lock_timeout = '2s';
set local statement_timeout = '10s';
lock table public.saju_products in access exclusive mode;

do $before$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.saju_products'::regclass
      and conname = 'saju_products_character_key_check'
      and contype = 'c'
      and convalidated
      and pg_get_constraintdef(oid) =
        'CHECK ((character_key = ANY (ARRAY[''mago''::text, ''seonnyeo''::text, ''todak''::text])))'
  ) then
    raise exception '사전 검사에 필요한 기존 상품 캐릭터 제약과 다릅니다.';
  end if;
end;
$before$;

create temporary table saju_products_dosa_before on commit drop as
  table public.saju_products;

-- EXACT MIGRATION: 20261208140000_saju_products_allow_dosa.sql
-- 정통 종합사주(traditional-saju)에 사용할 상품 담당 캐릭터 키를 허용한다.
alter table public.saju_products
  drop constraint saju_products_character_key_check,
  add constraint saju_products_character_key_check
    check (character_key in ('mago', 'seonnyeo', 'todak', 'dosa'));
-- END EXACT MIGRATION

-- 상품 체크 제약과 기본값을 복제해 검수 행을 임시 테이블에만 넣는다.
create temporary table saju_products_dosa_fixture (
  like public.saju_products including defaults including constraints
) on commit drop;

do $verify$
declare
  rejected_constraint text;
begin
  insert into pg_temp.saju_products_dosa_fixture (slug, name, character_key, price)
  values
    ('fixture-mago', '검수용 상품', 'mago', 1),
    ('fixture-seonnyeo', '검수용 상품', 'seonnyeo', 1),
    ('fixture-todak', '검수용 상품', 'todak', 1),
    ('traditional-saju', '검수용 상품', 'dosa', 1);

  begin
    insert into pg_temp.saju_products_dosa_fixture (slug, name, character_key, price)
    values ('fixture-invalid', '검수용 상품', 'unknown-character', 1);
    raise exception '허용 목록에 없는 상품 캐릭터 키가 저장됐습니다.';
  exception when check_violation then
    get stacked diagnostics rejected_constraint = constraint_name;
    if rejected_constraint is distinct from 'saju_products_character_key_check' then
      raise;
    end if;
  end;

  if exists (
    table public.saju_products
    except all
    table pg_temp.saju_products_dosa_before
  ) or exists (
    table pg_temp.saju_products_dosa_before
    except all
    table public.saju_products
  ) then
    raise exception '기존 상품 데이터가 달라졌습니다.';
  end if;

  raise notice 'SAJU_PRODUCTS_ALLOW_DOSA_PREFLIGHT_OK';
end;
$verify$;

-- 오류가 나면 트랜잭션이 중단된다. 클라이언트가 실행을 멈춘 경우 ROLLBACK으로 종료한다.
-- 성공 표시는 검증 블록과 ROLLBACK이 모두 성공했을 때 확인한다.
rollback;
