# AI 사주 가오픈 점검·공개 절차

2026-12-31 가오픈 때 이 순서대로 확인한다. 기준 코드는 `main` `37e4ea7cf402dc0bb21b32d3d679414c5551046b`다. 화면·서버에서 확인한 사실만 적고, 코드와 이 저장소 문서에서 값을 확인하지 못한 것은 `[확인 필요]`다. 환경변수 값, API 키, 계약 금액, 개인 연락처는 적지 않는다.

가오픈 검수(계약서 제10조 ①)는 여섯 단계가 동작하는 것이다. 상품 선택 → 정보 입력 → 사주·오행 무료 미리보기 → 테스트 결제(포트원 테스트 모드, 실제 청구 없음) → 결과지 생성 → 이름·연락처로 다시 보기. 적중 여부와 매출은 검수 기준이 아니다.

검수는 공개한 뒤 `https://angelsaju.com`에서 한다. 미리보기도 운영과 같은 데이터베이스를 쓴다. 검수 주문은 운영에서만 만든다 (`docs/ai-saju/operations.md` 9절).

대화 탭은 가오픈 범위가 아니다. 공식 오픈은 2027-01-31이다. 대화 탭용 개인정보 처리방침·이용약관·환불 방침의 적용과 사전 안내는 아래 "대화 탭 방침 사전 안내"를 따른다. 12/31에는 `AI_SAJU_ENABLED`만 `1`로 두고 `AI_SAJU_CHAT_ENABLED`는 비운다. 그때 `/ai-saju/chat`에 "대화 · 1/31 열려요"가 보이고, `/ai-saju/chat/mago` 같은 상담사 대화방 주소는 그 안내로 돌아간다. 이 안내가 보인다고 가오픈 검수를 실패로 두지 않는다. 대화방과 질문 전송은 두 값이 모두 `1`일 때만 된다 (`lib/ai-saju/feature.ts`, `app/(site)/ai-saju/chat/page.tsx`).

## 대화 탭 방침 사전 안내

대화 탭용 개인정보 처리방침, 이용약관, 환불 방침은 2027-01-30까지 버전 1.1을 적용한다. 버전 1.2는 2027-01-31에 시행한다. 2026-12-31까지 처리방침 화면과 공지사항에 예고를 게시하고 회원 이메일 안내를 마치는 것을 목표로 한다.

일정은 현행 문서의 불리한 변경 예고를 따른다. 개인정보 처리방침 제13항은 정보주체에게 불리한 변경을 시행 30일 전부터 처리방침 화면에 게시한다 (`content/legal/privacy-policy.md`). 이용약관 제3조 제3항은 이용자에게 불리한 변경을 적용 30일 전부터 서비스에 공지하고, 회원에게는 등록된 이메일로 따로 알린다 (`content/legal/terms-of-service.md`). 2027-01-01은 시행일 2027-01-31 기준 30일 전이다. 이 날짜는 2026-12-31 게시·안내 목표와 구분한다. 2027-01-24에 게시하면 그 예고 기간이 되지 않으므로, 그 날짜를 게시 기한으로 쓰지 않는다.

`docs/ai-saju/operations.md` 4절의 게시 일정도 이 절과 같다.

안내가 나가는 자리는 세 곳이고, 각각 따로 확인한다.

- 처리방침 화면: `/privacy`. 처리방침 제13항의 게시 자리다. 시행일과 바뀐 내용을 이 화면에 둔다. 2027-01-30까지 이 화면의 적용 본문은 버전 1.1이다.
- 공지사항: `/notices`. 이용약관 제3조 제3항의 서비스 공지 자리다. 적용일과 개정 사유를 공지에 둔다.
- 회원 이메일: 이용약관 제3조 제3항의 별도 안내다. 등록된 이메일이 있는 회원에게 보낸다. 처리방침 제13항에는 이메일 안내 문장이 없다.

