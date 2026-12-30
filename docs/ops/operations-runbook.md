# 운영 점검과 장애 대응

이 글은 엠지미디어 운영 담당자가 쪽집게천사 운세통을 점검하고, 장애가 났을 때 어디부터 보는지 적는다.
매장 직원이 관리자 화면의 버튼을 누르는 순서는 [관리자 사용 설명서](admin-guide.md)에 있다. 그 내용과 겹치게 다시 적지 않는다.

운영 주소는 https://angelsaju.com 이다.
코드 저장소는 GitHub `viva79820-ux/jjokjipge-webapp`이다.
`main`이 Vercel 운영 배포가 되고, `supabase/migrations/`는 `main`에 합쳐질 때 운영 데이터베이스에 적용된다.
미리보기 배포도 같은 Supabase를 쓴다. SQL Editor에서 실행한 문장도 운영 데이터에 바로 적용된다.

날짜와 시각은 한국 시간(Asia/Seoul)으로 적는다. Vercel cron의 숫자만 협정 세계시(UTC)다.
대시보드 메뉴 이름은 2026-12-02에 연 공식 문서 기준이다. 계정 이름이 저장소에 없으면 `[ ]`로 둔다.
환경변수 값은 적지 않는다. 이름만 적는다.

## 1. 서비스 구성

| 구성 | 하는 일 | 대시보드 (계정 → 메뉴) |
| --- | --- | --- |
| 사이트 | Vercel. 회사 팀 Pro 플랜. 함수 지역은 `vercel.json`의 `icn1`(서울). 운영 주소 https://angelsaju.com. `jjokjipge-webapp.vercel.app`은 같은 파일의 redirect로 이 주소에 연결된다. | 엠지미디어 회사 팀 → 프로젝트 `jjokjipge-webapp` → Deployments, Logs, Schedules |
| 데이터베이스·인증 | Supabase 무료 플랜. 조직 이름 `jjokjipge`. 지역은 서울. 회원 로그인과 가입 인증은 Supabase Auth. | 조직 `jjokjipge`의 서울 프로젝트 → Table Editor, SQL Editor, Authentication, Observability의 Reports. 사용량 합계는 조직 Usage |
| 메일 | Resend. 예약 확정·문의 답변의 보내는 주소는 `쪽집게천사 운세통 <noreply@mail.angelsaju.com>`. 가입 인증·비밀번호 재설정은 Supabase Auth가 SMTP로 보낸다. | `[Resend 로그인 계정]` → Emails, Logs, Domains. 인증 메일은 위 Supabase 프로젝트 → Authentication 설정 |
| 영상 | Railway Storage Buckets. 지역 코드 `sin`(싱가포르). 파일당 상한 5GB(십진). 버킷 전체 상한은 환경변수 `LECTURE_STORAGE_LIMIT_BYTES`. | `[Railway 로그인 계정]` → `[Railway 프로젝트]` → 버킷 → Credentials. 사용량 숫자는 관리자 화면 강의 비공개의 영상 저장소 카드 |
| 정기 작업 | `vercel.json`의 cron 두 개. 입금 기한 지난 예약 취소는 매시. 강의 저장소 점검은 매일. | 같은 Vercel 프로젝트 → Schedules → Cron Jobs |
| DNS | Vercel 네임서버. `ns1.vercel-dns.com`, `ns2.vercel-dns.com`. 도메인은 angelsaju.com. | 엠지미디어 회사 팀 → Domains → angelsaju.com → DNS Records |

