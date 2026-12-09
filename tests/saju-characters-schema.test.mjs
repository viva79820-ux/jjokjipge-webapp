// 기존 상품 스키마 테스트처럼 마이그레이션의 SQL 본문을 검사한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261209110000_saju_characters.sql",
    import.meta.url,
  ),
  "utf8",
).replaceAll("\r\n", "\n");

const characters = [
  ["mago", "마고할머니"],
  ["seonnyeo", "선녀보살"],
  ["todak", "토닥이(마음천사)"],
  ["cheongnam", "청남보살"],
  ["dosa", "쪽집게도사"],
  ["dasibom", "다시봄(재회천사)"],
];

test("AI 상담사 키와 초기 이름은 지정한 6행으로 고정한다", () => {
  const keyCheck = migration.match(
    /key text primary key\s+constraint saju_characters_key_check\s+check \(key in \(([^)]+)\)\)/,
  );
  assert.ok(keyCheck);
  assert.equal(
    keyCheck[1],
    characters.map(([key]) => "'" + key + "'").join(", "),
  );

  const seed = migration.match(
    /insert into public\.saju_characters \(key, name\)\s+values\s+([^;]+);/,
  );
  assert.ok(seed);
  assert.deepEqual(
    seed[1].split(/,\s*\n/).map((row) => row.trim()),
    characters.map(([key, name]) => "('" + key + "', '" + name + "')"),
  );
});

test("이름은 필수이고 앞뒤 공백과 제어문자 없이 1~30자여야 한다", () => {
  assert.match(
    migration,
    /name text not null\s+constraint saju_characters_name_check\s+check \(\s+char_length\(name\) between 1 and 30/,
  );
  assert.match(
    migration,
    /and name collate "C" !~ U&'\[\\0001-\\001F\\007F-\\009F\]'/,
  );
  assert.ok(
    migration.includes(String.raw`and name collate "C" = btrim(
          name,
          U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000'
        )`),
  );
});

test("RLS로 비회원 읽기를 허용하고 관리자에게만 수정할 행을 연다", () => {
  assert.match(
    migration,
    /alter table public\.saju_characters enable row level security;/,
  );
  const policies = migration.match(/create policy [^;]+;/g);
  assert.deepEqual(policies, [
    [
      "create policy saju_characters_select_public",
      "on public.saju_characters",
      "for select",
      "to anon, authenticated",
      "using (true);",
    ].join("\n"),
    [
      "create policy saju_characters_update_admin",
      "on public.saju_characters",
      "for update",
      "to authenticated",
      "using ((select private.is_admin()))",
      "with check ((select private.is_admin()));",
    ].join("\n"),
  ]);
});

test("기본 권한을 회수하고 읽기와 관리자 이름 수정만 허용한다", () => {
  const grants = migration.match(/(?:grant|revoke) [^;]+;/g);
  assert.deepEqual(grants, [
    "revoke all on public.saju_characters\nfrom public, anon, authenticated, service_role;",
    "grant select on public.saju_characters\nto anon, authenticated, service_role;",
    "grant update (name) on public.saju_characters to authenticated;",
  ]);
});

test("추가 시각은 기본값으로 설정하고 수정 시각은 공용 트리거로 갱신한다", () => {
  assert.match(migration, /updated_at timestamptz not null default now\(\)/);
  assert.match(
    migration,
    /create trigger saju_characters_set_updated_at\s+before update on public\.saju_characters\s+for each row execute function private\.set_updated_at\(\);/,
  );
});