환불 방침 현행 본문에는 같은 30일 예고 문장이 없다. 환불 방침 v1.2도 위의 적용·시행 일을 같이 쓰고, 30일 예고의 근거로는 적지 않는다.

2027-01-01은 시행일 2027-01-31 기준 30일 전이다. 그날은 30일 예고가 시작될 수 있는 날이고, 2026-12-31 게시·안내 목표와 구분한다. 아래는 이 문서를 고칠 때 하지 않은 남은 일이다.

- 문안 확정: 처리방침 화면, 공지사항, 회원 이메일에 넣을 글은 아직 확정하지 않았다.
- 실제 게시: 처리방침 화면과 공지사항에 올리지 않았다.
- 실제 발송: 회원 이메일을 보내지 않았다.

## 2026-12-07 확인

2026-12-07에 아래 다섯 가지만 확인했다. 이 절에 없는 항목은 `[확인 필요]`다. 1~5절의 12/30 확인과 12/31 검수 절차는 그대로다. 환경변수 값과 삭제 건수는 적지 않는다.

1. 결과지 열람용 환경변수 1개(`SAJU_ACCESS_SECRET`)는 Production과 Preview에 등록되어 있다. 값, 길이(32자 이상인지), 결과지 다시 보기 동작은 확인하지 않았다.
2. 운영 관리자 AI 사용량(`/admin/ai-usage`) 화면의 월 한도는 $10.00이다. Vercel의 `AI_MONTHLY_LIMIT_USD` 칸, OpenAI 잔액, 키 월 지출 한도는 보지 않았다.
3. 운영 정기 파기는 2026-12-07 04:00:26 KST 성공 로그를 확인했다. 삭제 건수는 적지 않는다.
4. 운영 배포 `5d0b5db4f2efee9f1a6891cea99326945f66c3cb`(`5d0b5db`)는 Ready다. 미리보기에서 쿼리 없는 결제 복귀 화면(`/ai-saju/pay/return`)의 공통 헤더가 숨는 것까지 확인했다. 실제 주문을 거치는 3절 여섯 단계 검수는 하지 않았다.
5. 포트원용 환경변수 4개(`NEXT_PUBLIC_PORTONE_STORE_ID`, `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET`, `PORTONE_WEBHOOK_SECRET`)는 Production과 Preview에 등록되어 있다. 비밀값 길이, 포트원 테스트 채널·웹훅 설정, 실제 테스트 결제는 `[확인 필요]`다.

## 1. 가오픈 전날(12/30) 확인

값은 적지 않는다. 칸이 있는지만 보고, 키 문자열은 복사하지 않는다. 아래 "2026-12-04 기록"은 `docs/ai-saju/operations.md` 3절이고, 그 열은 2026-12-04 기록 그대로다. 2026-12-07에 다시 본 것은 위의 "2026-12-07 확인"뿐이다. 거기서 확인하지 않은 칸은 여전히 `[확인 필요]`다.

12/30에는 Production의 `AI_SAJU_ENABLED`를 비운 채로 둔다. `1`로 바꾸는 것은 2절이다. `AI_SAJU_CHAT_ENABLED`는 12/30과 12/31 모두 비운다. `1`로 바꾸는 것은 2027-01-31 대화 공식 오픈 때다.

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
| `NEXT_PUBLIC_PORTONE_STORE_ID`         | Production·Preview 모두 칸이 있음                                                                                       | 둘 다 넣음                                 |
| `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`      | Production·Preview 모두 칸이 있음                                                                                       | 둘 다 넣음                                 |
| `PORTONE_API_SECRET`                   | Production·Preview 모두 칸이 있음                                                                                       | 둘 다 넣음                                 |
| `PORTONE_WEBHOOK_SECRET`               | Production·Preview 모두 칸이 있음                                                                                       | 둘 다 넣음                                 |
| `CRON_SECRET`                          | Production에 칸이 있음. 6단계와는 별개이고, 매일 파기 cron이 401이 되지 않게 하는 값이다                                | `[확인 필요]`                              |
| `NEXT_PUBLIC_SUPABASE_URL`             | Production·Preview 모두 칸이 있음                                                                                       | `[확인 필요]`                              |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production·Preview 모두 칸이 있음                                                                                       | `[확인 필요]`                              |
| `SUPABASE_SECRET_KEY`                  | Production·Preview 모두 칸이 있음. 서버만 읽는다                                                                        | `[확인 필요]`                              |

