-- AI 사주 결과지 상품은 두 개로 고정한다. 화면 노출은 is_visible로만 바꾼다.
-- 상품 이름에는 연도를 넣지 않는다. 연도는 화면이 붙인다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_products') is not null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_ALREADY_EXISTS';
  end if;

  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
  end if;
  if to_regrole('anon') is null then
    missing := array_append(missing, 'anon');
  end if;
  if to_regrole('authenticated') is null then
    missing := array_append(missing, 'authenticated');
  end if;
  if to_regrole('service_role') is null then
    missing := array_append(missing, 'service_role');
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_PRODUCTS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;
end;
$prerequisite$;

create table public.saju_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null
    constraint saju_products_slug_key unique
    constraint saju_products_slug_check
      check (slug ~ '^[a-z0-9-]{1,50}$'),
  name text not null
    constraint saju_products_name_check
      check (
        name = btrim(name)
        and name ~ '[^[:space:]]'
        and char_length(name) <= 60
      ),
  character_key text not null
    constraint saju_products_character_key_check
      check (character_key in ('mago', 'seonnyeo', 'todak')),
  summary text not null default ''
    constraint saju_products_summary_check
      check (char_length(summary) <= 500),
  list_price integer
    constraint saju_products_list_price_check
      check (list_price is null or list_price >= 1),
  price integer not null
    constraint saju_products_price_check
      check (price between 1 and 10000000),
  toc jsonb not null default '[]'::jsonb
    constraint saju_products_toc_check
      check (
        jsonb_typeof(toc) = 'array'
        and jsonb_array_length(toc) <= 10
      ),
  is_visible boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.saju_products enable row level security;

create trigger saju_products_set_updated_at
before update on public.saju_products
for each row execute function private.set_updated_at();

create policy saju_products_select_visible_or_admin
on public.saju_products
for select
to anon, authenticated
using (is_visible or (select private.is_admin()));

create policy saju_products_update_admin
on public.saju_products
for update
to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

revoke all on public.saju_products
from public, anon, authenticated, service_role;

grant select on public.saju_products
to anon, authenticated, service_role;

grant update (
  name,
  summary,
  list_price,
  price,
  toc,
  is_visible,
  sort_order
) on public.saju_products to authenticated;

insert into public.saju_products (
  slug,
  name,
  character_key,
  summary,
  list_price,
  price,
  toc,
  is_visible,
  sort_order
)
values
  (
    'love-marriage',
    '연애·결혼 사주',
    'seonnyeo',
    '',
    79000,
    39800,
    '["배우자 상과 끌리는 이성","인연이 오는 시기","반복되는 갈등과 해결","결혼 준비","궁합과 관계 흐름"]'::jsonb,
    false,
    1
  ),
  (
    'newyear',
    '신년 종합운',
    'mago',
    '',
    89000,
    39800,
    '["달마다의 흐름","재물과 소비","직업·학업·이직","대인관계와 귀인","개운과 분기별 할 일"]'::jsonb,
    false,
    2
  );
