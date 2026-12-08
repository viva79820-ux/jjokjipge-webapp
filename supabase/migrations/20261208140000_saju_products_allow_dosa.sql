-- 정통 종합사주(traditional-saju)에 사용할 상품 담당 캐릭터 키를 허용한다.
alter table public.saju_products
  drop constraint saju_products_character_key_check,
  add constraint saju_products_character_key_check
    check (character_key in ('mago', 'seonnyeo', 'todak', 'dosa'));