`SAJU_ACCESS_SECRET` 행의 2026-12-04 기록은 그날 기준이다. Production 등록은 2026-12-07에 확인했고, 값·길이·다시 보기는 아직 `[확인 필요]`다.

근거: `lib/ai-saju/feature.ts`, `lib/ai-saju/access.ts`, `lib/ai/index.ts`, `lib/ai-saju/usage-log.ts`, `lib/payments/portone.ts`, `lib/payments/portone-client.ts`, `app/api/portone/webhook/route.ts`, `app/api/cron/saju-retention/route.ts`, `lib/supabase/admin.ts`, `docs/ai-saju/operations.md`

### 포트원 테스트 채널·웹훅

포트원 콘솔(admin.portone.io)에서 아래가 그대로인지 본다. 값은 적지 않는다.

1. 테스트 채널 이름은 `angelsaju-test`. 결제대행사는 토스페이먼츠, 결제 모듈은 V2, PG Provider는 `tosspayments`다.
2. 웹훅은 결제알림(Webhook) 관리 → V2 테스트다. 주소는 `https://angelsaju.com/api/portone/webhook`, Content Type은 `application/json`, 처리 이벤트는 `Transaction.Paid`다.
3. V2 API Secret 이름은 `angelsaju-server`다. 웹훅 시크릿과 다른 값이다.

2026-12-04에 이 구성으로 넣었다는 기록이 있다. 이 문서를 쓸 때 콘솔은 다시 열지 않았다. 12/30에 주소와 이벤트가 그대로인지만 확인한다 (`docs/ai-saju/portone.md` 테스트 모드, `docs/ai-saju/operations.md` 6절).

### OpenAI 크레딧·한도

`AI_PROVIDER`를 `openai`로 바꾸려면 먼저 잔액을 본다. 계정은 회사 OpenAI 프로젝트 `angelsaju`, 키 이름은 `angelsaju-vercel`이다.

- 선불 크레딧: Settings → Billing. 잔액이 있는지만 보고 금액은 적지 않는다. 자동 충전은 끄는 쪽을 유지한다.
- 키 월 지출 한도: 같은 프로젝트의 API keys에서 `angelsaju-vercel`의 월 지출 한도. 금액은 적지 않는다.
- 사이트 안 한도 `AI_MONTHLY_LIMIT_USD`(비면 50)와 위 키 한도는 별개다. 사이트 한도는 관리자 `/admin/ai-usage`에서 본다.

OpenAI 선불 잔액과 키 월 지출 한도의 숫자는 이 저장소에 없으므로 `[확인 필요]`다. 12/30에 콘솔에서 보고, 잔액이 없으면 가오픈은 `mock`으로 둔다 (`docs/ai-saju/operations.md` 5절, `lib/ai/index.ts`). 사이트 안 월 한도는 2026-12-07 운영 `/admin/ai-usage`에서 $10.00으로 보였다. 같은 날 Vercel의 `AI_MONTHLY_LIMIT_USD` 칸은 열지 않았다.

### 매일 파기 cron

Vercel → Settings → Cron Jobs에서 `/api/cron/saju-retention`을 연다. 일정은 `vercel.json`의 `0 19 * * *`(한국 시간 04:00)이다. 성공 로그 이름은 `saju_retention_purge`이고, 0 이상 정수 7개(`lookup_attempts_deleted`, `unpaid_orders_deleted`, `personal_purged`, `old_orders_deleted`, `chat_threads_deleted`, `unpaid_passes_deleted`, `old_passes_deleted`)가 있다.

