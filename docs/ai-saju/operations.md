# AI 사주 배포·운영

이 글은 계약 인도물 중 배포·운영 문서의 AI 사주 초안이다. 기준 코드는 `main` `3db5df70e672fc408fde62e2e3e13c30466ae24d`다. 화면·서버·데이터베이스에서 확인한 사실만 적는다. 코드와 이 저장소 문서에서 값을 확인할 수 없으면 `[확인 필요]`로 둔다. 환경변수 값, API 키, 계약 금액, 개인 연락처는 적지 않는다.

AI 사주 결제는 예약 메일·강의 영상과 다른 흐름이다. 그 서비스는 [외부 구성요소](third-party.md)에만 적는다.

## 1. 구성 한눈에

스위치를 켜면 AI 사주 안에 하단 탭 세 개(풀이 `/ai-saju`, 대화 `/ai-saju/chat`, 내 정보 `/ai-saju/me`)가 붙는다. 옛 예시 결과 `/ai-saju/result`는 `/ai-saju`로 보낸다.

| 주소                                                | 하는 일                                                                                                 | 서버에서 부르는 것                                                                                                    | 테이블                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `/ai-saju`                                          | 스위치가 꺼지면 준비 중 안내(검색 수집 안 함). 켜지면 노출 상품 목록                                    | 켜졌을 때 `getAiSajuProducts` (서버 컴포넌트 조회)                                                                    | `saju_products`                                  |
| `/ai-saju/start/[slug]`                             | 입력, 무료 미리보기, 결제. 상품이 없거나 숨김이면 404. 스위치가 꺼지면 `/ai-saju`로 보낸다              | `getAiSajuProduct`, `previewSaju`, `createSajuOrder`, `finalizeSajuPayment`. 결제창은 브라우저의 `requestSajuPayment` | `saju_products`, `saju_orders`, 이어서 결과지 표 |
| `/ai-saju/pay/return`                               | 모바일 결제 복귀. 스위치가 꺼지면 `/ai-saju`로 보낸다                                                   | `finalizeSajuPayment`                                                                                                 | `saju_orders`, `saju_reports`, `ai_usage_log`    |
| `POST /api/portone/webhook`                         | 포트원 `Transaction.Paid`만 받는다. 확인 뒤 결과지를 만든다                                             | `verifyPortoneWebhook`, `confirmSajuPayment`, `after()` 안의 `generateSajuReport`                                     | `saju_orders`, `saju_reports`, `ai_usage_log`    |
| `/ai-saju/report/[orderId]`                         | 결과지. 검색 엔진 수집 안 함. 스위치가 꺼지면 `/ai-saju`로 보낸다. `ready`가 아니면 상태 화면           | `getSajuReportView`. 상태 화면은 `getSajuReportStatus`, `retrySajuReport`                                             | `saju_orders`, `saju_products`, `saju_reports`   |
| `/ai-saju/me`                                       | 이름·휴대폰으로 다시 찾기. 1건이면 결과지로 바로 이동. 2건 이상이면 목록. 잠금 안내                     | `lookupSajuOrders`                                                                                                    | `saju_orders`, `saju_lookup_attempts`            |
| `/ai-saju/characters/[key]`                         | 마고·선녀·토닥 소개. 키는 `mago`, `seonnyeo`, `todak`. 그 밖은 404. 스위치가 꺼지면 `/ai-saju`로 보낸다 | 미리보기 상품이 있을 때 `getAiSajuProduct`                                                                            | `saju_products`                                  |
| `/ai-saju/chat`                                     | 대화는 2027-01-31에 연다는 안내. 버튼은 비활성 "곧 열려요"                                              | 없음                                                                                                                  | 없음                                             |
| `/ai-saju/result`                                   | `/ai-saju`로 보낸다. 옛 예시 결과는 없다                                                                | 없음                                                                                                                  | 없음                                             |
| `/admin/saju-products`, `/admin/saju-products/[id]` | 관리자 상품. 메뉴 이름 "AI 사주 상품"                                                                   | 목록·상세는 조회. 저장은 `updateSajuProduct`                                                                          | `saju_products`                                  |
| `/admin/saju-orders`, `/admin/saju-orders/[id]`     | 관리자 주문. 메뉴 이름 "AI 사주 주문"                                                                   | 목록·상세·결과지 조회. `changeSajuOrder`, `retrySajuReport`                                                           | `saju_orders`, `saju_reports`                    |
| `/admin/ai-usage`                                   | 이번 달 AI 사용량. 메뉴 이름 "AI 사용량"                                                                | `getAiUsageSummary`                                                                                                   | `ai_usage_log`, 주문번호만 `saju_orders`         |

관리자 액션은 처음 `requireAdmin()`을 호출한다.

### 여섯 단계

