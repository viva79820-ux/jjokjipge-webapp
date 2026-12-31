import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const backup = readFileSync(
  new URL("../ops/db-backup/backup.sh", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

const bash =
  process.platform === "win32"
    ? join(process.env.ProgramFiles ?? "C:/Program Files", "Git/bin/bash.exe")
    : "bash";

const fakeCommands = `
export PATH=/usr/bin:/bin TMPDIR=./scratch
export PGHOST=database.invalid PGPORT=5432 PGDATABASE=fixture PGUSER=fixture
export PGPASSWORD=fake-db-password PGSSLROOTCERT_PEM=fake-ca-certificate
export BACKUP_BUCKET=fixture BACKUP_S3_ENDPOINT=https://bucket.invalid
export AWS_ACCESS_KEY_ID=fake-access-key AWS_SECRET_ACCESS_KEY=fake-secret-key
export AWS_DEFAULT_REGION=fixture

if [[ "$1" == missing-env ]]; then
  unset PGPASSWORD AWS_SECRET_ACCESS_KEY
fi

pg_dump() {
  printf 'dump\\n' >>calls
  [[ "$*" != *"$PGPASSWORD"* && "$PGSSLMODE" == verify-full ]] || return 60
  [[ "$(cat "$PGSSLROOTCERT")" == "$PGSSLROOTCERT_PEM" ]] || return 61
  [[ "$*" == *'--schema=public --schema=private --schema=auth'* ]] || return 62
  for argument; do
    case "$argument" in
      --file=*) printf 'demo' >"\${argument#--file=}" ;;
    esac
  done
  printf '%s\\n' 'fake customer data' "$PGPASSWORD" >&2
  [[ "$1" == --no-password && "$scenario" != dump-failure ]]
}

pg_restore() {
  printf 'list\\n' >>calls
  [[ "$1" == --list && -f "$2" ]] || return 63
  cat <<'TOC'
; Selected TOC Entries:
11; 0 1001 TABLE DATA public profiles postgres
12; 0 1002 TABLE DATA public reservations postgres
13; 0 1003 TABLE DATA public orders postgres
14; 0 1004 TABLE DATA public saju_orders postgres
15; 1259 1005 TABLE auth users postgres
TOC
  if [[ "$scenario" != missing-table ]]; then
    printf '16; 0 1005 TABLE DATA auth users postgres\\n'
  fi
}

aws() {
  printf '%s\\n' "$3" >>calls
  [[ "$*" != *"$AWS_ACCESS_KEY_ID"* && "$*" != *"$AWS_SECRET_ACCESS_KEY"* ]] || return 64
  [[ -z "\${PGPASSWORD+x}" ]] || return 65
  printf '%s\\n' "$AWS_SECRET_ACCESS_KEY" >&2
  case "$3" in
    s3)
      [[ "$4" == cp && -f "$5" && "$6" =~ ^s3://fixture/db/supabase-[0-9]{8}T[0-9]{6}Z-[[:alnum:]]+\\.dump$ ]] || return 66
      printf '%s' "\${6#s3://fixture/}" >uploaded-key
      [[ "$scenario" != upload-failure ]]
      ;;
    s3api)
      [[ "$4" == head-object && "$8" == "$(cat uploaded-key)" ]] || return 67
      if [[ "$scenario" == size-mismatch ]]; then
        printf '5\\n'
      else
        printf '4\\n'
      fi
      ;;
    *) return 68 ;;
  esac
}

scenario=$1
`;

const cases = [
  ["success", 0, ["dump", "list", "s3", "s3api"], true],
  ["missing-env", 1, [], false, "config"],
  ["dump-failure", 1, ["dump"], false, "dump"],
  ["missing-table", 1, ["dump", "list"], false, "check"],
  ["upload-failure", 1, ["dump", "list", "s3"], true, "upload"],
  ["size-mismatch", 1, ["dump", "list", "s3", "s3api"], true, "verify"],
];

for (const [scenario, code, calls, expectSize, step] of cases) {
  test(`백업 ${scenario} 실행은 종료 코드와 임시 파일을 확인한다`, () => {
    const tmp = fileURLToPath(new URL("../tmp/", import.meta.url));
    mkdirSync(tmp, { recursive: true });
    const dir = mkdtempSync(join(tmp, "backup-test-"));

    try {
      const scratch = join(dir, "scratch");
      mkdirSync(scratch);
      const run = spawnSync(
        bash,
        ["--noprofile", "--norc", "-s", "--", scenario],
        {
          cwd: dir,
          env: { SystemRoot: process.env.SystemRoot },
          input: `${fakeCommands}\n${backup}`,
          encoding: "utf8",
          timeout: 10_000,
        },
      );

      assert.ifError(run.error);
      assert.equal(run.status, code);
      assert.equal(run.stderr, "");
      const lines = run.stdout.trim().split(/\r?\n/);
      const status = code === 0 ? "success" : `failure step=${step}`;
      const size = expectSize ? " bytes=4" : "";
      assert.match(
        lines.pop(),
        new RegExp(`^\\d{4}-\\d{2}-\\d{2}T[\\d:]+Z ${status}${size}$`),
      );
      assert.deepEqual(
        lines,
        scenario === "missing-env"
          ? ["missing PGPASSWORD", "missing AWS_SECRET_ACCESS_KEY"]
          : [],
      );
      if (calls.length > 0) {
        assert.deepEqual(
          readFileSync(join(dir, "calls"), "utf8").trim().split(/\r?\n/),
          calls,
        );
      } else {
        assert.deepEqual(readdirSync(dir), ["scratch"]);
      }
      assert.deepEqual(readdirSync(scratch), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