이 주소로 직접 호출하지 않는다. 운영 데이터베이스의 개인정보를 지운다. 2026-12-07 04:00:26 KST 운영 실행의 성공 로그는 확인했다. 삭제 건수는 적지 않는다. 12/30에는 그때의 최근 실행을 다시 본다 (`vercel.json`, `app/api/cron/saju-retention/route.ts`, `docs/ai-saju/operations.md` 10절).

### 법적 문서 v1.1

운영에서 세 주소를 연다. 첫머리에 `버전 1.1`과 `시행일 2026년 12월 31일`이 있어야 한다. `{{`가 남아 있으면 안 된다.

| 주소                                  | 원문                                |
| ------------------------------------- | ----------------------------------- |
| `https://angelsaju.com/privacy`       | `content/legal/privacy-policy.md`   |
| `https://angelsaju.com/terms`         | `content/legal/terms-of-service.md` |
| `https://angelsaju.com/refund-policy` | `content/legal/refund-policy.md`    |

화면은 `app/(site)/privacy/page.tsx`, `app/(site)/terms/page.tsx`, `app/(site)/refund-policy/page.tsx`가 그 원문을 보여 준다. 이 문서를 쓸 때 운영 화면은 다시 열지 않았다. 원문에 위 문장이 있는 것은 확인했고, 운영 게시는 12/30에 확인한다.

### 관리자 화면

관리자로 로그인해 세 메뉴가 열리는지만 본다. 손님 조회 버튼은 누르지 않는다. `/ai-saju/me`의 다시 보기는 실패 기록을 운영 DB에 넣는다 (`lib/ai-saju/lookup-actions.ts`).

| 메뉴         | 주소                 | 보이면 통과                                                                             |
| ------------ | -------------------- | --------------------------------------------------------------------------------------- |
| AI 사주 주문 | `/admin/saju-orders` | 주문 목록                                                                               |
| AI 사용량    | `/admin/ai-usage`    | 제목 "AI 사용량"                                                                        |
| AI 대화      | `/admin/saju-chat`   | "대화 내용과 개별 대화방의 사주·생년월일은 보여 주지 않습니다." 목록이 비어 있어도 통과 |

근거: `components/admin/menu-tabs.tsx`, `app/admin/(panel)/saju-orders/page.tsx`, `app/admin/(panel)/ai-usage/page.tsx`, `components/admin/ai-usage-view.tsx`, `app/admin/(panel)/saju-chat/page.tsx`

## 2. 가오픈 당일 공개 순서

