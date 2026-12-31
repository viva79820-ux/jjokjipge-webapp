#!/usr/bin/env bash
set -euo pipefail

# 도구 오류에 연결 정보나 고객 데이터가 섞일 수 있다.
exec 3>&1 2>/dev/null
umask 077
export LC_ALL=C

work_dir=
file_size=
step=config

finish() {
  local status=$?
  if [[ -n "$work_dir" ]] && ! rm -rf -- "$work_dir"; then
    status=1
  fi

  local result=success
  if (( status != 0 )); then
    result="failure step=$step"
  fi
  printf '%s %s%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$result" "${file_size:+ bytes=$file_size}" >&3
  exit "$status"
}

trap finish EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

required=(
  PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSSLROOTCERT_PEM
  BACKUP_BUCKET BACKUP_S3_ENDPOINT AWS_DEFAULT_REGION
  AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
)
missing=()
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    missing+=("$name")
  fi
done
if (( ${#missing[@]} > 0 )); then
  printf 'missing %s\n' "${missing[@]}"
  exit 1
fi

[[ "$BACKUP_S3_ENDPOINT" == https://* ]]
work_dir=$(mktemp -d "${TMPDIR:-/tmp}/db-backup.XXXXXXXX")
dump_file="$work_dir/database.dump"
toc_file="$work_dir/archive.list"
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
object_key="db/supabase-${timestamp}-${work_dir##*.}.dump"

step=dump
printf '%s\n' "$PGSSLROOTCERT_PEM" >"$work_dir/supabase-ca.pem"
PGSSLMODE=verify-full PGSSLROOTCERT="$work_dir/supabase-ca.pem" PGCONNECT_TIMEOUT=15 \
  pg_dump --no-password --format=custom --file="$dump_file" \
    --schema=public --schema=private --schema=auth >/dev/null

step=check
pg_restore --list "$dump_file" >"$toc_file"
awk '
  /^[0-9]+;[[:space:]]/ && $4 == "TABLE" && $5 == "DATA" {
    data[$6 "." $7] = 1
  }
  END {
    exit !(data["public.profiles"] && data["public.reservations"] &&
           data["public.orders"] && data["public.saju_orders"] && data["auth.users"])
  }
' "$toc_file"

size=$(stat -c %s "$dump_file")
[[ "$size" =~ ^[1-9][0-9]*$ ]]
file_size=$size
unset PGPASSWORD

step=upload
export AWS_CONFIG_FILE="$work_dir/aws-config"
export AWS_PAGER='' AWS_EC2_METADATA_DISABLED=true
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
printf '[default]\ns3 =\n    addressing_style = virtual\n    preferred_transfer_client = classic\n' >"$AWS_CONFIG_FILE"

aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 cp "$dump_file" \
  "s3://$BACKUP_BUCKET/$object_key" --only-show-errors >/dev/null

step=verify
remote_size=$(aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3api head-object \
  --bucket "$BACKUP_BUCKET" --key "$object_key" --query ContentLength --output text)
[[ "$remote_size" == "$file_size" ]]
