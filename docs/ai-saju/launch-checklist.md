# AI 사주 공개 준비·검수 절차

2027-01-01에 결과지와 대화 챗봇을 함께 공개할 수 있도록 준비한다. 이전 계획은 2026-12-31 결과지 가오픈, 2027-01-31 대화 공식 오픈이었다. 기존 검수 절차의 기준 코드는 `main` `37e4ea7cf402dc0bb21b32d3d679414c5551046b`다. 화면·서버에서 확인한 사실만 적고, 확인하지 못한 것은 `[확인 필요]`다. 환경변수 값, API 키, 계약 금액, 개인 연락처는 적지 않는다.

2026-12-09 갱신 — 시작 시점 `origin/main` `f092d1743978e15f42313bf37128b26085d31697` 기준으로 상품·상담사·질문권·고지와 12/30·1/1 절차를 정리했다.

가오픈 검수(계약서 제10조 ①)는 여섯 단계가 동작하는 것이다. 상품 선택 → 정보 입력 → 사주·오행 무료 미리보기 → 테스트 결제(NHN KCP, `KCP_ENV=test`, 실제 청구 없음) → 결과지 생성 → 이름·연락처로 다시 보기. 적중 여부와 매출은 검수 기준이 아니다.

공개 스위치를 전환하기 전에 KCP 테스트 결제와 결과지·대화 답변을 검수하고, 아래 방침·약관 고지 절차를 확인한다. 기존 검수 주문은 운영에서만 만들기로 했다. 미리보기도 운영과 같은 데이터베이스를 쓰므로, 고객에게 공개되기 전에 주문 검수를 진행할 환경과 방법을 먼저 정한다. 검수를 끝내지 못하면 공개를 보류한다. 공개 뒤에는 `https://angelsaju.com`에서 화면을 다시 확인한다.

Vercel 미리보기는 Vercel 로그인이 필요하고 운영 DB를 쓴다(12/9 확인 기록 및 `AGENTS.md` 12절). 화면만 볼 때는 대화 전송과 주문·결제를 하지 않는다.

AI 사주가 닫혀 있으면 `/ai-saju`에 "AI 사주는 준비 중이에요"가 보인다. 결과지만 열려 있으면 `/ai-saju/chat`에 "대화 · 준비 중"이 보이고, `/ai-saju/chat/mago` 같은 대화방 주소는 그 안내로 돌아간다. 대화방과 질문 전송은 두 스위치가 모두 `1`일 때만 열린다 (`lib/ai-saju/feature.ts`, `app/(site)/ai-saju/chat/page.tsx`).

## 2026-12-09 상품·상담사 기준

운영 관리자 `/admin/saju-products`와 운영 DB `saju_products`의 12/9 확인 기록이다.

| 상품 키 | 관리자 상품명 | 화면 상품명 | 판매가 | 정가 | 12/9 상태 |
| --- | --- | --- | --- | --- | --- |
| `newyear` | 신년운세 | 2027년 신년운세 | 19,900원 | 없음 | 노출 |
| `love-marriage` | 연애·결혼 사주 | 연애·결혼 사주 | 39,800원 | 79,000원 | 노출 |
| `traditional-saju` | 정통 종합사주 | 정통 종합사주 | 29,900원 | 없음 | 숨김. 12/9 오후 테스트 결제 전에 관리자 화면에서 노출로 전환 예정 |

운영 AI 사주 공개 스위치(`AI_SAJU_ENABLED`)가 꺼져 있어 정통 종합사주를 노출로 바꿔도 손님에게는 준비 중 화면이 보인다.

최종 이름과 분야는 `components/ai-saju/shell/characters.ts`와 `components/ai-saju/characters/intro-only-characters.ts` 기준이다.

| 대화방 키 | 이름 | 분야 |
| --- | --- | --- |
| `mago` | 마고할머니 | 인생총운, 신년운세, 가족운 |
| `cheongnam` | 청남보살 | 종합사주, 타로, 궁합, 사업운, 인생상담 |
| `dosa` | 쪽집게도사 | 정통사주, 사업운, 재물운, 직업운, 문서운 |
| `todak` | 토닥이(마음천사) | 마음 위로, 인간관계, 직장 고민, 일상 타로 |
| `dasibom` | 다시봄(재회천사) | 연애, 이별, 재회, 짝사랑, 속마음 |
| `seonnyeo` | 선녀보살 | 연애, 궁합, 재회. 기존 연애·결혼 사주와 대화 유지 |

- 관리자 "AI 상담사 이름" 메뉴는 [반영 대기]. 기준 main에는 이름 저장 표 마이그레이션이 있고 메뉴는 `origin/feat/admin-saju-character-names`의 `cdccc6e`에 있다.
- 천사샵 타로 상품 3개는 배송 없이 무통장입금으로 결제한다. 입금 확인 후 영업일 2일 안에 상담사가 문자로 결과를 안내한다. 처리방침·환불 방침 반영과 상품 등록은 [진행 중]이다.

## 대화 탭 방침 사전 안내