1. Vercel Production에 `AI_SAJU_ENABLED=1`을 넣는다. `AI_SAJU_CHAT_ENABLED`는 비운다. 값이 정확히 `1`일 때만 그 스위치가 켜진다. 빈 문자열, `0`, `true`는 꺼짐이다. 대화방은 두 변수가 모두 `1`일 때만 열린다 (`lib/ai-saju/feature.ts`).
2. OpenAI 크레딧과 키 월 한도를 1절에서 확인했고 공개 제공자를 OpenAI로 두기로 했으면 Production `AI_PROVIDER=openai`를 넣는다. 잔액이 없거나 아직 결정하지 않았으면 비우거나 `mock`으로 둔다. 비면 `mock`이다 (`lib/ai/index.ts`, `docs/ai-saju/operations.md` 5절).
3. 그 Production 배포를 빌드 캐시 없이 다시 배포한다. `NEXT_PUBLIC_` 값은 빌드에 들어가므로 캐시가 있으면 결제창 설정이 빠질 수 있다 (`docs/ai-saju/operations.md` 3절).
4. `https://angelsaju.com/ai-saju`를 연다. 제목이 "내 사주, 무료로 먼저 보기"이면 새 홈이다. "AI 사주는 준비 중이에요"이면 결과지 스위치가 아직 꺼진 배포다 (`app/(site)/ai-saju/page.tsx`, `components/ai-saju/coming-soon.tsx`). 이어서 `/ai-saju/chat`을 연다. "대화 · 1/31 열려요"가 보여야 한다. `/ai-saju/chat/mago`, `/ai-saju/chat/seonnyeo`, `/ai-saju/chat/todak`은 그 안내로 돌아가야 한다. 상담사 대화방이 열리면 `AI_SAJU_CHAT_ENABLED`가 `1`인 배포다.
5. 2026-12-07 읽기 집계에서 `newyear`(신년 종합운)와 `love-marriage`(연애·결혼 사주) 두 행 모두 `is_visible=true`였다. 그 집계는 그날의 읽기이고, 가오픈 당일 두 행의 운영 노출은 아직 `[확인 필요]`다. 결과지 공개 스위치(`AI_SAJU_ENABLED=1`)를 켠 뒤 새 홈에 상품 카드가 없거나 "지금 준비 중인 풀이예요"가 보이면, 먼저 그날의 실제 노출 상태를 다시 확인한다. 숨김인 경우에만 기존 관리자 절차를 따른다. 그 절차는 그 운영 배포의 관리자 `/admin/saju-products`에서 두 상품을 열고 노출을 저장하는 것이다. 초기 데이터는 둘 다 숨김이다. 손님 목록 캐시는 배포마다 따로라, 방금 배포한 운영 관리자에서 저장해야 그 화면이 비워진다 (`supabase/migrations/20261203130000_saju_products.sql`, `app/admin/(panel)/saju-products/editor.tsx`, `docs/ai-saju/operations.md` 4절).
6. `https://angelsaju.com/sitemap.xml`을 연다. 켜면 sitemap.xml에 `/ai-saju`가 들어간다(하위 주소는 넣지 않음). `/ai-saju`가 있는지 본다 (`lib/sitemap/entries.ts`, `app/sitemap.ts`).

## 3. 6단계 검수

**검수 이력**

- 2026-12-04 미리보기: 포트원 테스트 결제 1건이 결과지 생성과 다시 보기까지 통과했다.
- 2026-12-07 배포 확인: 운영 배포 `5d0b5db`가 Ready였고, 미리보기에서 쿼리 없는 결제 복귀 화면의 공통 헤더가 숨는 것을 확인했다.
- 2026-12-08 로컬 모형: 360px에서 신년 종합운과 연애·결혼 사주 모두 결제 완료 모형 주문으로 결과지를 생성하고 새 브라우저 세션에서 다시 열었다. 재조회 후에도 결과지는 상품별 1건이었다.
- 2026-12-31 최신 운영 배포(`https://angelsaju.com`): 아래 6단계 검수는 **확인 대기**다.

검수 이력 근거는 상위 프로젝트 폴더의 `_인수자료/인수인계_20261207.md`다.

신년 종합운과 연애·결혼 사주를 각각 한 번씩 한다. 손님 이름·연락처·생년월일은 쓰지 않는다. 이름은 `[테스트]`로 시작한다. 이름은 30자까지다 (`lib/ai-saju/order-rules.ts`).

| 상품           | 주소                           | 이름           | 캐릭터                | 결과지 큰 제목                 |
| -------------- | ------------------------------ | -------------- | --------------------- | ------------------------------ |
| 신년 종합운    | `/ai-saju/start/newyear`       | `[테스트]신년` | 마고할머니, 배지 "AI" | `[테스트]신년님의 2027년`      |
| 연애·결혼 사주 | `/ai-saju/start/love-marriage` | `[테스트]연애` | 선녀보살, 배지 "AI"   | `[테스트]연애님의 애정·결혼운` |

12월 검수에서 신년 해는 2027이다. 한국 시간 10월부터 신년 상품의 대상 해는 다음 해다 (`lib/ai-saju/order-data.ts` `targetYearFor`, `components/ai-saju/report/report-text.ts` `reportScreenTitle`).