1. 상품 선택. `/ai-saju`가 `is_visible`이 참인 `saju_products`를 순서대로 보여 주고, 카드를 `/ai-saju/start/[slug]`로 연결한다. 노출 상품이 없으면 "지금 준비 중인 풀이예요"다.
2. 입력. 시작 화면의 1단계가 달력, 생년월일, 시간, 성별, 동의를 받는다. 다음으로 넘길 때 `previewSaju`를 호출한다.
3. 무료 미리보기. `previewSaju`가 `lib/saju`로 명식을 계산하고 규칙 문장으로 짧은 오행 풀이를 돌려준다. 입력과 결과는 저장하지 않는다. 화면 2단계가 그 결과를 보여 준다.
4. 결제. 3단계 `createSajuOrder`가 주문을 넣는다. 결제 상태는 `pending`, 결제 수단은 `portone_test`, 금액은 그때의 상품 판매가다. 주문번호는 넣는 순간 트리거가 만든다. 이어서 브라우저 결제창이 열리고, 결제 아이디는 `saju-` 뒤에 주문 아이디를 붙인 값이다. PC에서 결제창이 돌아오면 같은 화면이, 모바일은 `/ai-saju/pay/return`이 `finalizeSajuPayment`를 호출한다. 그 함수가 포트원 단건 조회가 성공하면 주문을 `paid`로 바꾸고 `paid_at`, `expires_at`, `payment_id`를 기록한다. 브라우저가 보낸 금액은 비교하지 않는다. 손님이 복귀 화면에 오지 않으면 `POST /api/portone/webhook`이 같은 확인을 한다. 조건은 7절이다.
5. 결과지 생성. 브라우저 경로에서는 결제가 확인된 뒤 같은 `finalizeSajuPayment`가 `generateSajuReport`를 호출한다. 웹훅은 확인 뒤 `after()`로 같은 함수를 호출한다. 결제 완료가 아니면 만들지 않는다. 만들기에 실패해도 결제 상태는 되돌리지 않는다. 호출은 최대 두 번이고, 성공하면 `saju_reports`에 넣고 `report_status`를 `ready`로 둔다. 실패하면 `failed`다. 사용량은 `ai_usage_log`에 남긴다. 요청 본문과 응답 본문은 로그에 넣지 않는다. 응답 형식과 프롬프트는 5절이다.
6. 결과지 보기·재조회. 보기는 `/ai-saju/report/[orderId]`의 `getSajuReportView`다. 서명 쿠키에 그 주문이 있거나, 로그인한 회원의 `user_id`와 주문이 같아야 한다. 결제 완료이고 `expires_at`이 지나지 않아야 본문이 열린다. `ready`이고 본문이 있으면 `ReportScreen`이다. 그 화면의 큰 제목은 응답 `title`을 쓰지 않고 `reportScreenTitle`(이름과 상품)이다. `title`은 저장되고 관리자 주문 상세의 "제목"으로만 보인다. 이 경로는 `isAiSajuReportPath`라 공통 머리줄(상단 6메뉴 포함), 사이트 하단 탭, AI 사주 3탭을 숨기고, 결과지 머리줄을 따로 쓴다. `ready`가 아니면 `ReportStatus`다. 재조회는 `/ai-saju/me`가 `lookupSajuOrders`를 호출한다. 1건이면 `/ai-saju/report/{id}`로 바로 가고, 2건 이상이면 목록이다. 잠금 문구가 오면 잠금 안내를 보여 준다.

근거: `app/(site)/ai-saju/page.tsx`, `app/(site)/ai-saju/layout.tsx`, `app/(site)/ai-saju/start/[slug]/page.tsx`, `app/(site)/ai-saju/pay/return/page.tsx`, `app/api/portone/webhook/route.ts`, `app/(site)/ai-saju/report/[orderId]/page.tsx`, `app/(site)/ai-saju/me/page.tsx`, `app/(site)/ai-saju/characters/[key]/page.tsx`, `app/(site)/ai-saju/chat/page.tsx`, `app/(site)/ai-saju/result/page.tsx`, `components/ai-saju/shell/ai-saju-tabs.tsx`, `components/ai-saju/report/ai-saju-tab-gate.tsx`, `components/ai-saju/report/report-screen.tsx`, `components/ai-saju/report/report-text.ts`, `components/ai-saju/report/report-status.tsx`, `components/site-chrome.tsx`, `lib/site-path.ts`, `components/ai-saju/start/start-flow.tsx`, `components/ai-saju/start/input-step.tsx`, `components/ai-saju/start/pay-step.tsx`, `components/ai-saju/pay/payment-return.tsx`, `components/ai-saju/me/lookup-form.tsx`, `lib/ai-saju/products.ts`, `lib/ai-saju/preview-actions.ts`, `lib/ai-saju/order-actions.ts`, `lib/ai-saju/report-actions.ts`, `lib/ai-saju/report/generate.ts`, `lib/ai-saju/report-view.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/payments/portone-webhook.ts`, `app/admin/(panel)/saju-products/page.tsx`, `app/admin/(panel)/saju-orders/page.tsx`, `app/admin/(panel)/ai-usage/page.tsx`, `components/admin/menu-tabs.tsx`, `lib/admin/saju-product-actions.ts`, `lib/admin/saju-order-actions.ts`, `lib/admin/ai-usage.ts`

## 2. DB 표와 보관 기간

세 마이그레이션이 표를 만든다. `20261203130000_saju_products.sql`, `20261203130100_saju_orders.sql`, `20261203130200_ai_saju_logs.sql`. 모두 RLS를 켠다. 손님 주문·결과지·사용량·재조회 실패는 서버의 `createAdminClient`(service role)가 RLS를 우회해 읽고 쓴다. 관리자 목록은 로그인한 관리자 세션으로 읽는다.