출처: [Vercel 네임서버](https://vercel.com/docs/domains/working-with-nameservers), [Supabase 요금](https://supabase.com/pricing), [Supabase 맞춤 SMTP](https://supabase.com/docs/guides/auth/auth-smtp).
조직 이름 `jjokjipge`와 서울 지역, 엠지미디어 회사 팀 Pro는 `docs/planning/handoff.md`, `docs/planning/development-plan.md`에 적혀 있다.
Resend 로그인 계정과 Railway 로그인 계정·프로젝트 이름은 이 저장소에 없다.

### 코드에서 확인한 이름

| 무엇 | 이름 | 있는 곳 |
| --- | --- | --- |
| 보내는 주소 | `쪽집게천사 운세통 <noreply@mail.angelsaju.com>` | `lib/email/send-resend.ts`의 `reservationMailFrom` |
| 예약 확정 메일 | 제목 `[쪽집게천사 운세통] 예약이 확정되었습니다` | `lib/email/reservation-confirmed-message.ts`. 발송은 `lib/email/notify-reservation.ts` |
| 문의 답변 메일 | 제목 `[쪽집게천사 운세통] 문의하신 내용에 답변이 등록됐어요` | `lib/email/inquiry-answered-message.ts`. 발송은 `lib/email/notify-inquiry.ts` |
| 가입·비밀번호 메일 | 앱이 Resend API를 직접 호출하지 않음. `signUp`, `resetPasswordForEmail` | `lib/member-auth/actions.ts`. 전달은 Supabase Auth SMTP |
| 파일당 영상 상한 | `lectureVideoMaxBytes = 5 * 10 ** 9` (5GB, 십진) | `lib/lectures/video/limits.ts` |
| 버킷 전체 상한 | `LECTURE_STORAGE_LIMIT_BYTES`. 비어 있으면 카드 문구는 "한도 미설정" | `lib/lectures/video/limits.ts`의 `storageLimitFromEnv`. 문구는 `lib/lectures/storage-view.ts`, `components/admin/lecture-storage-card.tsx` |
| 입금 대기 시간 | `depositHours: 24` | `lib/booking-config.ts` |
| 자동 취소 표시 | 사유 `입금 기한 경과`, 화면 글자 `입금 기한 경과로 취소` | `lib/reservations/deposit-expiry.ts` |
| 매시 작업 | 경로 `/api/cron/expire-reservations`, 일정 `0 * * * *` | `vercel.json`, `app/api/cron/expire-reservations/route.ts` |
| 매일 작업 | 경로 `/api/lectures/storage-check`, 일정 `0 18 * * *` (UTC 18:00 = 한국 시간 03:00) | `vercel.json`, `app/api/lectures/storage-check/route.ts` |
| 관리자 판별 | `profiles.role`이 `admin`. 허용 값은 `user`와 `admin` | `lib/admin/auth.ts`, `supabase/migrations/20261102035714_reservations_schema.sql` |
| 선생님 권한 | 관리자 메뉴 선생님. 주소 `/admin/teachers`. `profiles.role`은 바꾸지 않음 | `lib/lectures/admin.ts`, `docs/ops/admin-guide.md` |

`0 * * * *`는 매시 0분이다. UTC와 한국 시간의 시차가 정수 시간이므로 한국 시간도 매시 정각이다.
입금 기한이 지난 예약은 그 정각 확인 때 취소된다. 24시간이 되는 즉시가 아니다.

영상 연결에 필요한 환경변수 이름은 `LECTURE_VIDEO_PROVIDER`, `RAILWAY_BUCKET_ENDPOINT`, `RAILWAY_BUCKET_NAME`, `RAILWAY_BUCKET_REGION`, `RAILWAY_BUCKET_ACCESS_KEY_ID`, `RAILWAY_BUCKET_SECRET_ACCESS_KEY`다. 여섯 값이 모두 있어야 업로드가 연결된다. `RAILWAY_BUCKET_FORCE_PATH_STYLE`은 그 여섯에 들어가지 않는다. 운영 제공자 이름은 `railway`다. 자세한 연결 순서는 [Railway Storage Buckets 연결](railway-bucket-setup.md)에 있다.

## 2. 정기 점검표

새 예약·주문·문의의 처리 순서는 [관리자 사용 설명서](admin-guide.md) 3장을 따른다. 이 표는 열어서 확인하는 항목만 적는다.

### 매일

- [ ] https://angelsaju.com 이 열린다.
- [ ] https://angelsaju.com/admin/login 으로 들어가 대시보드가 열린다.
- [ ] 대시보드에서 오늘 예약, 입금 대기, 미답변 문의 건수를 본다. 건수가 있으면 예약 관리와 고객센터에서 처리한다.
- [ ] 주문 관리에서 입금 대기 주문이 있는지 본다.

### 매주

- [ ] Vercel 프로젝트 `jjokjipge-webapp` → Deployments. 운영(Production) 최근 배포가 성공인지 본다.
- [ ] 같은 프로젝트 → Logs. 환경은 production, 수준은 error. 반복되는 주소와 시각을 적는다. 로그 위치는 [Runtime Logs](https://vercel.com/docs/logs/runtime)의 Logs 사이드바다.
- [ ] 같은 프로젝트 → Schedules → Cron Jobs. 각 줄의 View Logs로 실행 기록을 본다. 경로는 `/api/cron/expire-reservations`(매시)와 `/api/lectures/storage-check`(매일 UTC 18:00)다. 상태 401 또는 500이 보이면 엠지미디어 운영 담당에게 알린다. 메뉴 이름은 [Managing Cron Jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)와 같다.
- [ ] `[Resend 로그인 계정]` → Emails. 상태가 failed, bounced, suppressed인 메일이 있는지 본다. Logs에서는 Errors 필터를 본다. 메뉴 이름은 [View and manage emails](https://resend.com/docs/dashboard/emails/manage-emails), [Logs](https://resend.com/docs/dashboard/logs/introduction)와 같다.
- [ ] Supabase 조직 `jjokjipge`의 서울 프로젝트 → Observability Reports → Database의 Database size. 무료 플랜 한도는 500MB다. 조직 Usage에서 이그레스를 본다. 포함 용량은 5GB다. 한도에 가까우면 엠지미디어 운영 담당에게 알린다. 출처는 [Database size](https://supabase.com/docs/guides/platform/database-size), [Reports](https://supabase.com/docs/guides/observability/reports), [Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [Pricing](https://supabase.com/pricing)다.
- [ ] 관리자 화면 강의 비공개 → 영상 저장소 카드의 사용, 한도, 사용률을 본다. "저장 용량이 한도의 80% 이상이에요."가 보이면 엠지미디어 운영 담당에게 알린다. 이 숫자는 매일 한국 시간 03:00 점검 뒤에 갱신된다.

### 매달

- [ ] 관리자 화면의 예약, 주문, 문의, 상담 상품에 연습용 자료가 남았는지 본다. 오픈 전에 지우기로 한 번호는 `R-20261126-0001`, `O-20261126-0001`, `I-20261127-0001`, `I-20261126-0001`, `I-20261106-0002`, `I-20261106-0001`, 상담 상품 `[테스트] 사주 상담 30분`이다. 보이면 엠지미디어 운영 담당에게 알린다.
- [ ] 그 자료를 지우는 실행은 [O-09 테스트 자료 정리](o09-cleanup.md)다. 오픈 직전 한 번, 승인 뒤에만 한다. 매달 점검에서 그 SQL을 돌리지 않는다.
- [ ] 관리자 계정 목록을 6장의 조회 문장으로 확인한다. 모르는 이메일이 있으면 엠지미디어 운영 담당에게 알린다.

### 연 1회

개인정보 처리방침은 `content/legal/privacy-policy.md`다.

- [ ] 3항의 보관 기간을 기준으로, 기간이 지난 예약·주문·문의 기록이 있는지 개인정보 보호책임자 `[이름]` `[연락처]`와 엠지미디어 운영 담당이 함께 본다.
- [ ] 기간은 다음과 같다. 회원 정보는 탈퇴 시까지. 계약·청약철회 기록과 대금결제·공급 기록은 5년. 소비자 불만·분쟁 처리 기록은 3년. 서비스 접속 기록은 3개월. 상담 후기는 삭제를 요청할 때까지.
- [ ] 4항대로, 기간이 지난 기록은 개인정보 보호책임자가 연 1회 이상 확인해 파기한다. 전자 파일은 복구할 수 없는 방법으로 지운다. 파기 대상 목록을 남긴 뒤에만 지운다.
- [ ] 오픈 직전 테스트 자료를 지우는 [O-09](o09-cleanup.md) 스크립트는 이 연례 파기에 쓰지 않는다.

## 3. 장애 대응

먼저 아래 표의 "먼저 볼 곳"을 연다. 임시 조치 뒤에도 원인이 남으면 오른쪽 역할에게 알린다.
개인 전화번호와 이메일은 적지 않는다. 자리만 비워 둔다.

| 역할 | 언제 알리나 | 연락처 |
| --- | --- | --- |
| 엠지미디어 운영 담당 `[이름]` | 사이트, 배포, 데이터베이스, 메일 시스템, 영상 저장소 | `[연락처]` |
| 쪽집게천사 대표 `[이름]` | 손님이 보는 장애, 상담 일정에 영향이 있을 때 | `[연락처]` |
| 쪽집게천사 매장 담당 `[이름]` | 입금 확인, 전화 상담 일정, 손님에게 전화로 안내할 때 | `[연락처]` |
| 개인정보 보호책임자 `[이름]` | 보관 기간이 지난 기록의 파기, 개인정보 유출이 의심될 때 | `[연락처]` |

알릴 때 적는 것: 시각(한국 시간), 손님에게 보인 주소, 화면에 나온 문장 전체, 예약이면 예약번호, 문의이면 문의번호. 비밀번호, API 키, 연결 문자열은 적지 않는다.

| 증상 | 먼저 볼 곳 | 확인 방법 | 임시 조치 | 알릴 역할 |
| --- | --- | --- | --- | --- |
| 사이트가 안 열림 | Vercel Deployments. 그다음 Supabase 프로젝트 홈 | https://angelsaju.com 이 브라우저에서 열리는지 본다. Deployments에서 최근 운영 배포가 실패인지 본다. Supabase 프로젝트가 일시정지(Paused)인지 본다. 무료 플랜은 1주일 동안 사용이 없으면 일시정지될 수 있다. 매시 입금 만료 작업이 데이터베이스를 읽고 있으면 사용이 있는 상태다. | 방금 배포가 깨졌으면 4장대로 이전 배포로 되돌린다. DNS 네임서버는 이 단계에서 바꾸지 않는다. | 엠지미디어 운영 담당. 30분 안에 안 열리면 쪽집게천사 대표 |
| 일부 화면 오류 | Vercel Logs | production, level error, 문제가 된 주소로 거른다. 그 주소만 새로고침해도 같은지 본다. | 그 주소와 시각, 화면에 나온 문장을 적는다. 관리자 화면에서 데이터를 지우거나 상태를 되돌리지 않는다. | 엠지미디어 운영 담당 |
| 로그인·인증 메일이 안 옴 | Supabase Authentication 설정. Resend Emails | 가입과 비밀번호 재설정은 `lib/member-auth/actions.ts`가 Supabase Auth에 맡긴다. 앱의 Resend API 발송(`lib/email/send-resend.ts`)과는 다른 길이다. 손님에게 스팸함을 보게 한다. Resend Emails에 그 시각의 메일이 있는지, 상태가 failed 또는 bounced인지 본다. Authentication 설정의 SMTP가 켜져 있는지 본다. 값은 복사하지 않는다. | 메일이 Resend에 없으면 Supabase SMTP 설정을 엠지미디어 운영 담당이 확인한다. 손님 비밀번호를 메신저로 받지 않는다. | 엠지미디어 운영 담당 |
| 예약 확정·답변 메일이 안 옴 | 관리자 예약 상세 또는 문의 상세. Resend Emails | 예약은 상태가 확정인지, 화면 문장이 "확정 메일을 보냈습니다"인지 "확정 메일은 보내지 못했습니다"인지 본다. 제목은 `[쪽집게천사 운세통] 예약이 확정되었습니다`. 문의는 상태가 답변 완료인지 본다. 제목은 `[쪽집게천사 운세통] 문의하신 내용에 답변이 등록됐어요`. 처음 답변을 저장할 때만 나간다. 다시 보내기 버튼은 없다. | 예약은 확정된 상태로 둔다. 쪽집게천사 매장 담당이 손님에게 전화로 확정 사실을 알린다. 문의 답변은 문의 조회에서 볼 수 있다고 안내한다. | 메일 실패 문장이 보이면 엠지미디어 운영 담당. 손님 안내는 쪽집게천사 매장 담당 |
| 강의 영상 업로드·재생 실패 | 관리자 강의 비공개의 영상 저장소 카드. Railway 버킷 Credentials의 값 이름은 복사하지 않고 칸이 있는지만 본다 | 파일은 mp4만이다. 크기는 1바이트에서 5GB까지다. 브라우저 업로드는 https://angelsaju.com 만 CORS로 허용된다. 미리보기 주소에서 올리면 막힌다. 재생 주소는 서명 후 6시간이다. 화면이 새로고침을 안내하면 그 안내를 따른다. 한도 80% 문구가 있는지도 본다. | 선생님에게 mp4인지, 5GB 이하인지, angelsaju.com에서 올리는지 확인하게 한다. 미리보기 주소에서의 업로드 실패는 운영 장애로 보지 않는다. | 운영 주소에서도 실패하면 엠지미디어 운영 담당 |
| 예약이 자동 취소됨 | 관리자 예약 상세 | 상태 글자가 `입금 기한 경과로 취소`인지 본다. 접수 시각에서 24시간이 지났고 그 사이 입금 확정을 안 했으면 매시 작업의 정상 동작이다. 확정된 예약이 취소됐거나, 24시간이 안 됐는데 이 사유로 취소됐으면 장애다. | 정상 취소이면 쪽집게천사 매장 담당이 손님에게 다시 예약하거나 입금 시각을 맞추게 안내한다. 관리자 화면에 완료·취소 예약을 되돌리는 버튼은 없다. | 정상 취소는 쪽집게천사 매장 담당. 24시간 전 취소이거나 확정 예약이 취소됐으면 엠지미디어 운영 담당 |
| 관리자 화면 접속 불가 | https://angelsaju.com/admin/login. 그다음 6장의 관리자 목록 조회 | 문장이 "이메일 또는 비밀번호가 맞지 않아요."이면 계정 정보를 다시 확인한다. "관리자 계정이 아니에요." 또는 "관리자 권한이 없어요."이면 `profiles.role`이 `admin`인지 본다. 선생님 권한만으로는 관리자 화면에 들어가지 못한다. | 비밀번호를 단톡방이나 이 문서에 적지 않는다. 권한을 바꿔야 하면 6장을 따르고, 바꾸기 전에 엠지미디어 운영 담당에게 알린다. | 엠지미디어 운영 담당 |
| DB 용량 경고 | Supabase Reports의 Database size. 조직 Usage의 이그레스. 영상은 강의 비공개 카드 | Database size가 500MB에 가까운지, 이그레스가 5GB에 가까운지 본다. 영상 카드에 80% 문구가 있는지도 구분한다. 영상 파일은 Railway에 있고 Supabase 500MB에 들어가지 않는다. | 손님 데이터를 지우는 SQL은 실행하지 않는다. 연습 자료가 원인이면 2장의 매달 항목으로 담당자에게 알리고, 삭제는 승인된 절차만 쓴다. | 엠지미디어 운영 담당. 파기가 필요하면 개인정보 보호책임자 |

## 4. 잘못된 배포 되돌리기

사이트 화면만 되돌린다. 데이터베이스 마이그레이션은 이 방법으로 되돌아가지 않는다.
데이터베이스를 되돌리기 전에 반드시 엠지미디어 운영 담당의 확인을 받는다. 확인 없이 `supabase/migrations/`를 반대로 실행하지 않는다.

운영 플랜은 Pro다. Pro에서는 예전에 운영 도메인에 연결됐던 배포로 되돌릴 수 있다.
메뉴 이름은 2026-12-02에 연 [Performing an Instant Rollback on a Deployment](https://vercel.com/docs/instant-rollback)와 같다.

1. Vercel에서 엠지미디어 회사 팀의 프로젝트 `jjokjipge-webapp`을 연다.
2. 프로젝트 개요의 Production Deployment 타일에서 **Instant Rollback**을 누른다. 배포 목록에서 하려면 Deployments에서 해당 줄의 세로 줄임표(⋮)를 누르고 **Instant Rollback**을 고른다. 목록은 `main`으로 거르는 것이 문서의 권장이다.
3. 되돌릴 배포를 고른다. 다른 배포가 필요하면 **Choose another deployment**를 누른다. 고른 뒤 **Continue**를 누른다.
4. 되돌아갈 도메인 이름을 확인한다. 환경변수는 이 과정에서 바꾸지 않는다. 확인 후 **Confirm Rollback**을 누른다.
5. https://angelsaju.com 이 이전 화면으로 열리는지 본다.

Instant Rollback은 이전 배포에 도메인을 다시 붙인다. 그 배포를 새로 빌드하지 않는다.
프로젝트 설정에서 환경변수를 나중에 바꿔도, 되돌린 배포는 그 배포를 만들 때 빌드된 값을 쓴다.
cron 정의는 되돌린 배포의 `vercel.json`을 따른다. 프로젝트의 Disable Cron Jobs 설정은 롤백 뒤에도 유지된다.

롤백이 끝나면 운영 도메인 자동 연결이 꺼진다. 이후에 `main`에 올린 커밋은 자동으로 운영 주소에 나가지 않는다.
자동 연결을 다시 켜려면 개요의 Production Deployment 타일에 나오는 **Manage**를 누르고, 올릴 배포를 고른 뒤 **Confirm**을 누른다. 같은 문서의 Undo a rollback이다.

미리보기 배포를 운영으로 올리는 메뉴는 이와 다르다. Deployments의 세로 줄임표에서 **Promote to Production**을 누르면 운영 환경변수로 다시 빌드한다. 출처는 [Promoting Deployments](https://vercel.com/docs/deployments/promoting-a-deployment)다. 장애로 직전 운영 배포로 돌아갈 때는 Instant Rollback을 쓴다.

## 5. 백업 현황

Supabase 무료 플랜에는 자동 백업이 없다. 매일 백업과 시점 복구(PITR)는 유료 플랜 항목이다.
출처: [Does Supabase automatically back up my database on the Free plan?](https://supabase.com/kb/faqs/platform/free-plan-backups), [Database Backups](https://supabase.com/docs/guides/platform/backups), [Pricing의 Automatic backups](https://supabase.com/pricing).

무료 프로젝트는 Supabase CLI의 `db dump`로 데이터를 직접 내려받는다. 같은 백업 문서가 이 방법을 적는다. 절차의 자세한 명령은 [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)에 있다.
아래 순서는 2026-12-07에 그 문서와 [Database Backups](https://supabase.com/docs/guides/platform/backups), [Storage Buckets](https://docs.railway.com/storage-buckets), [railway bucket](https://docs.railway.com/cli/bucket)을 열어 맞춘 것이다.
이 글을 저장소에 넣는 작업에서는 덤프, 복원, 새 프로젝트 생성을 하지 않는다.

데이터베이스 백업에는 Storage API로 올린 파일 본문이 들어가지 않는다. [Database Backups](https://supabase.com/docs/guides/platform/backups)가 그렇게 적는다. 복원해도 그 뒤에 지운 파일 본문은 돌아오지 않는다.
공개 이미지 버킷 `public-images`의 파일 본문과 Railway 강의 영상은 데이터베이스 덤프와 따로 보관한다.
Railway 버킷도 자동 백업이 없다. 출처는 [Storage Buckets](https://docs.railway.com/storage-buckets)의 FAQ다.

이 절은 지금 상태를 적는다. 유료 전환이나 백업 주기 같은 결정은 적지 않는다.
보관 위치나 주기가 아래처럼 비어 있으면 파일을 받지 않는다.

### 실행 전 준비

실행은 엠지미디어 운영 담당이 한다. 비밀번호와 연결 문자열은 담당자가 자기 화면에서만 입력한다. 이 글에 값을 채우지 않는다.

1. 아래 보관 위치가 `[회사 비공개 보관 위치]`로 비어 있거나, 주기가 `[미정]`인 채로 반복 실행을 시작하려는 것이면 멈춘다. 위치를 정한 뒤에 첫 실행을 한다. 주기를 이 글에서 정하지 않는다.
2. Supabase CLI와 Docker Desktop을 설치한다. 복원 확인에는 Postgres의 `psql`이 필요하다. Windows는 같은 CLI 문서의 Before you begin을 따른다. 문서의 경로 예시는 `C:\Program Files\PostgreSQL\17\bin`이다. 터미널에서 `psql --version`이 나와야 한다.
3. 데이터베이스를 받는 대상은 조직 `jjokjipge`의 서울 프로젝트다. 연결 문자열은 그 프로젝트 대시보드의 Connect에서 본다. 네트워크가 IPv6를 지원하지 않고 IPv4 추가 기능이 없으면 문서의 Session pooler 문자열을 쓴다. 문자열 예시는 공식 문서에만 둔다.
4. 데이터베이스 비밀번호는 Database Settings에 있다. 비밀번호 저장소에 있으면 그 값을 쓴다. 공식 문서는 기억이 나지 않으면 Database Settings에서 다시 설정한다고 적는다. 운영 비밀번호를 바꾸면 이미 저장해 둔 연결이 끊기므로, 바꾸기 전에 엠지미디어 운영 담당에게 알리고 이 절차의 기본 단계로는 바꾸지 않는다.
5. 연결 문자열, 비밀번호, 서비스 키, Railway 자격은 이 문서, 채팅, Git, 메신저에 붙이지 않는다. 덤프에는 이메일 등 개인정보가 들어간다.
6. 명령을 실행하는 현재 폴더는 회사 보관 위치다. 이 저장소 폴더에서 실행하지 않는다. `roles.sql`, `schema.sql`, `data.sql`이나 키가 적힌 스크립트가 저장소에 생기면 커밋하지 않고 보관 위치로 옮긴다.
7. 복원의 `psql`은 새 프로젝트의 연결 문자열에만 실행한다. 미리보기 배포도 운영과 같은 Supabase를 쓴다. 운영 서울 프로젝트의 연결 문자열로 복원하지 않는다.
8. Railway 프로젝트 이름은 1장의 `[Railway 프로젝트]`다. 비어 있으면 영상 개수를 보기 전에 대시보드에서 운영 버킷이 있는 프로젝트를 확인한다. 이 글에 새 이름을 만들지 않는다. `railway bucket credentials --reset`은 기존 키를 무효로 만들어 운영 업로드가 끊기므로 실행하지 않는다. 자격 출력을 복사해 붙이지 않는다.

### 회사 비공개 보관 위치 확인

보관 위치는 `[회사 비공개 보관 위치]`다. 2026-12-07 현재 미정이다.
백업 주기는 `[미정]`이다.

위치를 쓰기 전에 다음을 확인한다.

- 회사 사람만 접근한다. GitHub, 공개 링크, 채팅, 메신저에 올리지 않는다.
- 운영 Supabase 프로젝트 안도, 운영 Railway 버킷 안도 아니다. 받은 파일을 그 안에 다시 넣지 않는다.
- 한 날짜 폴더 안에 세 묶음을 나눈다. 데이터베이스 SQL, `public-images` 파일 본문, Railway 영상 파일 본문이다.
- 담당자가 그 위치에 쓸 수 있다. 나중에 지울 사람이 누구인지도 적혀 있다. 아직이면 실행하지 않는다.

확인이 끝나면 그 위치에 아래 세 묶음을 받는다. 하나라도 빠지면 그 날짜의 백업이 끝난 것으로 보지 않는다.

1. 데이터베이스. 역할, 스키마, 데이터를 각각 파일로 받는다. `[CONNECTION_STRING]`만 담당자가 바꾸고, 그 값은 명령 기록에 남기지 않는다.

```text
supabase db dump --remote=[CONNECTION_STRING] -f roles.sql --role-only
supabase db dump --remote=[CONNECTION_STRING] -f schema.sql
supabase db dump --remote=[CONNECTION_STRING] -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
```

2. Supabase 이미지. 대상은 버킷 `public-images` 전체의 파일 본문이다. 강의 썸네일도 이 버킷에 있고, 강의 mp4는 없다. 파일 본문을 다루는 순서는 같은 CLI 문서의 Migrating storage objects다. 그 절은 서비스 키로 내려받은 뒤 다른 프로젝트에 올린다. 회사 보관에서는 내려받은 파일만 `[회사 비공개 보관 위치]`에 둔다. 예시 스크립트의 키 자리에 실제 값을 넣어 저장소에 두지 않는다. 키는 실행할 때만 넣고 끝나면 지운다.
3. Railway 영상. 강의 mp4는 Railway 버킷에 있다. 2026-12-07에 연 [railway bucket](https://docs.railway.com/cli/bucket)의 하위 명령은 list, create, delete, info, credentials, rename이다. 파일을 내려받는 명령은 없다. 파일 본문은 버킷 화면의 Files에서 받거나, Credentials의 S3 호환 클라이언트로 List와 Get을 한다. 출처는 [Storage Buckets](https://docs.railway.com/storage-buckets)의 파일 보기 FAQ와 S3 compatibility다. 자격의 이름과 URL 방식은 [Railway Storage Buckets 연결](railway-bucket-setup.md)을 따른다. 개수 대조는 `railway bucket info`의 Objects와 보관 위치에 복사한 파일 수다. 운영 버킷은 지우지 않는다. 공식 문서는 버킷 삭제 후 52시간이 지나면 객체가 사라진다고 적는다.

### 운영과 분리된 첫 복원 확인

첫 복원은 운영이 아닌 새 Supabase 프로젝트에서만 확인한다. [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)의 Restore backup using CLI는 직접 만든 프로젝트에 `psql`로 넣는 순서다.
운영 서울 프로젝트, 미리보기, https://angelsaju.com 의 환경변수와 도메인은 그대로 둔다.

1. 조직에서 프로젝트를 더 만들 수 있는지 대시보드에서 본다. 한도에 걸리면 복원 확인을 미룬다. 운영 프로젝트를 일시정지하거나 지우지 않는다.
2. 복원 확인용 프로젝트를 새로 만든다. 운영 프로젝트와 이름이 헷갈리지 않게 한다. 운영 데이터에 연결하지 않는다.
3. 새 프로젝트의 Connect에서 연결 문자열을 따로 받는다. 운영 문자열과 나란히 두지 않는다. 아래 `[NEW_CONNECTION_STRING]`에는 이 새 프로젝트 값만 넣는다.
4. 이 저장소 코드에서는 Supabase Vault와 pgsodium 사용이 보이지 않는다. 실행 전에 운영 대시보드에서 Vault가 꺼져 있는지 본다. 꺼져 있으면 공식 문서의 No Vault or column encryption 순서로 새 프로젝트에만 넣는다. 켜져 있으면 넣기 전에 같은 문서의 키 복사 절차를 따른다. 키 값은 적지 않는다. Windows PowerShell에서는 역슬래시 없이 한 줄로 이어서 실행한다.

```text
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file data.sql --dbname [NEW_CONNECTION_STRING]
```

5. 오류 없이 끝나면 개인정보가 없는 건수만 본다. 이메일이나 전화번호가 나오는 select는 실행하지 않는다. `profiles` 행 수처럼, 운영과 같은지만 비교한다.
6. 공식 문서는 복원만으로는 새 프로젝트가 원래처럼 동작하지 않는다고 적는다. Storage 객체 본문, Edge Functions, Auth 설정, API 키, 데이터베이스 설정은 따라오지 않는다. 첫 확인에서 Auth, API 키, Vercel 환경변수, 운영 도메인은 옮기지 않는다.
7. `public-images` 파일 본문은 Migrating storage objects의 올리기 단계로 이 새 프로젝트에만 넣는다. 운영 버킷에 올리지 않는다. 올린 객체 수가 보관 위치의 파일 수와 같은지 본다.
8. Railway 영상은 이 `psql`에 들어가지 않는다. 첫 확인은 보관 위치에 복사한 파일 수가 `railway bucket info`의 Objects와 같은지 보는 것이다. 운영 버킷에 다시 넣지 않는다.
9. 확인이 끝나면 복원 확인용 프로젝트를 삭제한다. [Database Backups](https://supabase.com/docs/guides/platform/backups)는 프로젝트를 지우면 그 프로젝트에 딸린 데이터와 백업도 사라진다고 적는다. `[회사 비공개 보관 위치]`의 파일은 이 삭제로 지우지 않는다. 운영 프로젝트는 삭제하지 않는다.

오류가 나면 운영 프로젝트에서 고치지 않는다. 공식 문서 Troubleshooting notes대로 `schema.sql`의 `supabase_admin` 소유자 줄이나 `roles.sql`의 `cli_login_postgres` 권한 줄을 주석 처리하는 경우는 새 프로젝트에 다시 넣을 때만 한다. 그 파일을 운영 데이터베이스에는 실행하지 않는다.

### 아직 정하지 않은 것

- 회사 비공개 보관 위치: `[회사 비공개 보관 위치]` (미정)
- 백업 주기: `[미정]`
- 유료 플랜의 매일 백업이나 PITR로 바꿀지: 정하지 않음

## 6. 권한·계정

### 관리자

관리자 화면에는 계정을 만드는 메뉴가 없다. Supabase에서 만든다.
화면 순서는 `docs/planning/handoff.md`에 적힌 것을 따른다.

1. 조직 `jjokjipge`의 서울 프로젝트 → Authentication → Users → Add user → Create new user.
2. 그 사람의 실제 이메일을 쓴다. Auto Confirm User를 켠다. 짐작하기 쉬운 공용 주소는 쓰지 않는다.
3. SQL Editor에서 역할을 지정한다. 이메일만 바꿔 실행한다.

```sql
update public.profiles
set role = 'admin'
where id = (
  select id from auth.users where email = '이메일'
);
```

4. 편집기는 update가 몇 줄이었는지 보여 주지 않는다. 아래 조회로 `admin`이 됐는지 확인한다.

```sql
select u.email, p.role
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'admin'
order by u.email;
```

역할을 뺄 때는 `role`을 `user`로 되돌린다. 허용 값은 `user`와 `admin`뿐이다.

```sql
update public.profiles
set role = 'user'
where id = (
  select id from auth.users where email = '이메일'
);
```

SQL Editor에 "Potential issue detected"가 뜨면 주황 **Run without RLS**를 고른다. 초록은 SQL 내용을 바꿀 수 있다.
조회 문장만 골라 실행하지 말고, 역할 변경은 한 문장씩 이메일 한 명만 지정해 실행한다.
매달 점검의 관리자 목록은 두 번째 select만 실행한다.

### 선생님

선생님 권한은 관리자 화면의 메뉴 **선생님**에서 준다.
이메일로 회원을 찾아 **선생님 권한 주기** 또는 **권한 회수**를 누른다.
이 메뉴는 `profiles.role`을 바꾸지 않는다. 관리자 지정과 선생님 지정은 서로 다른 일이다.
이메일 인증을 마친 회원만 선생님으로 지정할 수 있다. 버튼 문장은 [관리자 사용 설명서](admin-guide.md)의 선생님 절을 따른다.

### 비밀값

비밀값은 `.env.local`, Vercel의 Environment Variables, 비밀번호 저장소에만 둔다.
문서, 채팅, Git 커밋, 메신저로 옮기지 않는다.
이 글에 적어도 되는 것은 이름뿐이다.

| 이름 | 쓰는 곳 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | 브라우저에 노출되는 Supabase 주소 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저에 노출되는 Supabase 키 |
| `SUPABASE_SECRET_KEY` | 서버 전용. 클라이언트 코드에서 불러오지 않음 |
| `RESEND_API_KEY` | 예약 확정·문의 답변 메일. `lib/email/send-resend.ts` |
| `ADMIN_NOTICE_EMAILS` | 새 무통장 예약·주문과 1:1 문의의 관리자 알림 수신 주소. 쉼표로 구분하며 비어 있거나 유효한 주소가 없으면 발송하지 않음 |
| `BANK_TRANSFER_BANK_NAME` | 무통장 입금 은행 이름. 서버만 읽음. `lib/payments/bank-account.ts` |
| `BANK_TRANSFER_ACCOUNT_NUMBER` | 무통장 입금 계좌번호. 서버만 읽음. 숫자와 하이픈만, 숫자는 8~20자. 세 값 중 하나라도 없거나 형식이 아니면 화면은 "[입금 계좌 준비 중]" |
| `BANK_TRANSFER_ACCOUNT_HOLDER` | 무통장 입금 예금주. 서버만 읽음 |
| `NOTIFY_LINK_SECRET` | 메일 안 예약·문의 조회 링크 서명. `lib/notify-link/token.ts` |
| `CRON_SECRET` | 매시 입금 만료, 매일 저장소 점검 호출 확인 |
| `LECTURE_VIDEO_PROVIDER` | 운영 값은 `railway` |
| `LECTURE_STORAGE_LIMIT_BYTES` | 영상 저장소 카드의 전체 상한 |
| `RAILWAY_BUCKET_ENDPOINT` | 버킷 S3 엔드포인트 |
| `RAILWAY_BUCKET_NAME` | S3 API 버킷 이름 |
| `RAILWAY_BUCKET_REGION` | S3 서명 지역 |
| `RAILWAY_BUCKET_ACCESS_KEY_ID` | 버킷 액세스 키 |
| `RAILWAY_BUCKET_SECRET_ACCESS_KEY` | 버킷 시크릿 키 |
| `RAILWAY_BUCKET_FORCE_PATH_STYLE` | path-style일 때만 `true` |

값을 이 표에 채우지 않는다. 칸의 의미는 [Railway Storage Buckets 연결](railway-bucket-setup.md) 3장과 같다.

## 7. 무통장 입금 계좌

은행 이름, 계좌번호, 예금주는 이 문서에 적지 않는다. 대표가 승인한 입금계좌 자료를 기준으로 Vercel의 Production에 입력하고, 화면에서 대조한다. 문서, 채팅, Git 커밋, 메신저로 옮기지 않는다.

서버는 `lib/payments/bank-account.ts`가 Production 변수 세 개를 읽는다. 하나라도 없거나 형식이 아니면 화면은 "[입금 계좌 준비 중]"이다. 계좌번호는 숫자와 하이픈만 허용하고, 숫자만 세면 8~20자다. 은행 이름과 예금주는 비어 있으면 안 된다.

메뉴 이름은 2026-12-07에 연 [Managing environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)와 [Managing Deployments](https://vercel.com/docs/deployments/managing-deployments)의 Redeploy a project를 따른다. 환경변수를 저장해도 이미 나간 배포는 새 값을 읽지 않는다. 같은 커밋을 다시 배포해야 한다.

1. Vercel에서 엠지미디어 회사 팀의 프로젝트 `jjokjipge-webapp`을 연다.
2. 사이드바 **Environment Variables**에서 환경을 Production으로 거르고, 아래 세 이름이 있는지 확인한다. 값은 열거나 복사하지 않는다.
   - `BANK_TRANSFER_BANK_NAME`
   - `BANK_TRANSFER_ACCOUNT_NUMBER`
   - `BANK_TRANSFER_ACCOUNT_HOLDER`
3. 없거나 바꿔야 하면 그 화면에서 이름을 적고, 값은 대표가 승인한 입금계좌 자료를 기준으로 Production에 입력한다. 적용 환경은 Production이다. **Save**를 누른다. 있는 값을 고치거나 빼려면 이름 오른쪽 점 세 개에서 수정하거나 삭제한다.
4. 같은 SHA를 다시 배포한다. 새 커밋을 `main`에 올리지 않는다. 사이드바 **Deployments**에서 지금 https://angelsaju.com 에 연결된 Production 배포를 고른다. 그 커밋 SHA를 적는다. 줄의 **⋮**에서 **Redeploy**를 고른다. **Redeploy to Production** 창에서 기존 Build Cache 사용 여부를 선택한 뒤 **Redeploy**를 누른다. 4장의 Instant Rollback은 그 배포를 새로 빌드하지 않으므로 계좌를 반영할 때 쓰지 않는다.
5. 새 배포의 상태가 Ready인지 본다. 커밋 SHA가 4번에서 적은 값과 같은지 본다. 그 배포에 angelsaju.com과 www.angelsaju.com이 연결됐는지 보고, 두 주소가 브라우저에서 열리는지 확인한다.
6. 입금 대기 화면만 아래 순서로 본다. 은행, 계좌번호, "예금주:"가 대표가 승인한 입금계좌 자료와 같은지 화면에서만 대조한다. 번호를 적지 않는다. 연결되지 않았으면 "[입금 계좌 준비 중]"이다.
   - 전화상담 예약을 마친 직후 "예약이 접수되었어요"의 입금 안내.
   - 입금 대기 예약은 예약번호와 이메일로 `/booking/lookup`에서 연 입금 안내를 확인한다.
   - 천사샵 주문을 마친 직후 "주문이 접수되었어요"의 입금 안내. 주문 상태가 입금 대기일 때만 계좌가 붙는다.
   - 그 주문을 한 회원의 `/mypage/orders/` 뒤 주문번호. 제목은 "주문 상세"다. 상태가 입금 대기일 때만 입금 안내에 계좌가 나온다.
7. 이미 완료된 예약과 이미 취소된 주문은 검수에 쓰지 않는다. 완료 예약 `R-20261126-0001`과 취소 주문 `O-20261126-0001`도 쓰지 않는다. 그 화면에는 계좌가 붙지 않는다. 비회원 주문 조회 `/shop/order/lookup`에도 계좌를 붙이지 않으므로 이 순서에 넣지 않는다. 검수로 새로 접수한 예약과 주문은 확인이 끝나면 관리자 화면에서 취소한다. 취소한 뒤의 화면은 검수에 다시 쓰지 않는다.
8. 화면에 나온 계좌가 대표가 승인한 입금계좌 자료와 다르거나, 세 값을 넣었는데도 "[입금 계좌 준비 중]"이면 Production 변수를 수정하거나 제거한 뒤 4번과 같이 같은 SHA를 다시 배포한다. 제거한 뒤에는 네 화면이 "[입금 계좌 준비 중]"인지 본다. Ready와 도메인을 다시 확인한다. 잘못된 계좌가 보이는 동안 다른 번호를 안내하지 않는다. [관리자 사용 설명서](admin-guide.md)의 하지 말아야 할 것과 같다.

## 공식 문서로 확인한 항목

2026-12-02에 아래 페이지를 열고 메뉴 이름과 무료 플랜 백업·한도를 확인했다. 환경변수와 같은 SHA 재배포는 2026-12-07에 확인했다.

| 항목 | 확인한 내용 | 링크 |
| --- | --- | --- |
| 배포 되돌리기 | 개요의 Instant Rollback, Choose another deployment, Continue, Confirm Rollback. Deployments의 ⋮ → Instant Rollback. 롤백 뒤 Manage → Confirm | https://vercel.com/docs/instant-rollback |
| 환경변수 | 사이드바 Environment Variables. 이름, 값, 환경, Save. 점 세 개로 수정·삭제. 저장만으로는 이전 배포에 반영되지 않음 | https://vercel.com/docs/environment-variables/managing-environment-variables |
| 같은 배포 재배포 | Deployments의 ⋮ → Redeploy. Redeploy to Production 창에서 기존 Build Cache 여부를 정한 뒤 Redeploy. 환경변수를 바꾼 때도 재배포 | https://vercel.com/docs/deployments/managing-deployments |
| 미리보기 승격 | Deployments의 ⋮ → Promote to Production. Instant Rollback과 다른 메뉴 | https://vercel.com/docs/deployments/promoting-a-deployment |
| 네임서버 | `ns1.vercel-dns.com`, `ns2.vercel-dns.com`. 팀 사이드바 Domains | https://vercel.com/docs/domains/working-with-nameservers |
| cron 기록 | Schedules → Cron Jobs → View Logs | https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs |
| 함수 오류 로그 | 프로젝트 사이드바 Logs | https://vercel.com/docs/logs/runtime |
| 무료 플랜 자동 백업 | 없음. 수동은 Supabase CLI | https://supabase.com/kb/faqs/platform/free-plan-backups |
| 백업 문서 | 매일 백업은 Pro 이상. 무료는 `db dump`로 오프사이트 보관 | https://supabase.com/docs/guides/platform/backups |
| 수동 덤프 절차 | CLI와 Docker, Connect의 연결 문자열, `supabase db dump` 세 번 | https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore |
| DB 500MB, 이그레스 5GB | 무료 플랜 포함량. Automatic backups는 Free에 없음 | https://supabase.com/pricing |
| DB 크기 화면 | Database Reports의 Database size | https://supabase.com/docs/guides/platform/database-size |
| 이그레스 화면 | 조직 Usage | https://supabase.com/docs/guides/platform/manage-your-usage/egress |
| 인증 메일 | Authentication 설정의 custom SMTP. 기본 SMTP는 팀 멤버에게만, 시간당 2통 | https://supabase.com/docs/guides/auth/auth-smtp |
| Resend 실패 메일 | Emails의 상태 failed, bounced. Logs의 Errors | https://resend.com/docs/dashboard/emails/manage-emails |
| Resend API 로그 | 대시보드 Logs | https://resend.com/docs/dashboard/logs/introduction |

## 자리표시

저장소에 없어 비워 둔 칸이다.

- `[Resend 로그인 계정]`
- `[Railway 로그인 계정]`
- `[Railway 프로젝트]`
- 엠지미디어 운영 담당 `[이름]` `[연락처]`
- 쪽집게천사 대표 `[이름]` `[연락처]`
- 쪽집게천사 매장 담당 `[이름]` `[연락처]`
- 개인정보 보호책임자 `[이름]` `[연락처]`
