# Railway 데이터베이스 백업

2027년 1월 4일에 `main` 반영과 처리방침 확인이 끝난 뒤 회사 운영 담당자가 설정한다. 이 서비스는 한 번 실행할 때 Supabase의 `public`, `private`, `auth` 스키마만 읽어서 전용 버킷에 올린다. Supabase는 무료 플랜을 유지한다.

## 1. 백업 전용 버킷 만들기

1. 회사 Railway 프로젝트의 캔버스에서 **Create → Bucket**을 누른다. 강의 영상 버킷과 구별되는 이름을 정하고, 지역은 **Singapore**로 고른 뒤 **Deploy**를 누른다. Railway 버킷은 비공개다. [Railway Storage Buckets](https://docs.railway.com/storage-buckets)
2. 새 버킷을 열고 **Settings → Delete old files (lifecycle rules)**로 간다. 대상 폴더에는 `db/`, 기간에는 **13일**을 설정한다. **Deploy**를 누른 뒤 같은 곳에서 규칙 적용을 확인한다.

   Railway는 UTC 자정에 파일을 지워 최대 하루 늦을 수 있으므로, 13일로 설정해 늦어도 14일 안에 지운다. [Railway 파일 수명 규칙](https://docs.railway.com/storage-buckets#deleting-old-files-automatically)

## 2. 예약 실행 서비스 만들기

1. 프로젝트 캔버스의 **New**에서 빈 서비스를 만든다. 서비스 타일의 **Settings**에서 **Root Directory**를 `/ops/db-backup`으로 지정한다. **Connect Repo**로 `viva79820-ux/jjokjipge-webapp`을 연결하고, 연결 브랜치는 `main`을 선택한다. Dockerfile은 이 디렉터리에서 자동으로 찾는다. [서비스 설정](https://docs.railway.com/services), [Root Directory 설정](https://docs.railway.com/deployments/monorepo#2-set-root-directories-and-connect-the-repo)
2. **Watch Paths**에 `/ops/db-backup/**`만 넣는다. 이 경로가 바뀌는 커밋에만 자동 배포를 요청한다. **Start Command**는 비워 Dockerfile의 실행 명령을 쓰고, **Restart Policy**는 **Never**로 두어 실패 시 자동으로 다시 실행하지 않게 한다. [Watch Paths](https://docs.railway.com/deployments/monorepo#watch-paths), [Restart Policy](https://docs.railway.com/deployments/restart-policy)
3. **Settings → Deploy → Cron Schedule**에 `0 20 * * *`를 넣는다. 매일 20:00 UTC, 한국 시간으로 다음 날 05:00이다. [Cron Jobs](https://docs.railway.com/cron-jobs), [Settings의 예약 실행](https://docs.railway.com/platform/advanced-concepts)
4. 아래 순서에 따라 변수를 넣고, 설정을 한 번에 검토한 뒤 **Deploy**를 누른다. 서비스에 공개 도메인을 생성할 필요는 없다. [Railway Variables](https://docs.railway.com/variables)

### 환경 변수 넣기

서비스의 **Variables → New Variable**에서 하나씩 추가한다. Supabase 프로젝트의 **Connect → Session pooler**에서 포트 `5432`인 연결의 항목을 각각 사용한다. 비밀번호는 회사 비밀번호 저장소에서 확인하고 원문을 변수에 직접 넣는다. 연결 주소 전체, 비밀번호, 키는 채팅이나 명령줄에 붙이지 않는다. [Supabase 연결 안내](https://supabase.com/docs/guides/database/connecting-to-postgres), [인증서 확인](https://supabase.com/docs/guides/database/psql)

첫 실행 전에 Supabase의 PostgreSQL 버전이 17 이하인지 확인한다. 이미지에 들어 있는 `pg_dump` 17은 그보다 높은 주요 버전의 서버를 덤프할 수 없다. [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)

| 변수 이름               | 가져오는 곳                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| `PGHOST`                | Session pooler의 호스트                                                                               |
| `PGPORT`                | Session pooler의 포트                                                                                 |
| `PGDATABASE`            | Session pooler의 데이터베이스 이름                                                                    |
| `PGUSER`                | Session pooler의 사용자 이름                                                                          |
| `PGPASSWORD`            | 이 데이터베이스의 비밀번호 원문                                                                       |
| `PGSSLROOTCERT_PEM`     | Supabase **Database Settings**에서 내려받은 서버 루트 인증서의 전체 PEM 내용. 줄바꿈을 유지해 넣는다. |
| `BACKUP_BUCKET`         | 새 백업 버킷 **Credentials**의 `BUCKET`                                                               |
| `BACKUP_S3_ENDPOINT`    | 새 백업 버킷 **Credentials**의 `ENDPOINT`. HTTPS 주소를 넣는다.                                       |
| `AWS_DEFAULT_REGION`    | 새 백업 버킷 **Credentials**의 `REGION`                                                               |
| `AWS_ACCESS_KEY_ID`     | 새 백업 버킷 **Credentials**의 `ACCESS_KEY_ID`                                                        |
| `AWS_SECRET_ACCESS_KEY` | 새 백업 버킷 **Credentials**의 `SECRET_ACCESS_KEY`                                                    |

새 버킷의 **Credentials**에서 **URL style**이 `virtual`인지 확인한다. 백업 서비스는 이 주소 방식을 사용한다. [Railway Storage Buckets](https://docs.railway.com/storage-buckets)

## 3. 첫 수동 실행과 로그 확인

1. 새 백업 서비스의 **Cron Runs** 탭에서 예약 외 실행 기능으로 첫 실행을 시작한다. 탭 이름은 공식 문서에서 확인했다. 화면의 실행 버튼 이름은 확인하지 못했다. 버튼이 보이지 않으면 Railway CLI에서 회사 프로젝트와 백업 서비스를 지정해 `railway cron run --service <백업 서비스 이름>`을 실행한다. [Railway 수동 실행](https://docs.railway.com/cli/cron)
2. **Cron Runs**에서 해당 실행이 끝났는지 확인한다. 서비스의 배포를 열고 **Deploy Logs**에서 같은 실행 시각의 `success`와 바이트 수를 확인한다. 실패하면 마지막 줄의 `failure step=...`에서 단계를 확인한다. 필수 변수가 비었으면 그 변수 이름도 나온다. [Railway 로그](https://docs.railway.com/observability/logs)
3. 새 버킷의 **Files**에서 `db/` 아래 같은 시각의 `.dump` 파일과 크기를 대조한다. 목록 검사나 크기 비교가 실패한 실행은 복원에 쓰지 않는다. 다음 날에도 새 파일과 성공 로그를 확인한다.

- `config`는 필수 변수 누락, 버킷 주소의 HTTPS 사용 여부, 임시 폴더 쓰기 권한을 먼저 확인한다.
- `dump`는 DB 접속 값, 인증서, PostgreSQL 버전을 먼저 확인한다.
- `check`는 덤프 크기와 목록의 필수 표 다섯 개에 대한 `TABLE DATA` 항목을 먼저 확인한다.
- `upload`는 버킷 이름·주소·리전과 쓰기 권한을 먼저 확인한다.
- `verify`는 업로드된 파일의 존재, 읽기 권한, 로그의 바이트 수와 버킷 파일 크기가 같은지 먼저 확인한다.

## 4. 새 데이터베이스에서 복원 시험

1. 운영 및 미리보기와 연결되지 않은 격리 PostgreSQL에 새 빈 데이터베이스를 준비한다. 처음에는 가상 자료로 다섯 필수 표를 채운 백업을 써서 절차를 검증한다. 실제 백업을 시험할 때는 회사의 접근 제한이 적용된 환경에만 내려받고, 외부 연동은 끊어 둔다.
2. PostgreSQL 17 클라이언트를 사용한다. 내려받은 파일의 크기를 대조하고 `pg_restore --list <덤프 파일>`로 `TABLE DATA` 항목 `public.profiles`, `public.reservations`, `public.orders`, `public.saju_orders`, `auth.users`를 확인한다. 목록에는 표의 존재만 표시된다.
3. 새 DB 접속 정보만 `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`에 설정한다. `psql --no-password --command="\conninfo"`로 새 DB인지 확인한다. 목록에 `SCHEMA - public`이 있으면 새 빈 DB에서만 `psql --no-password --set=ON_ERROR_STOP=1 --command="DROP SCHEMA public"`을 실행해 기본으로 생긴 빈 스키마를 비운다. 이 명령이 실패하면 의존 객체를 확인하고 `CASCADE`는 붙이지 않는다.
4. 필요한 확장, 정책이 참조하는 역할, 선택한 스키마 밖의 의존 객체를 새 시험 환경에 준비한다. 이미 관리형 `auth` 스키마가 있는 새 Supabase 프로젝트는 기존 객체와의 충돌을 먼저 검토한다. 아래 복원 명령은 확인한 새 DB에만 실행한다. 실패하면 오류를 검토하고 새 빈 DB에서 다시 시도한다. [PostgreSQL pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html), [Supabase 복원 안내](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

   ```bash
   pg_restore --no-password --dbname="$PGDATABASE" --single-transaction \
     --no-owner --no-privileges "<덤프 파일>"
   ```

5. 새 DB에서 다섯 표의 `count(*)`를 조회해 가상 원본의 행 수와 비교한다. 실제 백업은 같은 시점의 기준 건수가 있을 때 그 건수와 대조한다. 시험 완료 후 임시 파일과 시험 DB를 지우고 입력한 비밀번호 변수를 정리한다.
