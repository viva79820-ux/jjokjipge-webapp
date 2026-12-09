import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Auth와 Storage의 최소 구조를 만든 뒤 저장소 마이그레이션 원본을 적용한다.
export const supabaseBootstrap = `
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

export async function startIsolatedPostgres(t) {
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
  const dir = mkdtempSync(join(scratch, "saju-model-db-"));
  assert.equal(dirname(realpathSync(dir)), scratch);
  const data = join(dir, "data");
  const clients = [];
  t.after(async () => {
    try {
      await Promise.all(clients.map((client) => client.end()));
    } finally {
      if (existsSync(join(data, "postmaster.pid"))) {
        run("pg_ctl", ["stop", "-D", data, "-m", "fast", "-w", "-t", "15"]);
      }
      assert.equal(dirname(realpathSync(dir)), scratch);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  run(
    "initdb",
    [
      "-D",
      data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-locale",
      "--no-sync",
      "-E",
      "UTF8",
    ],
    { timeout: 55_000 },
  );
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
  const connect = async () => {
    const client = new pg.Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      ssl: false,
      options: "-c timezone=UTC",
      connectionTimeoutMillis: 5_000,
    });
    clients.push(client);
    await client.connect();
    return client;
  };
  return { db: await connect(), connect };
}
