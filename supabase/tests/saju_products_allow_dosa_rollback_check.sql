-- 사전 검사 트랜잭션을 롤백한 뒤 실행한다. 마이그레이션 적용 전 상태를 검사한다.
begin read only;
set local lock_timeout = '2s';

do $verify$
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
    raise exception '기존 상품 캐릭터 제약이 복원되지 않았습니다.';
  end if;

  if to_regclass('pg_temp.saju_products_dosa_before') is not null
    or to_regclass('pg_temp.saju_products_dosa_fixture') is not null
  then
    raise exception '임시 검수 테이블이 남아 있습니다.';
  end if;

  raise notice 'SAJU_PRODUCTS_ALLOW_DOSA_ROLLBACK_OK';
end;
$verify$;

rollback;