| 표                            | 담는 것                                                                                                                                                                                                                                                                                                                   | 누가 읽고 쓰는지                                                                                                                                                                                                                                                                                          | RLS·권한                                                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.saju_products`        | 결과지 상품. 슬러그, 이름, 캐릭터, 소개, 정가, 판매가, 목차, 노출, 순서. 초기 두 행은 `love-marriage`(연애·결혼 사주, 선녀보살), `newyear`(신년 종합운, 마고할머니)이고 둘 다 숨김이다                                                                                                                                    | 손님은 노출된 행만 읽는다. 관리자는 `updateSajuProduct`로 이름·소개·가격·목차·노출·순서를 고친다. 슬러그와 캐릭터는 화면에서 바꾸지 않는다                                                                                                                                                                | RLS 켜짐. `anon`·`authenticated`는 노출이거나 관리자일 때 select. 관리자만 update. 그 update 권한 열은 이름, 소개, 정가, 판매가, 목차, 노출, 순서. `service_role`은 select                                             |
| `public.saju_orders`          | 주문. 주문번호 `A-YYYYMMDD-NNNN`, 요청 키, 상품 스냅샷, 금액, 회원 아이디(없으면 비회원), 이름, 휴대폰, 성별, 입력 생년월일, 명식, 결제 상태(`pending` `paid` `cancelled` `refunded`), 결제 수단(`portone_test` `bank_transfer`), 결제 아이디, 결제일, 결과지 상태(`none` `generating` `ready` `failed`), 만료 시각, 동의 | 주문 생성·포트원 결제 확인·결과지 생성·재조회·결과지 화면은 service role. 관리자 화면은 본인 또는 관리자 select. 취소·환불은 관리자 세션이 `payment_status`만 바꾼다. 무통장 입금 확인은 `paid_at`과 `expires_at`이 필요해서 service role로 갱신하고, 대상은 `bank_transfer`이면서 `pending`인 주문뿐이다 | RLS 켜짐. `authenticated` select는 본인 `user_id` 또는 관리자. 관리자 update 정책이 있고, 테이블 권한의 update 열은 `payment_status`, `report_status`뿐이다. `anon` 권한 없음. `service_role`은 select, insert, update |
| `public.saju_reports`         | 주문 하나당 결과지 본문, 제공자, 모델, 토큰, 비용, 프롬프트 버전                                                                                                                                                                                                                                                          | 결과지 생성이 insert. 결과지 화면과 관리자 상세가 읽는다                                                                                                                                                                                                                                                  | RLS 켜짐. `authenticated` select는 그 주문의 회원 본인 또는 관리자. `service_role`은 select, insert, update. `anon` 권한 없음                                                                                          |
| `public.ai_usage_log`         | 호출 한 줄. 종류(`report` `chat` `eval`), 주문 아이디, 제공자, 모델, 성공 여부, 오류 코드, 토큰, 비용, 지연, 프롬프트 버전. 요청 본문, 응답 본문, 이름, 연락처, 생년월일은 넣지 않는다                                                                                                                                    | `recordAiUsage`가 insert. 월 한도 계산과 관리자 `/admin/ai-usage`가 select. 그 화면은 이름·연락처·생년월일·요청 본문을 읽지 않는다                                                                                                                                                                        | RLS 켜짐. 정책 없음. `anon`·`authenticated` 권한 없음. `service_role`은 select, insert                                                                                                                                 |
| `public.saju_lookup_attempts` | 재조회 실패. 클라이언트 키의 SHA-256과 시각만 있다. 연락처 원문은 없다                                                                                                                                                                                                                                                    | `lookupSajuOrders`가 실패를 넣고, 성공하면 그 해시 행을 지운다. 실패를 기록할 때 그 해시의 24시간이 지난 행도 지운다                                                                                                                                                                                      | RLS 켜짐. 정책 없음. `service_role`만 select, insert, delete                                                                                                                                                           |
| `private.saju_order_counters` | 한국 날짜별 마지막 주문 일련번호                                                                                                                                                                                                                                                                                          | 앱은 이 표를 직접 읽거나 쓰지 않는다. 주문 insert 트리거 `private.set_saju_order_no()`만 갱신한다. 함수는 security definer이고, `service_role`에 함수 실행 권한을 주지 않는다                                                                                                                             | RLS 켜짐. 정책 없음. `public`, `anon`, `authenticated`, `service_role` 권한을 모두 걷는다                                                                                                                              |

결과지 1년 보관은 `expires_at`이다. 포트원으로 결제가 확정되면 `expiresAtFrom`이 `paid_at`의 UTC 연·월·일에 1년을 더한다. 그 달의 같은 날이 없으면 그달 마지막 날이다. 관리자가 무통장 입금을 확인할 때는 `addOneSeoulYear`가 한국 표준시(UTC+9) 달력으로 1년을 더한다. 결과지 화면과 재조회는 `expires_at`이 현재보다 뒤인 주문만 연다. 지난 주문을 지우는 cron은 `vercel.json`에 없다. 주문 행을 지우는 앱 경로도 없다. 주문이 지워지면 결과지는 cascade로 따라 지워진다.

결제 화면 동의문에는 "결제 후 1년. 결제 기록은 법에 따라 5년"이 있다. 5년 보관이나 파기를 실행하는 코드는 없다. 그 절차는 `[확인 필요]`다.

근거: `supabase/migrations/20261203130000_saju_products.sql`, `supabase/migrations/20261203130100_saju_orders.sql`, `supabase/migrations/20261203130200_ai_saju_logs.sql`, `lib/supabase/admin.ts`, `lib/ai-saju/order-data.ts`, `lib/admin/saju-order-rules.ts`, `lib/ai-saju/report-view.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/ai-saju/lookup-limit.ts`, `components/ai-saju/start/pay-step.tsx`, `vercel.json`

## 3. 환경변수 이름

값은 적지 않는다. 로컬 파일은 `.env.local`이고 저장소에 커밋하지 않는다. 코드는 변수 이름으로 `process.env`를 읽는다. 배포 칸에 지금 들어 있는지는 이 저장소만으로 알 수 없다. 2026-12-04에 확인한 칸만 표에 적는다.

| 이름                                   | 쓰는 곳                                                                                        | 필수                                               | 기본값                                                        | 넣는 곳                                                                                                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_SAJU_ENABLED`                      | 새 화면 스위치. 값이 `1`일 때만 켜진다. `true`나 빈 문자열은 꺼짐                              | 아니오. 없으면 꺼짐                                | 없음(꺼짐)                                                    | 로컬 `.env.local`. 운영은 Vercel Production이고 오픈하는 날에 켠다. 2026-12-03·2026-12-04에 운영 `/ai-saju`가 준비 중으로 나왔다. Production에는 설정되어 있지 않다. Preview에는 2026-12-04에 `1`을 넣었다 |
| `SAJU_ACCESS_SECRET`                   | 결과지 열람 쿠키 서명. 32자 미만이거나 없으면 쿠키를 주지 않고 열람을 거절                     | 결과지를 열려면 예                                 | 없음                                                          | `.env.local`, Vercel Production·Preview. Preview에는 2026-12-04에 넣었다. 값은 적지 않는다. `lib/ai-saju/access.ts` 주석                                                                                   |
| `AI_PROVIDER`                          | `gemini`, `openai`, `mock`. 그 밖은 호출 실패 `config_missing`                                 | 아니오                                             | `mock`                                                        | 로컬은 `docs/ai-saju/ai-core.md`가 `.env.local`이라고 적는다. Preview에는 2026-12-04에 `mock`을 넣었다. Production에 들어 있는지는 `[확인 필요]`                                                           |
| `GEMINI_API_KEY`                       | Gemini 호출. 없거나 공백이면 네트워크를 부르지 않음                                            | `AI_PROVIDER=gemini`일 때 예                       | 없음                                                          | 로컬 `.env.local`. Vercel Production·Preview 중 어디인지는 `[확인 필요]`                                                                                                                                   |
| `GEMINI_MODEL`                         | Gemini 모델 id. `models/`로 시작하면 떼고 씀                                                   | `AI_PROVIDER=gemini`일 때 예                       | 없음                                                          | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `GEMINI_THINKING_LEVEL`                | Gemini 생각 수준                                                                               | 아니오                                             | `low`                                                         | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `OPENAI_API_KEY`                       | OpenAI 호출                                                                                    | `AI_PROVIDER=openai`일 때 예                       | 없음                                                          | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `OPENAI_MODEL`                         | OpenAI 모델 id. 문서 예는 `gpt-6.2-sol`                                                        | `AI_PROVIDER=openai`일 때 예                       | 없음                                                          | 위와 같음. Production에 들어 있는 모델 이름은 `[확인 필요]`                                                                                                                                                |
| `AI_TIMEOUT_MS`                        | AI HTTP 제한 시간(밀리초)                                                                      | 아니오                                             | `60000`. 양의 정수가 아니면 그 기본값                         | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `AI_MONTHLY_LIMIT_USD`                 | 이번 달 비용 한도(미국 달러)                                                                   | 아니오                                             | `50`. 숫자가 아니면 그 기본값                                 | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `NEXT_PUBLIC_PORTONE_STORE_ID`         | 브라우저 결제창 상점 아이디. 조회 요청에는 넣지 않음                                           | 결제창을 열려면 예                                 | 없음. 없으면 결제창을 열지 않음                               | `.env.local`, Vercel Production·Preview. `docs/ai-saju/portone.md`                                                                                                                                         |
| `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`      | 브라우저 결제창 채널 키                                                                        | 결제창을 열려면 예                                 | 없음                                                          | 위와 같음                                                                                                                                                                                                  |
| `PORTONE_API_SECRET`                   | 서버 결제 단건 조회. `NEXT_PUBLIC_`을 붙이지 않음                                              | 결제 확인에 예                                     | 없음. 없으면 `config_missing`이고 주문을 `paid`로 바꾸지 않음 | 위와 같음                                                                                                                                                                                                  |
| `PORTONE_WEBHOOK_SECRET`               | 웹훅 서명 검증. `Webhook.verify`. `PORTONE_API_SECRET`과 다른 값. `NEXT_PUBLIC_`을 붙이지 않음 | 웹훅으로 결제를 확인하려면 예. 없거나 공백이면 500 | 없음                                                          | `.env.local`, Vercel Production·Preview. 운영은 콘솔에 `https://angelsaju.com/api/portone/webhook`을 등록하고 Production에 이 변수를 넣어야 동작한다. 값은 적지 않는다                                     |
| `NEXT_PUBLIC_SUPABASE_URL`             | 상품 조회, 관리자 세션, service role 클라이언트                                                | 예                                                 | 없음                                                          | 로컬 `.env.local`. 배포 칸은 `[확인 필요]`                                                                                                                                                                 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저·서버의 공개 Supabase 키. 상품 목록과 로그인 세션                                      | 손님 목록·로그인 세션에 예                         | 없음                                                          | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `SUPABASE_SECRET_KEY`                  | service role. 서버만. 주문·결과지·사용량·재조회                                                | 그 흐름에 예                                       | 없음                                                          | 위와 같음. `[확인 필요]`                                                                                                                                                                                   |
| `NODE_ENV`                             | 열람 쿠키의 `secure`. `production`일 때만 참                                                   | Next가 넣음                                        | 배포 환경에서는 `production`                                  | 앱이 설정. 따로 넣지 않음                                                                                                                                                                                  |