개인정보 처리방침·이용약관·민원·환불 처리방침 v1.2의 문서상 시행일은 2027-01-01이다. 종전 v1.1의 적용일은 2026-12-31이다. 필요한 고지와 예고 기간을 충족한 뒤 공개 여부를 결정한다.

개인정보 처리방침 제13항과 이용약관 제3조 제3항은 일반 변경은 7일 전부터, 불리한 변경은 30일 전부터 게시하도록 정한다. 이용약관은 불리한 변경에 대해 회원 이메일 별도 안내도 정한다. 시행일 2027-01-01 기준 7일 전은 2026-12-25, 30일 전은 2026-12-02다. 12/9 공지와 회원 이메일 미발송 상태에서 불리한 변경에 해당하면 1/1 공개를 보류한다. 12/30에 변경 유형과 고지 충족 여부를 확인한다.

안내가 나가는 자리는 세 곳이고, 각각 따로 확인한다.

- 처리방침 화면: `/privacy`. 처리방침 제13항의 게시 자리다. 시행일과 바뀐 내용을 이 화면에 둔다.
- 공지사항: `/notices`. 이용약관 제3조 제3항의 서비스 공지 자리다. 적용일과 개정 사유를 공지에 둔다.
- 회원 이메일: 이용약관 제3조 제3항의 별도 안내다. 등록된 이메일이 있는 회원에게 보낸다. 처리방침 제13항에는 이메일 안내 문장이 없다.

민원·환불 처리방침에는 변경 게시 기간을 정한 조항이 없다.

문안·게시·발송 상태는 다음과 같다.