두 상품 공통 입력: 양력 1990년 5월 13일, 태어난 시간 모름, 성별은 여성 또는 남성 중 하나, "(필수) 개인정보 수집·이용 동의"를 켠다. 휴대폰은 `010`으로 시작하는 11자리다. 실제 손님 번호는 쓰지 않는다. 상품마다 번호를 다르게 하면 다시 보기가 1건으로 바로 열린다 (`lib/ai-saju/order-rules.ts`, `components/ai-saju/start/input-step.tsx`).

테스트 결제창에 넣을 카드 번호는 이 저장소에 없다. 실제 카드를 넣지 않고, 창의 테스트 안내를 따른다. 그 번호는 `[확인 필요]`다 (`docs/ai-saju/portone.md`).

캡처는 로컬에만 둔다. `screenshots/`는 커밋하지 않는다.

| 단계             | 할 일                                                                                                                                                       | 통과 기준                                                                                                                                                                                                                | 관리자 화면·DB                                                                                                                                          | 캡처                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1. 상품 선택     | `/ai-saju`에서 해당 상품 카드의 "무료 미리보기 시작"을 누른다                                                                                               | 홈 제목 "내 사주, 무료로 먼저 보기". 카드에 캐릭터 이름과 "AI" 배지. 시작 주소가 위 표와 같다                                                                                                                            | `/admin/saju-products` 배지가 "노출". 표 `saju_products.is_visible`이 참. 이 단계에서는 주문을 만들지 않는다                                            | `newyear-01-home.png`, `love-01-home.png`       |
| 2. 정보 입력     | 시작 화면 "1 정보 입력"에 위 가짜 값을 넣고 "무료 풀이 보기"를 누른다                                                                                       | 단계 표시 "1 정보 입력". 동의 문장 "(필수) 개인정보 수집·이용 동의"                                                                                                                                                      | 저장하지 않는다. `saju_orders`에 이 입력만으로 행이 생기면 실패                                                                                         | `newyear-02-input.png`, `love-02-input.png`     |
| 3. 무료 미리보기 | 나온 사주·오행을 본다. 결제 전에는 저장되지 않는다                                                                                                          | 제목 "내 사주 한눈에 보기", "사주 네 기둥", "오행", 캐릭터 이름과 "AI". 버튼 "결과지 · 테스트 결제로 이동"과 "실제 청구 없음"                                                                                            | 아직 `saju_orders` 행이 없다                                                                                                                            | `newyear-03-preview.png`, `love-03-preview.png` |
| 4. 테스트 결제   | "3 결제"에서 이름·휴대폰을 넣고 청약철회 확인을 켠 뒤 "테스트 결제하기"를 누른다. 포트원 테스트 창을 끝낸다. 창이 돌아온 뒤 대기면 "다시 확인하기"를 누른다 | 배지 "테스트 결제", "실제로 청구되지 않아요." 또는 "포트원 테스트 모드 · 실제 청구 없음". 끝나면 "테스트 결제 완료 · 실제 청구 없음". 주문번호는 `A-`와 날짜 8자리                                                       | `/admin/saju-orders`에서 그 주문. 결제 상태 "완료"(`payment_status` `paid`), 결제 수단 "포트원 테스트"(`payment_method` `portone_test`). 실제 청구 없음 | `newyear-04-pay.png`, `love-04-pay.png`         |
| 5. 결과지        | 결제 확인 뒤 결과지 화면이 열릴 때까지 본다. 만드는 중이면 "결과지를 만들고 있어요"가 잠깐 보일 수 있다. 적중 여부와 매출은 보지 않는다                     | 큰 제목이 위 표와 같다. 아래에 "본 결과는 참고용이며 전화상담을 대체하지 않습니다." `AI_PROVIDER`가 `mock`이면 본문에 `[mock]`이 있는 것이 정상이다. `openai`이면 `[mock]`이 없어야 하고, 문장 적중은 실패 사유가 아니다 | 주문 상세 `/admin/saju-orders/[id]`. 결과지 상태 "완료"(`report_status` `ready`). `saju_reports` 1건. 제공·모델은 `mock` 또는 `openai`와 `OPENAI_MODEL` | `newyear-05-report.png`, `love-05-report.png`   |
| 6. 다시 보기     | 시크릿 창에서 `/ai-saju/me`를 연다. 방금 넣은 이름과 휴대폰을 넣고 "결과지 찾기"를 누른다                                                                   | 제목 "결과지 다시 보기". 1건이면 목록 없이 그 결과지로 이동하고, 5단계와 같은 큰 제목이 보인다                                                                                                                           | 같은 주문. `payment_status` `paid`, `report_status` `ready`, `saju_reports` 1건. 이름만으로는 관리자 검색이 안 된다. 주문번호 또는 휴대폰으로 찾는다    | `newyear-06-lookup.png`, `love-06-lookup.png`   |