근거: `lib/ai-saju/feature.ts`, `lib/ai-saju/access.ts`, `lib/ai/index.ts`, `lib/ai/gemini.ts`, `lib/ai-saju/usage-log.ts`, `lib/payments/portone.ts`, `lib/payments/portone-client.ts`, `lib/payments/portone-webhook.ts`, `app/api/portone/webhook/route.ts`, `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`, `docs/ai-saju/ai-core.md`, `docs/ai-saju/portone.md`

## 4. 켜고 끄기

`AI_SAJU_ENABLED`를 `1`로 두면 새 화면이 켜진다. 그 값이 아니거나 변수 자체가 없으면 꺼진다. 운영은 오픈하는 날에 Production에서 켠다. 2026-12-03과 2026-12-04에 운영 `https://angelsaju.com/ai-saju`가 준비 중 화면으로 나오는 것을 확인했다. Production에는 이 변수가 설정되어 있지 않다.

Preview에는 2026-12-04에 `AI_SAJU_ENABLED`=`1`, `SAJU_ACCESS_SECRET`, `AI_PROVIDER`=`mock`을 넣었다. 비밀값은 적지 않는다. 같은 날 그 미리보기에서 풀이 홈, 입력, 무료 미리보기, 결제 단계까지 사람이 점검했다. 결제 설정이 없으면 화면은 "결제 설정이 아직 준비되지 않았어요. 잠시 뒤 다시 시도해 주세요."를 보여 주고, 그 안내까지 보았다.