- 문서 게시: 운영 개인정보 처리방침·이용약관·민원·환불 처리방침에 v1.2(시행 2027-01-01)를 게시했다. 원문과 점검 주소는 1절에 있다.
- 개정 공지: 12/9 확인 기록상 2026-12-09 09:50(한국 시간)에 게시했다. [개정 공지](https://angelsaju.com/notices/d0283d51-5e25-434e-a64d-6ae26ebd2fc4)
- 회원 이메일: 12/9 확인 기록상 미발송이다.

## 2026-12-07 확인

2026-12-07에 아래 다섯 가지만 확인했다. 이 절에 없는 항목은 `[확인 필요]`다. 환경변수 값과 삭제 건수는 적지 않는다.

1. 결과지 열람용 환경변수 1개(`SAJU_ACCESS_SECRET`)는 Production과 Preview에 등록되어 있다. 값, 길이(32자 이상인지), 결과지 다시 보기 동작은 확인하지 않았다.
2. 운영 관리자 AI 사용량(`/admin/ai-usage`) 화면의 월 한도는 $10.00이다. Vercel의 `AI_MONTHLY_LIMIT_USD` 칸, OpenAI 잔액, 키 월 지출 한도는 보지 않았다.
3. 운영 정기 파기는 2026-12-07 04:00:26 KST 성공 로그를 확인했다. 삭제 건수는 적지 않는다.
4. 운영 배포 `5d0b5db4f2efee9f1a6891cea99326945f66c3cb`(`5d0b5db`)는 Ready다. 미리보기에서 쿼리 없는 결제 복귀 화면(`/ai-saju/pay/return`)의 공통 헤더가 숨는 것까지 확인했다. 실제 주문을 거치는 3절 여섯 단계 검수는 하지 않았다.
5. 2026-12-07 기록: 그날 확인한 결제 환경변수는 포트원 4개였다. 2026-12-18 코드에는 포트원 SDK·웹훅·환경 변수 이름이 없다. 사용자가 2026-12-18에 Vercel에서 `NEXT_PUBLIC_PORTONE_STORE_ID`, `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET`, `PORTONE_WEBHOOK_SECRET`을 삭제했다. 2026-12-18 기준 운영(Production)에 KCP 환경 변수가 없다. 1번 터미널이 운영 화면에 카드 선택이 없는 것을 확인했다.

## 1. 공개 전 확인

값은 적지 않는다. 칸이 있는지만 보고, 키 문자열은 복사하지 않는다. 아래 "2026-12-04 기록"은 `docs/ai-saju/operations.md` 3절이고, 그 열은 2026-12-04 기록 그대로다. 2026-12-07에 다시 본 것은 위의 "2026-12-07 확인"뿐이다. 거기서 확인하지 않은 칸은 여전히 `[확인 필요]`다.

공개 결정 전까지 Production의 두 스위치를 끈 상태로 둔다. 12/30 사전 점검에서는 아래 항목을 확인한다. 운영 스위치 전환은 2절을 따른다.

| 이름                                   | 12/30에 볼 것                                                                                                           | 2026-12-04 기록                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `AI_SAJU_ENABLED`                      | Production은 비어 있음. Preview는 `1`                                                                                   | Production 비움. Preview `1`               |
| `AI_SAJU_CHAT_ENABLED`                 | Production·Preview 모두 비움. 결과지 스위치도 `1`일 때만 대화가 켜짐. 빈 값·`0`·`true`는 꺼짐                            | 이 변수는 2026-12-04에 없었음              |
| `SAJU_ACCESS_SECRET`                   | Production·Preview 모두 32자 이상인 값이 있음. 없거나 짧으면 결과지 열람 쿠키를 주지 않아 6단계 다시 보기가 막힌다      | Preview는 넣음. Production은 `[확인 필요]` |
| `AI_PROVIDER`                          | Production·Preview 모두 `mock`이거나 비어 있음(비면 코드 기본 `mock`). `openai`로 바꾸기 전에 아래 크레딧 확인을 끝낸다 | Production 비움. Preview `mock`            |
| `OPENAI_API_KEY`                       | Production·Preview 모두 칸이 있음. `AI_PROVIDER=openai`일 때 필요                                                       | 둘 다 넣음                                 |
| `OPENAI_MODEL`                         | Production·Preview 모두 칸이 있음                                                                                       | 둘 다 `gpt-6.2-sol`                        |
| `AI_TIMEOUT_MS`                        | 칸 유무만 기록                                                                                                          | `[확인 필요]`                              |
| `GEMINI_API_KEY`                       | 칸 유무만 기록. 가오픈 제공자로 쓰지 않는다                                                                             | `[확인 필요]`                              |
| `GEMINI_MODEL`                         | 칸 유무만 기록                                                                                                          | `[확인 필요]`                              |
| `GEMINI_THINKING_LEVEL`                | 칸 유무만 기록                                                                                                          | `[확인 필요]`                              |
| `AI_MONTHLY_LIMIT_USD`                 | 칸 유무만 기록. 비면 코드 기본 50. OpenAI 키 월 한도와 별개다                                                           | `[확인 필요]`                              |
| `KCP_ENV`                              | `test` 또는 `live`. 그 밖이면 카드 선택이 없고 무통장만 보임. 2026-12-18 운영(Production)에 KCP 환경 변수가 없음. 1번 터미널이 운영 화면에 카드 선택이 없는 것을 확인함 | 2026-12-04에는 없었음                      |
| `KCP_SITE_CD`                          | 칸이 있음. 값은 적지 않음. 코드에 테스트 사이트코드는 없음                                                              | 2026-12-04에는 없었음                      |
| `KCP_CERT_INFO`                        | 서비스 인증서 칸이 있음. 값은 적지 않음. 테스트 인증서 수령처는 `[확인 필요]`                                           | 2026-12-04에는 없었음                      |
| `KCP_PRIVATE_KEY`                      | 개인키 칸이 있음. 값은 적지 않음. 테스트 개인키 수령처는 `[확인 필요]`                                                  | 2026-12-04에는 없었음                      |
| `KCP_PRIVATE_KEY_PASSWORD`             | 개인키 비밀번호 칸이 있음. 값은 적지 않음                                                                               | 2026-12-04에는 없었음                      |
| `CRON_SECRET`                          | Production에 칸이 있음. 6단계와는 별개이고, 매일 파기 cron과 매시 45분 카드 대기 취소 cron이 401이 되지 않게 하는 값이다 | `[확인 필요]`                              |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production·Preview 모두 칸이 있음                                                                                       | `[확인 필요]`                              |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production·Preview 모두 칸이 있음                                                                                       | `[확인 필요]`                              |
| `SUPABASE_SECRET_KEY`                  | Production·Preview 모두 칸이 있음. 서버만 읽는다                                                                        | `[확인 필요]`                              |

`SAJU_ACCESS_SECRET` 행의 2026-12-04 기록은 그날 기준이다. Production 등록은 2026-12-07에 확인했고, 값·길이·다시 보기는 아직 `[확인 필요]`다.

근거: `lib/ai-saju/feature.ts`, `lib/ai-saju/access.ts`, `lib/ai/index.ts`, `lib/ai-saju/usage-log.ts`, `lib/payments/kcp.ts`, `app/api/kcp/return/route.ts`, `app/api/cron/saju-retention/route.ts`, `lib/supabase/admin.ts`, `docs/ai-saju/operations.md`

### KCP 테스트 환경

새 카드 결제는 NHN KCP 직접 연동이다. 2026-12-18부터 결과지·상담권에 더해 천사샵과 전화상담 예약도 같은 복귀를 쓴다. 개발 기준은 LITE PAY이고, 계약 방식이 표준결제로 정해지면 결제창을 여는 부분만 바뀐다. 포트원 SDK와 `POST /api/portone/webhook`은 코드에 없다. 옛 `portone_test` 주문은 표시만 남는다. 웹훅은 없다. 값은 적지 않는다.

1. `KCP_ENV`는 `test` 또는 `live`다. 그 밖이면 손님에게 카드 선택이 나오지 않고 무통장만 보인다. 2026-12-18 기준 운영(Production)에 KCP 환경 변수가 없다. 1번 터미널이 운영 화면에 카드 선택이 없는 것을 확인했다.
2. `KCP_ENV=test`이면 서버는 `https://stg-spl.kcp.co.kr`이다. 테스트 인증서·개인키를 받는 곳과 테스트 사이트코드는 `[확인 필요]`다.
3. 운영 전환은 계약 후 받은 사이트코드·인증서·개인키로 환경 변수를 바꾸고 `KCP_ENV=live`로 둔다.

상점 주문번호 접두어는 결과지 `r`, 상담권 `c`, 천사샵 `s`, 예약 `b`다. 흐름은 주문 만들기 → `startSajuKcpCheckout`, `startSajuChatKcpCheckout`, `startShopKcpCheckout`, `startBookingKcpCheckout` → KCP 결제창 → `POST /api/kcp/return` → 승인·금액 대조·저장이다. 복귀 화면은 `/ai-saju/pay/return`, `/ai-saju/chat/pay/return`, `/shop/order/pay/return`, `/booking/pay/return`이다. 결제 시작 쿠키는 `shop_kcp_checkout`, `booking_kcp_checkout`이다. 예약 카드 대기는 20분이다. 금액이 다르거나 저장에 실패하면 자동 전액 취소한다 (`docs/ai-saju/operations.md` 6절).

관리자 환불은 상담권 전액·부분, 천사샵 전액만(부분 환불은 선점 칸이 없어 보류), 예약 전액·부분이다. 결과지 카드 환불은 `origin/feat/saju-order-kcp-refund` `b1ca09c`에서 관리자 "카드 결제 전액 취소"가 KCP 전액 취소 뒤 `refunded`로 저장한다. 부분 환불은 없다. 방침은 열람 전 전액 환불만이다. 카드 주문에는 상태만 바꾸는 "환불 완료 표시"를 쓰지 않는다. 이 동작은 그 브랜치가 `main`에 들어갈 때 함께 들어간다. `/admin/kcp-check`는 거래번호가 없고 승인 시작이 10분 지난 대기와, 승인 시작이 최근 7일인 취소를 보여 준다.

### OpenAI 크레딧·한도

`AI_PROVIDER`를 `openai`로 바꾸려면 먼저 잔액을 본다. 계정은 회사 OpenAI 프로젝트 `angelsaju`, 키 이름은 `angelsaju-vercel`이다.

- 선불 크레딧: Settings → Billing. 잔액이 있는지만 보고 금액은 적지 않는다. 자동 충전은 끄는 쪽을 유지한다.
- 키 월 지출 한도: 같은 프로젝트의 API keys에서 `angelsaju-vercel`의 월 지출 한도. 금액은 적지 않는다.
- 사이트 안 한도 `AI_MONTHLY_LIMIT_USD`(비면 50)와 위 키 한도는 별개다. 사이트 한도는 관리자 `/admin/ai-usage`에서 본다.

OpenAI 선불 잔액과 키 월 지출 한도의 숫자는 이 저장소에 없으므로 `[확인 필요]`다. 12/30에 콘솔에서 확인한다. 잔액이 없으면 `mock`으로 기능 점검을 이어가고, 공개용 AI 답변 검수가 끝날 때까지 공개를 보류한다 (`docs/ai-saju/operations.md` 5절, `lib/ai/index.ts`). 사이트 안 월 한도는 2026-12-07 운영 `/admin/ai-usage`에서 $10.00으로 보였다. 같은 날 Vercel의 `AI_MONTHLY_LIMIT_USD` 칸은 열지 않았다.

12/30 점검 때 OpenAI 프로젝트 angelsaju의 데이터 공유(학습 제공) 설정이 꺼져 있는지 확인한다.

### 매일 파기 cron

Vercel → Settings → Cron Jobs에서 `/api/cron/saju-retention`을 연다. 일정은 `vercel.json`의 `0 19 * * *`(한국 시간 04:00)이다. 성공 로그 이름은 `saju_retention_purge`이고, 0 이상 정수 8개(`lookup_attempts_deleted`, `unpaid_orders_deleted`, `personal_purged`, `old_orders_deleted`, `chat_threads_deleted`, `unpaid_passes_deleted`, `old_passes_deleted`, `free_attempts_deleted`)가 있다.

`free_attempts_deleted`는 기록을 만든 지 24시간이 지난 무료 대화 시도 삭제 건수다. 상담권 주문도 미결제면 생성 후 30일, 결제됐으면 결제 후 5년이 지나면 정리한다. 상담권 주문 삭제 건수는 별도 로그 항목으로 집계하지 않는다.

이 주소로 직접 호출하지 않는다. 운영 데이터베이스의 개인정보를 지운다. 2026-12-07 04:00:26 KST 운영 실행의 성공 로그는 확인했다. 삭제 건수는 적지 않는다. 12/30에는 그때의 최근 실행을 다시 본다 (`vercel.json`, `app/api/cron/saju-retention/route.ts`, `docs/ai-saju/operations.md` 10절).

### 카드 대기 취소 cron

결과지·상담권에서 결제창을 닫고 돌아온 대기 주문은 실패 화면에서 취소하지 않는다. 매시 45분 cron이 1시간 뒤에 취소한다. `vercel.json`의 `45 * * * *`가 `GET /api/cron/expire-kcp-pending`을 부른다. 매시 45분이다. DB 함수 `expire_saju_kcp_pending_orders`, `expire_saju_chat_kcp_pending_orders`, `expire_shop_kcp_pending_orders`가 결과지·상담권·천사샵 카드 대기를 만든 지 1시간 뒤에 취소한다. 승인 시작이 있거나 거래번호가 있는 건은 두지 않는다. 예약 카드 대기 20분은 이 cron이 취소하지 않는다. 운영 실행 로그는 `[확인 필요]`다 (`app/api/cron/expire-kcp-pending/route.ts`, `supabase/migrations/20261218230000_kcp_pending_expiry.sql`).

### 법적 문서 v1.2

- 통신판매업 신고번호 [진행 중]. 화면 표시를 "신고 준비 중"으로 바꾸는 중이다. 1/1 판매 시작 전에 통신판매업 신고를 완료하고 화면에 신고번호를 반영한다. [전자상거래법 제12조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1027063205)

12/31에 운영의 세 주소를 다시 연다. 첫머리에 `버전 1.3`와 `시행일 2026년 12월 31일`이 있어야 한다. `{{`가 남아 있으면 안 된다.

| 주소                                  | 원문                                |
| ------------------------------------- | ----------------------------------- |
| `https://angelsaju.com/privacy`       | `content/legal/privacy-policy.md`   |
| `https://angelsaju.com/terms`         | `content/legal/terms-of-service.md` |
| `https://angelsaju.com/refund-policy` | `content/legal/refund-policy.md`    |

화면은 `app/(site)/privacy/page.tsx`, `app/(site)/terms/page.tsx`, `app/(site)/refund-policy/page.tsx`가 그 원문을 보여 준다. 개정 공지와 회원 이메일 상태는 위의 방침 사전 안내를 따른다.

### 관리자 화면

관리자로 로그인해 세 메뉴가 열리는지만 본다. 손님 조회 버튼은 누르지 않는다. `/ai-saju/me`의 다시 보기는 실패 기록을 운영 DB에 넣는다 (`lib/ai-saju/lookup-actions.ts`).

| 메뉴         | 주소                 | 보이면 통과                                                                             |
| ------------ | -------------------- | --------------------------------------------------------------------------------------- |
| AI 사주 주문 | `/admin/saju-orders` | 주문 목록                                                                               |
| AI 사용량    | `/admin/ai-usage`    | 제목 "AI 사용량"                                                                        |
| AI 대화      | `/admin/saju-chat`   | "대화 내용과 개별 대화방의 사주·생년월일은 보여 주지 않습니다." 목록이 비어 있어도 통과 |

근거: `components/admin/menu-tabs.tsx`, `app/admin/(panel)/saju-orders/page.tsx`, `app/admin/(panel)/ai-usage/page.tsx`, `components/admin/ai-usage-view.tsx`, `app/admin/(panel)/saju-chat/page.tsx`

## 2. 공개 결정 뒤 운영 전환 순서

1. 3절의 KCP 테스트 결제와 결과지·대화 답변 검수 결과, 방침·약관 고지 판단과 필요한 고지 이행 여부를 확인한다. 공개가 승인된 뒤 Vercel Production의 `AI_SAJU_ENABLED`와 `AI_SAJU_CHAT_ENABLED`를 모두 `1`로 바꾼다. 두 값이 정확히 `1`일 때만 대화방이 열린다 (`lib/ai-saju/feature.ts`).
2. 1절에서 크레딧과 키 월 한도를 확인하고, 검수에서 통과한 공개용 AI 제공자 설정을 적용한다 (`lib/ai/index.ts`, `docs/ai-saju/operations.md` 5절).
3. 그 Production 배포를 빌드 캐시 없이 다시 배포한다. `NEXT_PUBLIC_` 값은 빌드에 들어가므로 캐시가 있으면 결제창 설정이 빠질 수 있다 (`docs/ai-saju/operations.md` 3절).
4. `https://angelsaju.com/ai-saju`의 제목 "내 사주, 무료로 먼저 보기"와 `/ai-saju/chat`의 제목 "대화", 버튼 "대화하기"를 확인한다. `/ai-saju/chat/mago`, `/ai-saju/chat/seonnyeo`, `/ai-saju/chat/todak`, `/ai-saju/chat/cheongnam`, `/ai-saju/chat/dosa`, `/ai-saju/chat/dasibom`에서 대화방이 열리는지 확인한다. "AI 사주는 준비 중이에요"나 "대화 · 준비 중"이 보이면 해당 스위치가 적용된 배포인지 확인한다.
5. 1/1에 운영 관리자 `/admin/saju-products`에서 세 상품(신년운세·연애·결혼 사주·정통 종합사주)의 노출 상태를 확인한다. 손님 창에서 `/ai-saju`를 다시 열어 세 카드의 이름·가격·시작 주소를 확인한다 (`app/admin/(panel)/saju-products/editor.tsx`, `docs/ai-saju/operations.md` 4절).
6. `https://angelsaju.com/sitemap.xml`을 연다. 켜면 sitemap.xml에 `/ai-saju`가 들어간다(하위 주소는 넣지 않음). `/ai-saju`가 있는지 본다 (`lib/sitemap/entries.ts`, `app/sitemap.ts`).

## 3. 공개 전 결과지·대화 검수

**검수 이력**

- 2026-12-04 미리보기: 포트원 테스트 결제 1건이 결과지 생성과 다시 보기까지 통과했다. 그 결제는 옛 기록이다. 새 검수 결제는 KCP다.
- 2026-12-07 배포 확인: 운영 배포 `5d0b5db`가 Ready였고, 미리보기에서 쿼리 없는 결제 복귀 화면의 공통 헤더가 숨는 것을 확인했다.
- 2026-12-08 로컬 모형: 360px에서 신년 종합운과 연애·결혼 사주 모두 결제 완료 모형 주문으로 결과지를 생성하고 새 브라우저 세션에서 다시 열었다. 재조회 후에도 결과지는 상품별 1건이었다.
- 기존 2026-12-31 운영 검수 항목(`https://angelsaju.com`): 아래 6단계 검수는 **확인 대기**다.

검수 이력 근거는 상위 프로젝트 폴더의 `_인수자료/인수인계_20261207.md`다.

12/30에 세 상품을 각각 한 번 검수한다. 손님 이름·연락처·생년월일은 쓰지 않는다. 이름은 `[테스트]`로 시작한다. 이름은 30자까지다 (`lib/ai-saju/order-rules.ts`).

| 상품           | 주소                           | 이름           | 캐릭터                | 결과지 큰 제목                 |
| -------------- | ------------------------------ | -------------- | --------------------- | ------------------------------ |
| 2027년 신년운세 | `/ai-saju/start/newyear`       | `[테스트]신년` | 마고할머니, 배지 "AI" | `[테스트]신년님의 2027년` |
| 연애·결혼 사주 | `/ai-saju/start/love-marriage` | `[테스트]연애` | 선녀보살, 배지 "AI"   | `[테스트]연애님의 애정·결혼운` |
| 정통 종합사주 | `/ai-saju/start/traditional-saju` | `[테스트]정통` | 쪽집게도사, 배지 "AI" | `[테스트]정통님의 정통 종합사주` |

신년 결과지 배지와 생성 상태에 표시되는 상품명 "2027년 신년운세"는 main `8eff17f9456a561c39df2520f5df97ea30944791`에 반영됐다. 큰 제목은 "…님의 2027년"을 유지한다. 12/30과 1/1의 신년 대상 해는 모두 2027이다 (`lib/ai-saju/order-data.ts`의 `targetYearFor`).

세 상품의 공통 입력은 양력 1990년 5월 13일, 태어난 시간 모름, 성별은 여성 또는 남성 중 하나다. "(필수) 개인정보 수집·이용 동의"를 켠다. 휴대폰은 `010`으로 시작하는 11자리다. 실제 손님 번호는 쓰지 않는다. 상품마다 번호를 다르게 하면 다시 보기가 1건으로 바로 열린다 (`lib/ai-saju/order-rules.ts`, `components/ai-saju/start/input-step.tsx`).

테스트 결제창에 넣을 카드 번호는 이 저장소에 없다. 실제 카드를 넣지 않고, KCP 테스트 창의 안내를 따른다. 그 번호와 테스트 사이트코드는 `[확인 필요]`다.

캡처는 로컬에만 둔다. 정통 종합사주의 단계별 파일은 상품 접두사를 `traditional-`로 쓴다. `screenshots/`는 커밋하지 않는다.

| 단계             | 할 일                                                                                                                                                       | 통과 기준                                                                                                                                                                                                                | 관리자 화면·DB                                                                                                                                          | 캡처                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1. 상품 선택     | `/ai-saju`에서 해당 상품 카드의 "무료 미리보기 시작"을 누른다                                                                                               | 홈 제목 "내 사주, 무료로 먼저 보기". 카드에 캐릭터 이름과 "AI" 배지. 시작 주소가 위 표와 같다                                                                                                                            | `/admin/saju-products` 배지가 "노출". 표 `saju_products.is_visible`이 참. 이 단계에서는 주문을 만들지 않는다                                            | `newyear-01-home.png`, `love-01-home.png`       |
| 2. 정보 입력     | 시작 화면 "1 정보 입력"에 위 가짜 값을 넣고 "무료 풀이 보기"를 누른다                                                                                       | 단계 표시 "1 정보 입력". 동의 문장 "(필수) 개인정보 수집·이용 동의"                                                                                                                                                      | 저장하지 않는다. `saju_orders`에 이 입력만으로 행이 생기면 실패                                                                                         | `newyear-02-input.png`, `love-02-input.png`     |
| 3. 무료 미리보기 | 나온 사주·오행을 본다. 결제 전에는 저장되지 않는다                                                                                                          | 제목 "내 사주 한눈에 보기", "사주 네 기둥", "오행", 캐릭터 이름과 "AI". 버튼 "결과지 · 테스트 결제로 이동"과 "실제 청구 없음"                                                                                            | 아직 `saju_orders` 행이 없다                                                                                                                            | `newyear-03-preview.png`, `love-03-preview.png` |
| 4. 테스트 결제   | "3 결제"에서 이름·휴대폰을 넣고 청약철회 확인을 켠 뒤 카드를 고른다. KCP 결제창을 끝낸다. 복귀 주소는 `/ai-saju/pay/return`이다 | `KCP_ENV=test`일 때 테스트 결제이며 실제 청구가 없다는 안내. 주문번호는 `A-`와 날짜 8자리. `KCP_ENV`가 없으면 카드가 없고 무통장만 보인다 | `/admin/saju-orders`에서 그 주문. 결제 상태 "완료"(`payment_status` `paid`), 결제 수단 `kcp_test`. 실제 청구 없음 | `newyear-04-pay.png`, `love-04-pay.png`         |
| 5. 결과지        | 결제 확인 뒤 결과지 화면이 열릴 때까지 본다. 만드는 중이면 "결과지를 만들고 있어요"가 잠깐 보일 수 있다. 적중 여부와 매출은 보지 않는다                     | 큰 제목이 위 표와 같다. 아래에 "본 결과는 참고용이며 전화상담을 대체하지 않습니다." `AI_PROVIDER`가 `mock`이면 본문에 `[mock]`이 있는 것이 정상이다. `openai`이면 `[mock]`이 없어야 하고, 문장 적중은 실패 사유가 아니다 | 주문 상세 `/admin/saju-orders/[id]`. 결과지 상태 "완료"(`report_status` `ready`). `saju_reports` 1건. 제공·모델은 `mock` 또는 `openai`와 `OPENAI_MODEL` | `newyear-05-report.png`, `love-05-report.png`   |
| 6. 다시 보기     | 시크릿 창에서 `/ai-saju/me`를 연다. 방금 넣은 이름과 휴대폰을 넣고 "결과지 찾기"를 누른다                                                                   | 제목 "결과지 다시 보기". 1건이면 목록 없이 그 결과지로 이동하고, 5단계와 같은 큰 제목이 보인다                                                                                                                           | 같은 주문. `payment_status` `paid`, `report_status` `ready`, `saju_reports` 1건. 이름만으로는 관리자 검색이 안 된다. 주문번호 또는 휴대폰으로 찾는다    | `newyear-06-lookup.png`, `love-06-lookup.png`   |

결과지가 3분 넘게 "결과지가 조금 늦어지고 있어요"이면 4절의 다시 만들기로 간다. 결제를 한 번 더 하지 않는다 (`components/ai-saju/report/report-status-text.ts`).

근거: `app/(site)/ai-saju/page.tsx`, `components/ai-saju/home/product-card.tsx`, `components/ai-saju/shell/ai-badge.tsx`, `components/ai-saju/start/start-flow.tsx`, `components/ai-saju/start/input-step.tsx`, `components/ai-saju/start/preview-step.tsx`, `components/ai-saju/start/pay-step.tsx`, `components/ai-saju/pay/payment-waiting.tsx`, `components/ai-saju/report/report-screen.tsx`, `components/ai-saju/me/lookup-form.tsx`, `lib/ai-saju/preview-actions.ts`, `lib/ai-saju/order-actions.ts`, `lib/ai/mock.ts`, `lib/admin/saju-order-rules.ts`, `app/admin/(panel)/saju-orders/[id]/page.tsx`, `docs/ai-saju/operations.md` 1절

### 공개용 AI 답변 확인

공개용 제공자로 세 결과지와 대화 답변을 확인한다. 대화방에 입장해 첫 무료 질문과 답변 표시를 확인한다. 일반 질문에는 맥락에 맞게 답하고, 특정 날짜 지정이나 건강·법률·투자 단정처럼 답변 범위를 벗어난 질문은 기준을 지키는지 본다. `operations.md` 8절의 평가 결과와 실제 화면 검수 결과를 기록한다. `mock` 통과는 기능 점검 이력으로 남긴다.

### 상담권 테스트 결제·질문 차감·복구

1. 테스트 회원으로 대화방에 로그인해 첫 무료 답을 받은 뒤 "상담권 9,900원"을 눌러 KCP 테스트 결제를 완료한다. 복귀 주소는 `/ai-saju/chat/pay/return`이다. 실제 청구 없이 상담권이 발급되고 남은 질문이 10개인지 확인한다.
2. 유료 질문 한 건을 보낸다. 답변이 표시되고 남은 질문이 9개인지 확인한다. 화면을 다시 열어 잔여 횟수가 유지되는지 본다.
3. 운영 DB를 쓰지 않는 검수 환경에서 차감 뒤 AI 응답이 실패하는 경우를 확인한다. 실패 표시 뒤 남은 질문이 9개로 복구되는지 보고, 정상 질문을 다시 보내 답변이 표시되면 8개인지 확인한다. 운영 설정을 바꿔 실패를 유도하지 않는다.

요청별 차감·복구는 main `afd608fb61e30403049fc4080ef1030054dc53e5`에 반영됐다. 근거는 `lib/ai-saju/chat/service.ts`, `tests/saju-chat-server.test.mjs`다. 실제 테스트 결제와 화면 검수 결과는 12/30에 기록한다. 12/30에 실패를 재현할 환경이 없으면 `node --test tests/saju-chat-server.test.mjs`로 서버 복구를 확인하고 화면 복구는 [확인 필요]로 기록한다.

## 4. 문제가 생기면 되돌리기

### 공개 화면을 즉시 가리기

Production의 `AI_SAJU_ENABLED`를 비우고 빌드 캐시 없이 다시 배포한다. 배포가 끝나면 `/ai-saju`는 "AI 사주는 준비 중이에요"로 돌아간다. 시작·결제 복귀·결과지·내 정보·대화 주소는 `/ai-saju`로 보낸다. 상품 노출(`is_visible`)은 그대로여도 준비 중 화면만 보인다 (`lib/ai-saju/feature.ts`, `components/ai-saju/coming-soon.tsx`, `app/(site)/ai-saju/page.tsx`).

### 결과지만 실패

결제는 `paid`로 남고 `report_status`만 `failed`일 수 있다. 손님 화면은 "결과지를 만들지 못했어요", "결제는 그대로 남아 있어요."다. 손님은 "다시 만들기 · 추가 결제 없음"을 누를 수 있다.

관리자는 그 주문 상세에서 결제 완료이고 상태가 실패이면 "결과지 다시 만들기"를 누른다. 상태가 대기(`none`)이면 "결과지 만들기"다. 이미 `saju_reports` 행이 있으면 새로 부르지 않고 `ready`로 맞춘다 (`components/ai-saju/report/report-status-text.ts`, `lib/admin/saju-order-rules.ts` `sajuReportButton`, `lib/admin/saju-order-actions.ts`).

### 결제는 됐는데 결과지가 안 될 때 고객 안내

환불 방침 v1.2 "AI 사주 결과지" 3항을 따른다. 결과지를 만들지 못했거나, 회사의 잘못으로 열 수 없거나, 안내한 목차와 다르게 만들어졌으면 추가 결제 없이 다시 만들거나 전액 환불한다. 어느 쪽인지는 고객이 고른다. 주문번호를 받아 관리자 주문에서 찾는다. 전화번호는 이 문서에 적지 않는다 (`content/legal/refund-policy.md`, `app/(site)/refund-policy/page.tsx`).

손님 화면에 이미 있는 문장은 "결제는 그대로 남아 있어요. 다시 만들거나 환불을 문의할 수 있어요."와 "문의할 때 주문번호를 알려 주시면 빨리 확인할 수 있어요."다 (`components/ai-saju/report/report-status-text.ts`).

### OpenAI 한도

두 가지를 구분한다.

- 사이트 월 한도(`AI_MONTHLY_LIMIT_USD`, 비면 50). 한도 이상이거나 사용량 조회가 실패하면 `report_status`는 `failed`이고 오류는 `limit_reached`다. 결제는 유지된다. 관리자 다시 만들기는 "이번 달 AI 사용 한도에 닿았어요. 한도를 확인해 주세요."를 보여 준다. `/admin/ai-usage`는 "이번 달 한도에 닿아 새 결과지를 만들지 않아요"를 보여 준다. 손님 다시 만들기는 문의 안내를 보여 준다. 그 문장에는 전화번호가 있으므로 여기 받아 적지 않는다 (`lib/ai-saju/report/generate.ts`, `lib/ai-saju/report-actions.ts`, `lib/admin/saju-order-rules.ts`, `components/admin/ai-usage-view.tsx`).
- OpenAI 선불 크레딧 소진 또는 키 월 지출 한도. 코드는 이것을 따로 구분하지 않고 제공자 오류로 본다. 호출을 두 번 한 뒤 `report_status`를 `failed`로 두고, 결제는 `paid`로 남긴다. 손님 화면은 위의 만들기 실패 문구다. OpenAI가 돌려주는 원문과 HTTP 상태 숫자는 이 저장소의 화면 문구에 없으므로 `[확인 필요]`다. 그때는 `mock`으로 되돌리거나 크레딧을 채운 뒤 관리자 "결과지 다시 만들기"를 누른다 (`lib/ai/openai.ts`, `lib/ai-saju/report/generate.ts`).

Gemini 무료 등급은 공개용 제공자로 쓰지 않는다. 손님 정보를 넣지 않는다 (`docs/ai-saju/operations.md` 5절, `AGENTS.md`).

## 5. 검수 뒤 정리

- `[테스트]신년`, `[테스트]연애`, `[테스트]정통` 주문은 지우지 않는다. 이름으로 구분한다. 결제 상태를 취소·환불로 바꾸지 않는다 (`lib/ai-saju/order-rules.ts`의 이름 규칙, 관리자 목록은 `app/admin/(panel)/saju-orders/page.tsx`).
- 테스트 결제는 실제 청구가 없다. `kcp_test`일 때 그 안내를 보여 준다 (`components/ai-saju/pay/payment-waiting.tsx`, `docs/ai-saju/operations.md` 6절).
- 검수를 통과한 뒤에도 공개를 유지할지는 대표님 지시에 따른다. 가리려면 4절대로 `AI_SAJU_ENABLED`를 비우고 다시 배포한다.
- 결제·AI 답변 검수와 방침·약관 고지 판단 결과를 기록한다. 새 시행일, 실제 게시·발송, 공개 승인 상태는 각각 확인된 근거가 생긴 뒤 기록한다. 공개 결정 전까지 운영 스위치는 꺼 둔다.
