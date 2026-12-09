-- AI 상담사 키와 초기 표시 이름을 등록한다. 관리자는 표시 이름만 수정할 수 있다.
create table public.saju_characters (
  key text primary key
    constraint saju_characters_key_check
      check (key in ('mago', 'seonnyeo', 'todak', 'cheongnam', 'dosa', 'dasibom')),
  name text not null
    constraint saju_characters_name_check
      check (
        char_length(name) between 1 and 30
        -- 제어문자와 유니코드 공백을 DB의 로케일과 상관없이 검사한다.
        and name collate "C" !~ U&'[\0001-\001F\007F-\009F]'
        and name collate "C" = btrim(
          name,
          U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000'
        )
      ),
  updated_at timestamptz not null default now()
);

alter table public.saju_characters enable row level security;

create trigger saju_characters_set_updated_at
before update on public.saju_characters
for each row execute function private.set_updated_at();

create policy saju_characters_select_public
on public.saju_characters
for select
to anon, authenticated
using (true);

create policy saju_characters_update_admin
on public.saju_characters
for update
to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

revoke all on public.saju_characters
from public, anon, authenticated, service_role;

grant select on public.saju_characters
to anon, authenticated, service_role;

grant update (name) on public.saju_characters to authenticated;

insert into public.saju_characters (key, name)
values
  ('mago', '마고할머니'),
  ('seonnyeo', '선녀보살'),
  ('todak', '토닥이(마음천사)'),
  ('cheongnam', '청남보살'),
  ('dosa', '쪽집게도사'),
  ('dasibom', '다시봄(재회천사)');

-- 되돌리기. 표를 삭제하면 이 표의 정책·권한·트리거도 함께 삭제된다.
-- 1. drop table if exists public.saju_characters;