꺼지면 `/ai-saju`는 입력 칸 없는 준비 중 안내만 보여주고 검색에 올리지 않는다. 시작·결제 복귀·결과지·내 정보·캐릭터 소개·대화는 `/ai-saju`로 보낸다. 하단 3탭도 붙지 않는다. 옛 예시 결과 `/ai-saju/result`는 스위치와 상관없이 `/ai-saju`로 보낸다.

상품 노출은 스위치와 따로다. 관리자 `/admin/saju-products`에서 상품을 열고 노출을 저장한다. 저장은 `updateSajuProduct`가 `is_visible`을 바꾸고, 그 요청을 처리한 배포에서 캐시 태그 `saju-products`와 `saju-product:{slug}`를 `updateTag`로 비운다. 손님 목록은 `use cache`라 배포마다 캐시가 따로다. 운영 관리자에서 저장해도 미리보기 캐시는 비워지지 않는다. 미리보기를 점검할 때는 그 미리보기 주소의 관리자에서 저장한다. 2026-12-04에 확인했다. 손님 목록과 시작 화면, 주문 생성은 `is_visible`이 참인 행만 본다. 초기 두 상품은 숨김이다.

근거: `lib/ai-saju/feature.ts`, `app/(site)/ai-saju/page.tsx`, `app/(site)/ai-saju/layout.tsx`, `app/(site)/ai-saju/characters/[key]/page.tsx`, `components/ai-saju/start/pay-step.tsx`, `app/admin/(panel)/saju-products/editor.tsx`, `lib/admin/saju-product-actions.ts`, `lib/ai-saju/products.ts`, `lib/ai-saju/product-detail.ts`, `lib/ai-saju/order-actions.ts`, `supabase/migrations/20261203130000_saju_products.sql`

## 5. AI 제공자

`AI_PROVIDER`로 바꾼다.

- `gemini`: `GEMINI_API_KEY`, `GEMINI_MODEL`이 둘 다 있어야 호출한다. 개발용으로 두고, 무료 등급에는 실제 손님 정보를 넣지 않는다.
- `openai`: `OPENAI_API_KEY`, `OPENAI_MODEL`이 둘 다 있어야 한다. 운영은 이 제공자다. 문서의 모델 예는 `gpt-6.2-sol`이다.
- `mock`: 네트워크를 부르지 않는다. 테스트와 평가의 기본값이다. 비용은 비어 있다.

2026-12-03 확인: 무료 Gemini는 결과지 생성에서 HTTP 503과 시간 초과가 잦다. 운영에 쓰지 않는다. 운영은 OpenAI다.

생각 수준은 Gemini만 해당한다. `GEMINI_THINKING_LEVEL`은 `minimal`, `low`, `medium`, `high`다. 없거나 그 밖이면 `low`를 보낸다. 모델 id가 `gemini-2.5`로 시작하면 생각 수준을 보내지 않는다. OpenAI 호출에는 생각 수준 변수가 없다.

월 한도는 한국 달력의 이번 달 `ai_usage_log.cost_usd` 합이다. 한도 이상이면 `generateSajuReport`가 결과지 상태를 `failed`로 두고 `limit_reached`를 반환한다. 사용량 조회가 실패해도 한도에 닿은 것으로 본다. 비용이 비어 있는 행은 합계에 0으로 더한다. 가격표에 없는 모델은 비용이 비므로 한도에 안 잡힌다. Gemini 무료 등급도 유료 단가로 비용을 계산한다. 한도에 닿아도 이미 받은 결제는 유지된다.

손님 다시 만들기 액션이 `limit_reached`를 받으면 문의 안내 문장을 돌려준다. 그 문장에는 전화번호가 있으므로 이 글에는 받아 적지 않는다. 관리자 다시 만들기는 "이번 달 AI 사용 한도에 닿았어요. 한도를 확인해 주세요."를 보여 준다. 결제 직후 자동 생성은 한도에 닿아도 결과지 주소로 보내고, 상태는 `failed`다.