결과지가 3분 넘게 "결과지가 조금 늦어지고 있어요"이면 4절의 다시 만들기로 간다. 결제를 한 번 더 하지 않는다 (`components/ai-saju/report/report-status-text.ts`).

근거: `app/(site)/ai-saju/page.tsx`, `components/ai-saju/home/product-card.tsx`, `components/ai-saju/shell/ai-badge.tsx`, `components/ai-saju/start/start-flow.tsx`, `components/ai-saju/start/input-step.tsx`, `components/ai-saju/start/preview-step.tsx`, `components/ai-saju/start/pay-step.tsx`, `components/ai-saju/pay/payment-waiting.tsx`, `components/ai-saju/report/report-screen.tsx`, `components/ai-saju/me/lookup-form.tsx`, `lib/ai-saju/preview-actions.ts`, `lib/ai-saju/order-actions.ts`, `lib/ai/mock.ts`, `lib/admin/saju-order-rules.ts`, `app/admin/(panel)/saju-orders/[id]/page.tsx`, `docs/ai-saju/operations.md` 1절

## 4. 문제가 생기면 되돌리기

### 공개 화면을 즉시 가리기

Production의 `AI_SAJU_ENABLED`를 비우고 빌드 캐시 없이 다시 배포한다. 배포가 끝나면 `/ai-saju`는 "AI 사주는 준비 중이에요"로 돌아간다. 시작·결제 복귀·결과지·내 정보·대화 주소는 `/ai-saju`로 보낸다. 상품 노출(`is_visible`)은 그대로여도 준비 중 화면만 보인다 (`lib/ai-saju/feature.ts`, `components/ai-saju/coming-soon.tsx`, `app/(site)/ai-saju/page.tsx`).

### 결과지만 실패

결제는 `paid`로 남고 `report_status`만 `failed`일 수 있다. 손님 화면은 "결과지를 만들지 못했어요", "결제는 그대로 남아 있어요."다. 손님은 "다시 만들기 · 추가 결제 없음"을 누를 수 있다.

관리자는 그 주문 상세에서 결제 완료이고 상태가 실패이면 "결과지 다시 만들기"를 누른다. 상태가 대기(`none`)이면 "결과지 만들기"다. 이미 `saju_reports` 행이 있으면 새로 부르지 않고 `ready`로 맞춘다 (`components/ai-saju/report/report-status-text.ts`, `lib/admin/saju-order-rules.ts` `sajuReportButton`, `lib/admin/saju-order-actions.ts`).

### 결제는 됐는데 결과지가 안 될 때 고객 안내

환불 방침 v1.1 "AI 사주 결과지" 3항을 따른다. 결과지를 만들지 못했거나, 회사의 잘못으로 열 수 없거나, 안내한 목차와 다르게 만들어졌으면 추가 결제 없이 다시 만들거나 전액 환불한다. 어느 쪽인지는 고객이 고른다. 주문번호를 받아 관리자 주문에서 찾는다. 전화번호는 이 문서에 적지 않는다 (`content/legal/refund-policy.md`, `app/(site)/refund-policy/page.tsx`).

