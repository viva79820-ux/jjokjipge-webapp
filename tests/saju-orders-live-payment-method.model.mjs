// SAJU_TEST_POSTGRES_BIN에 initdb와 pg_ctl이 있는 폴더를 지정한다(btree_gist 필요).
// SAJU_TEST_PG_MODULE에 node-postgres(pg)의 진입 파일 경로를 지정한다.
// 실행: node --test tests/saju-orders-live-payment-method.model.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const filename = "20261209160000_saju_orders_live_payment_method.sql";
const readMigration = (name) =>
  readFileSync(new URL(name, migrationDir), "utf8");

// Auth와 Storage의 최소 구조를 만든 뒤 저장소 마이그레이션 원본을 적용한다.
const bootstrap = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema storage;
  create schema extensions;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
`;

async function startPostgres(t) {
  const { SAJU_TEST_POSTGRES_BIN: bin, SAJU_TEST_PG_MODULE: module } =
    process.env;
  assert.ok(bin && module, "격리 PostgreSQL과 pg 모듈 경로가 필요합니다.");
  const { default: pg } = await import(pathToFileURL(resolve(module)).href);
  const run = (name, args, options) =>
    execFileSync(join(bin, name), args, {
      windowsHide: true,
      encoding: "utf8",
      timeout: 30_000,
      ...options,
    });

  const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
  const scratch = join(root, "tmp");
  mkdirSync(scratch, { recursive: true });
  assert.equal(realpathSync(scratch), scratch);
  const dir = mkdtempSync(join(scratch, "saju-live-payment-db-"));
  assert.equal(dirname(realpathSync(dir)), scratch);
  const data = join(dir, "data");
  let db;
  t.after(async () => {
    try {
      await db?.end();
    } finally {
      if (existsSync(join(data, "postmaster.pid"))) {
        run("pg_ctl", ["stop", "-D", data, "-m", "fast", "-w", "-t", "15"]);
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  run("initdb", [
    "-D",
    data,
    "-U",
    "postgres",
    "-A",
    "trust",
    "--no-locale",
    "-E",
    "UTF8",
  ]);
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  const log = join(dir, "postgres.log");
  try {
    run(
      "pg_ctl",
      [
        "start",
        "-D",
        data,
        "-l",
        log,
        "-w",
        "-t",
        "15",
        "-o",
        `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`,
      ],
      { stdio: "ignore" },
    );
  } catch (cause) {
    const details = existsSync(log) ? readFileSync(log, "utf8") : "";
    throw new Error(`격리 PostgreSQL 시작 실패\n${details}`, { cause });
  }
  db = new pg.Client({
    host: "127.0.0.1",
    port,
    user: "postgres",
    database: "postgres",
    ssl: false,
    connectionTimeoutMillis: 5_000,
  });
  await db.connect();
  return db;
}

test("AI 사주 결과지 결제 수단 마이그레이션", async (t) => {
  const db = await startPostgres(t);
  await db.query(bootstrap);
  const prior = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql") && name < filename)
    .sort();
  for (const name of prior) {
    try {
      await db.query(readMigration(name));
    } catch (cause) {
      throw new Error(`${name} 적용 실패`, { cause });
    }
  }
  t.diagnostic(`선행 마이그레이션 ${prior.length}개 적용`);

  const insertOrder = async (method) => {
    await db.query("set role service_role");
    try {
      const { rows } = await db.query(
        `
        insert into public.saju_orders (
          request_key, product_id, product_name, amount, customer_name, customer_phone,
          gender, birth_input, chart, chart_version, payment_method, consent_at, consent_version
        ) values (
          gen_random_uuid(), (select id from public.saju_products where slug = 'newyear'),
          '테스트 상품', 39800, '테스트 주문자', '010-0000-0000',
          'female', '{}', '{}', 'test', $1, now(), 'test'
        ) returning payment_method`,
        [method],
      );
      return rows[0].payment_method;
    } finally {
      await db.query("reset role");
    }
  };
  const legacyOrders = async () => {
    const { rows } = await db.query(`
      select to_jsonb(saju_orders) as data from public.saju_orders
      where payment_method in ('portone_test', 'bank_transfer') order by id
    `);
    return rows;
  };
  const rejected = {
    code: "23514",
    constraint: "saju_orders_payment_method_check",
  };
  const legacyMethods = ["portone_test", "bank_transfer"];
  const migration = readMigration(filename);

  for (const method of legacyMethods)
    assert.equal(await insertOrder(method), method);
  const before = await legacyOrders();
  assert.equal(before.length, legacyMethods.length);
  await assert.rejects(insertOrder("portone_live"), rejected);
  await db.query(migration);

  await t.test("실결제 수단 저장과 잘못된 수단 거절", async () => {
    assert.equal(await insertOrder("portone_live"), "portone_live");
    await assert.rejects(insertOrder("invalid_method"), rejected);
  });

  await t.test("기존 주문의 모든 값과 기존 결제 수단 허용 유지", async () => {
    assert.deepEqual(await legacyOrders(), before);
    for (const method of legacyMethods)
      assert.equal(await insertOrder(method), method);
  });

  await t.test("실결제 주문이 없을 때만 이전 제약 복원", async () => {
    const rollback = migration.match(/^-- alter table .+[\s\S]*$/m);
    assert.ok(rollback, "되돌리기 SQL 주석이 필요합니다.");
    const sql = rollback[0].replace(/^-- /gm, "");
    await assert.rejects(db.query(sql), rejected);
    assert.equal(await insertOrder("portone_live"), "portone_live");

    // 되돌리기 가능한 상태를 만들기 위해 격리 DB의 실결제 모형 주문만 지운다.
    await db.query(
      "delete from public.saju_orders where payment_method = 'portone_live'",
    );
    await db.query(sql);
    await assert.rejects(insertOrder("portone_live"), rejected);
    for (const method of legacyMethods)
      assert.equal(await insertOrder(method), method);
  });
});