사용 기록 화면은 관리자 `/admin/ai-usage`다. 메뉴 이름은 "AI 사용량"이다. `getAiUsageSummary`가 `requireAdmin()` 뒤에 `ai_usage_log`를 읽는다. 이번 달(한국 시간) 합계 비용과 `AI_MONTHLY_LIMIT_USD` 한도, 종류별(`report` `chat` `eval`) 호출·성공·실패·비용, 일별 비용, 최근 20건을 보여 준다. 최근 한 건은 시각, 종류, 제공자, 모델, 성공 여부, 오류 코드, 토큰, 비용, 지연, 프롬프트 버전, 주문번호다. 비용이 비면 대시로 보이고 합계에는 0이다. 주문 표에서는 `id`와 `order_no`만 읽는다. 이름, 연락처, 생년월일은 읽지 않는다. 주문 상세 `/admin/saju-orders/[id]`는 그 주문의 `saju_reports` 한 건에서 제공자, 모델, 토큰, 비용, 제목(`title`)을 보여 준다. 표는 service role만 읽는다.

### 결과지 응답

프롬프트 버전은 `report-v3`(`REPORT_PROMPT_VERSION`)다. 저장 전에 `validateReportContent`가 본다.

뼈대가 어긋나면 실패이고, 한 번의 `generateSajuReport` 안에서 모델 호출은 최대 두 번이다. 실패 이유는 상품 슬러그, 목차 개수, 형식, 빈 글, 목차 제목 불일치, 제목·총평·마무리·본문·질문·답의 길이다.

꾸밈 칸은 경고만이다. `headline`, `summary_highlight`, 목차 `highlight`, `months`, `quarters`의 길이·포함·개수·모양이 어긋나도 결과는 성공이고, 그 JSON을 그대로 저장한다.

신년 분기는 1분기 2~4월, 2분기 5~7월, 3분기 8~10월, 4분기 11월~이듬해 1월이다. 프롬프트는 "1~3월" 같은 달력 분기를 쓰지 말라고 적는다. 연애·결혼은 `months`와 `quarters`를 빈 배열로 둔다.

규칙 14는 예금·적금·주식·코인·보험 같은 구체적 금융상품이나 투자 권유를 금지한다. 규칙 15는 병이나 사고를 예측하거나 병명을 말하는 것을 금지한다.

근거: `lib/ai/index.ts`, `lib/ai/gemini.ts`, `lib/ai/openai.ts`, `lib/ai/pricing.ts`, `docs/ai-saju/ai-core.md`, `lib/ai-saju/usage-log.ts`, `lib/ai-saju/report/generate.ts`, `lib/ai-saju/report/prompt-text.ts`, `lib/ai-saju/report/schema.ts`, `lib/ai-saju/report-actions.ts`, `lib/admin/saju-order-rules.ts`, `lib/admin/ai-usage.ts`, `components/admin/ai-usage-view.tsx`, `app/admin/(panel)/ai-usage/page.tsx`, `app/admin/(panel)/saju-orders/[id]/page.tsx`, `components/admin/menu-tabs.tsx`

## 6. 결제

지금은 포트원 테스트 모드다. 결제 수단 컬럼 값은 `portone_test`다. 결제창 문구는 실제 청구가 없다고 적는다. 서버는 `GET https://api.portone.io/payments/{paymentId}`로 상태 `PAID`, 금액 일치, 통화 `KRW`를 확인한 뒤에만 `paid`로 바꾼다. 결제 완료 알림은 `POST /api/portone/webhook`이다. 서명은 `PORTONE_WEBHOOK_SECRET`과 `@portone/server-sdk`의 `Webhook.verify`로 확인한다. 처리하는 이벤트는 `Transaction.Paid`뿐이다. 손님이 복귀하지 않았을 때의 순서는 7절이다.

실결제로 바꿀 때 코드가 읽는 값과 문구는 아래 순서로 바꾼다.

1. Vercel Production의 `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`를 실결제 채널 키로 바꾼다. 상점 아이디 `NEXT_PUBLIC_PORTONE_STORE_ID`를 테스트 상점과 같이 쓸지는 `[확인 필요]`다.
2. Vercel Production의 `PORTONE_API_SECRET`을 실결제 API 시크릿으로 바꾼다. 값은 이 글에 적지 않는다.
3. 화면의 "테스트 결제" 문구를 바꾼다. 위치는 `components/ai-saju/start/preview-step.tsx`(결과지 버튼 "테스트 결제로 이동", 배지 "테스트 결제"), `components/ai-saju/start/pay-step.tsx`(배지 "테스트 결제", 안내 "포트원 테스트 모드", 버튼 "테스트 결제하기"), `components/ai-saju/pay/payment-waiting.tsx`("테스트 결제 완료 · 실제 청구 없음")다.
4. 실연동 웹훅 시크릿을 Production의 `PORTONE_WEBHOOK_SECRET`에 넣는다. 포트원 콘솔의 웹훅 주소는 `https://angelsaju.com/api/portone/webhook`이고, 이벤트는 `Transaction.Paid`다. 이 시크릿은 `PORTONE_API_SECRET`과 다르다. 값은 적지 않는다.

채널을 바꿔도 `confirmSajuPayment`는 `payment_method`가 `portone_test`인 대기 주문만 확인한다. 그 컬럼을 다른 값으로 바꾸는 코드는 없다. 무통장 `bank_transfer`는 관리자 입금 확인 경로이고, 지금 손님 결제창은 그 값을 넣지 않는다.