손님 화면에 이미 있는 문장은 "결제는 그대로 남아 있어요. 다시 만들거나 환불을 문의할 수 있어요."와 "문의할 때 주문번호를 알려 주시면 빨리 확인할 수 있어요."다 (`components/ai-saju/report/report-status-text.ts`).

### OpenAI 한도

두 가지를 구분한다.

- 사이트 월 한도(`AI_MONTHLY_LIMIT_USD`, 비면 50). 한도 이상이거나 사용량 조회가 실패하면 `report_status`는 `failed`이고 오류는 `limit_reached`다. 결제는 유지된다. 관리자 다시 만들기는 "이번 달 AI 사용 한도에 닿았어요. 한도를 확인해 주세요."를 보여 준다. `/admin/ai-usage`는 "이번 달 한도에 닿아 새 결과지를 만들지 않아요"를 보여 준다. 손님 다시 만들기는 문의 안내를 보여 준다. 그 문장에는 전화번호가 있으므로 여기 받아 적지 않는다 (`lib/ai-saju/report/generate.ts`, `lib/ai-saju/report-actions.ts`, `lib/admin/saju-order-rules.ts`, `components/admin/ai-usage-view.tsx`).
- OpenAI 선불 크레딧 소진 또는 키 월 지출 한도. 코드는 이것을 따로 구분하지 않고 제공자 오류로 본다. 호출을 두 번 한 뒤 `report_status`를 `failed`로 두고, 결제는 `paid`로 남긴다. 손님 화면은 위의 만들기 실패 문구다. OpenAI가 돌려주는 원문과 HTTP 상태 숫자는 이 저장소의 화면 문구에 없으므로 `[확인 필요]`다. 그때는 `mock`으로 되돌리거나 크레딧을 채운 뒤 관리자 "결과지 다시 만들기"를 누른다 (`lib/ai/openai.ts`, `lib/ai-saju/report/generate.ts`).

Gemini 무료 등급은 가오픈 제공자로 쓰지 않는다. 손님 정보를 넣지 않는다 (`docs/ai-saju/operations.md` 5절, `AGENTS.md`).

## 5. 검수 뒤 정리

- `[테스트]신년`, `[테스트]연애` 주문은 지우지 않는다. 이름으로 구분한다. 결제 상태를 취소·환불로 바꾸지 않는다 (`lib/ai-saju/order-rules.ts`의 이름 규칙, 관리자 목록은 `app/admin/(panel)/saju-orders/page.tsx`).
- 테스트 결제는 실제 청구가 없다. 화면 문구는 "테스트 결제 완료 · 실제 청구 없음"이다 (`components/ai-saju/pay/payment-waiting.tsx`, `docs/ai-saju/portone.md` 테스트 모드).
- 검수를 통과한 뒤에도 공개를 유지할지는 대표님 지시에 따른다. 가리려면 4절대로 `AI_SAJU_ENABLED`를 비우고 다시 배포한다.
- 대화 탭 방침은 앞의 "대화 탭 방침 사전 안내"를 따른다. 2026-12-31까지 처리방침 화면과 공지사항에 예고를 게시하고 회원 이메일 안내를 마치는 것을 목표로 한다. 2027-01-01은 시행일 2027-01-31 기준 30일 전이다. 2027-01-30까지 v1.1을 적용하며, v1.2는 2027-01-31에 시행한다. 문안 확정과 실제 게시·발송은 남은 일이다. 대화 공식 오픈(2027-01-31)은 이 검수 뒤에 따로 한다. 그때 Production `AI_SAJU_CHAT_ENABLED=1`을 넣고 빌드 캐시 없이 다시 배포한 뒤에만 대화방이 열린다. 그 전에는 비운다.