근거: `lib/ai-saju/order-data.ts`, `lib/ai-saju/order-actions.ts`, `lib/payments/portone.ts`, `lib/payments/portone-client.ts`, `lib/payments/portone-webhook.ts`, `app/api/portone/webhook/route.ts`, `docs/ai-saju/portone.md`, `components/ai-saju/start/preview-step.tsx`, `components/ai-saju/start/pay-step.tsx`, `components/ai-saju/pay/payment-waiting.tsx`

## 7. 장애 대응

### 결과지 생성 실패

결제는 `paid`로 남고 `report_status`만 `failed`가 될 수 있다. 생성 중 표시가 5분(`updated_at` 기준) 지난 주문은 다시 만들 때 다시 집을 수 있다.

손님 화면(05)은 `components/ai-saju/report/report-status.tsx`다. `ready`가 아니면 이 화면이 나온다. `none`이면 화면이 `retrySajuReport`를 한 번 호출해 생성을 시작한다. `generating`이면 5초(`REPORT_STATUS_POLL_MS`)마다 `getSajuReportStatus`로 확인한다. 확인을 시작한 뒤 3분(180초, `REPORT_STATUS_DELAY_MS`)이 지나면 지연으로 바꾸고 자동 확인을 멈춘다. 화면을 떠나면 그 타이머를 지운다. `failed`이면 "다시 만들기 · 추가 결제 없음"이 `retrySajuReport`를 호출한다. `ready`가 되면 결과지 본문으로 넘어간다. 손님용 `retrySajuReport`는 열람 쿠키가 있어야 한다.

관리자는 주문 상세에서 결제 완료이고 상태가 `failed`이면 "결과지 다시 만들기", `none`이면 "결과지 만들기"를 누른다. `lib/admin/saju-order-actions.ts`의 `retrySajuReport`가 `generateSajuReport`를 호출한다. 이미 결과지 행이 있으면 상태를 `ready`로 맞추고 새로 부르지 않는다.

### 결제는 됐는데 주문이 대기

포트원이 `PAID`인데 `saju_orders.payment_status`가 `pending`이면 두 길이 있다.

손님이 결제 화면이나 `/ai-saju/pay/return`에 있으면 "다시 확인하기"가 `finalizeSajuPayment`를 다시 호출한다. 단건 조회가 성공하면 `paid`로 바꾸고 결과지 생성을 잇는다. 조회가 늦으면 "결제 확인이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요."다.

손님이 복귀 화면에 오지 않으면 `POST /api/portone/webhook`이 대신한다. 이 길은 포트원 콘솔에 웹훅 주소를 등록하고, 그 배포에 `PORTONE_WEBHOOK_SECRET`이 있어야 동작한다. 운영 주소는 `https://angelsaju.com/api/portone/webhook`이고, 변수는 Vercel Production에 넣는다. 미리보기에서 시험할 때는 그 미리보기 주소 뒤에 `/api/portone/webhook`을 붙이고 Preview에 같은 이름의 변수를 넣는다. 시크릿이 없거나 공백이면 500이라 포트원이 다시 보낸다. 서명이 틀리면 400이다. `Transaction.Paid`가 아니거나 결제 아이디가 `saju-` 뒤의 주문 uuid가 아니면 200으로 무시한다. 주문 id가 있으면 `confirmSajuPayment`가 단건 조회로 금액·상태·통화를 다시 확인한다. 확인에 실패하면 500이다. 이미 결제된 주문은 다음으로 간다. 결과지는 응답을 돌려준 뒤 `after()`로 `generateSajuReport`를 호출한다. 같은 알림이 여러 번 오거나 브라우저 확인과 겹쳐도 결과지는 그 함수가 한 번만 만든다. 결과지 행이 있으면 `already_ready`다. 없을 때는 `report_status`가 `none`, `failed`, 또는 `updated_at` 기준 5분이 지난 `generating`일 때만 다시 집는다. 그 사이면 `in_progress`다. 로그에는 주문 id와 결과 코드만 남긴다.

관리자 "입금 확인"은 무통장 대기 주문만 된다. 포트원 주문을 관리자 버튼으로 다시 조회하는 기능은 없다.

### 재조회 잠금

`lookupSajuOrders`는 최근 10분에 실패가 5건 이상이면 잠근다. 상수 `LOOKUP_WINDOW_MINUTES`는 10, `LOOKUP_MAX_FAILURES`는 5다. 기준은 첫 `x-forwarded-for`, 없으면 `x-real-ip`, 둘 다 없으면 `unknown`의 SHA-256이다. 잠금 문장은 "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요."다. 실패가 5건 미만이면 남은 횟수를 알려 주고, 어느 칸이 틀렸는지는 말하지 않는다. 성공하면 그 해시의 실패 행을 지우고 열람 쿠키를 준다. 쿠키는 24시간, 주문 아이디는 최근 20개다.

`/ai-saju/me`의 조회 폼이 이 액션을 호출한다. 성공이 1건이면 `/ai-saju/report/{id}`로 바로 이동하고 목록은 없다. 2건 이상이면 "내 결과지 n건" 목록이다. 실패 문구에 "10분 동안 조회할 수 없어요"가 있으면 제목 "결과지를 찾지 못했어요."와 잠금 안내를 보여 준다. 조회 전에는 10분 안에 5번 틀리면 10분 동안 멈춘다고 안내한다. 이름과 휴대폰 번호는 주소, `localStorage`, `sessionStorage`, 쿠키에 넣지 않는다. 홈의 "이미 결제하셨나요?"도 `/ai-saju/me`로 간다.

### 손님 문의

관리자 `/admin/saju-orders` 검색칸은 주문번호 또는 휴대폰 번호만 받는다. 주문번호는 `A-`와 한국 날짜 8자리, 하이픈, 일련번호다. 휴대폰은 `010`으로 시작하는 11자리다. 이름만으로는 찾지 않는다. 목록에서 주문을 열면 `/admin/saju-orders/[id]`다. 결제 상태, 결과지 상태, 결과지 제공자·모델·토큰·비용을 본다.

근거: `lib/ai-saju/report/generate.ts`, `components/ai-saju/report/report-status.tsx`, `components/ai-saju/report/report-status-text.ts`, `lib/ai-saju/report-actions.ts`, `lib/admin/saju-order-actions.ts`, `lib/admin/saju-order-rules.ts`, `components/admin/saju-order-controls.tsx`, `components/ai-saju/pay/payment-return.tsx`, `components/ai-saju/start/pay-step.tsx`, `app/api/portone/webhook/route.ts`, `lib/payments/portone-webhook.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/ai-saju/lookup-limit.ts`, `lib/ai-saju/access.ts`, `app/(site)/ai-saju/me/page.tsx`, `components/ai-saju/me/lookup-form.tsx`, `components/ai-saju/me/me-text.ts`, `components/ai-saju/me/order-list.tsx`, `components/ai-saju/home/report-link.tsx`, `app/admin/(panel)/saju-orders/page.tsx`, `docs/ai-saju/portone.md`

## 8. 평가 장치

자세한 규칙은 [AI 사주 평가 장치](ai-eval.md)에 있다. 여기에는 운영에 필요한 것만 적는다.

저장소 루트에서 돌린다. `.env.local`이 있으면 실행이 읽고, 이미 있는 환경변수가 우선한다. 값은 출력하지 않는다. 첫 줄은 제공자와 모델 이름뿐이다.

```powershell
$env:AI_PROVIDER="mock"; node scripts/ai-eval/run.mjs
```

사례는 `evals/ai-saju/cases/*.json`이다. 대화 네 개(`chat-love-001`, `chat-money-001`, `chat-career-001`, `chat-todak-001`)와 결과지 여섯 개(`report-newyear-001`부터 `003`, `report-love-001`부터 `003`)다. 생년월일은 예시이고 손님 정보를 넣지 않는다.

결과지 한 건만 보려면 `node scripts/ai-eval/run.mjs --only report-newyear-001`이다. `--cases`, `--repeat`, `--out`은 `docs/ai-saju/ai-eval.md`의 실행 방법과 같다. `--out`을 생략하면 `tmp/ai-eval/<YYYYMMDD-HHmmss>/`에 `report.md`와 `results.json`이 생긴다. `tmp/`는 커밋하지 않는다.

`report.md`에서 검사별 통과·실패, 실패 이유, 토큰, 비용, 평균 응답 시간을 본다. 결과지는 회차마다 첫 목차 본문 앞 200자도 있다.

근거: `docs/ai-saju/ai-eval.md`, `scripts/ai-eval/run.mjs`, `evals/ai-saju/cases/chat-love-001.json`, `evals/ai-saju/cases/report-newyear-001.json`

## 9. 배포 절차

작업은 `main`에서 브랜치를 만들고, 미리보기를 확인한 뒤 `main`에 반영한다. `main`에 올라가면 Vercel 운영 배포가 된다. 함수 지역은 `vercel.json`의 `icn1`이다. 풀 리퀘스트는 만들지 않는다. 작업자 승인 없이 `main`에 합치거나 푸시하지 않는다.

1. 작업 브랜치에서 바꾼 파일만 포맷하고, `npm run lint`와 `npm run build`를 확인한다.
2. 커밋하고 브랜치를 푸시한다. Vercel이 미리보기 배포를 만든다.
3. 미리보기를 확인하고 승인하면 로컬에서 `main`에 머지하고 푸시한다. 합친 작업 브랜치는 삭제한다.
4. 운영 배포가 성공한 뒤 공개 화면을 확인한다.

데이터베이스를 바꾸는 작업은 화면보다 먼저, 마이그레이션만 담은 작은 브랜치로 `main`에 반영한다. 반영 전에 사전 검사와 롤백 확인을 본다. 사전 검사는 성공 예외로 끝나고 테스트 행은 롤백된다. 성공 표시는 `SAJU_PRODUCTS_PREFLIGHT_OK`, `SAJU_ORDERS_PREFLIGHT_OK`, `AI_SAJU_LOGS_PREFLIGHT_OK`다. 그 다음 롤백 확인이 `SAJU_PRODUCTS_ROLLBACK_OK`, `SAJU_ORDERS_ROLLBACK_OK`, `AI_SAJU_LOGS_ROLLBACK_OK`를 내야 한다. 이 세 마이그레이션은 이미 `main`에 있다. 새 표가 필요하면 같은 순서를 다시 쓴다. 미리보기도 운영과 같은 데이터베이스를 쓰므로, 마이그레이션은 `main`에 합쳐질 때 운영에 적용된다.

근거: `AGENTS.md`, `vercel.json`, `supabase/tests/saju_products_preflight.sql`, `supabase/tests/saju_products_rollback_check.sql`, `supabase/tests/saju_orders_preflight.sql`, `supabase/tests/saju_orders_rollback_check.sql`, `supabase/tests/ai_saju_logs_preflight.sql`, `supabase/tests/ai_saju_logs_rollback_check.sql`
