# AI 사주 배포·운영

이 글은 계약 인도물 중 배포·운영 문서의 AI 사주 초안이다. 기준 코드는 `main` `93c69d8cb630c64da87ebbc8ed1e757ee3ad16e1`(2026-12-04)이다. 화면·서버·데이터베이스에서 확인한 사실과, 같은 날 콘솔에 넣은 설정만 적는다. 코드와 이 저장소 문서에서 값을 확인할 수 없으면 `[확인 필요]`로 둔다. 환경변수 값, API 키, 계약 금액, 개인 연락처는 적지 않는다.

AI 사주 결제는 예약 메일·강의 영상과 다른 흐름이다. 그 서비스는 [외부 구성요소](third-party.md)에만 적는다.

## 1. 구성 한눈에

스위치를 켜면 AI 사주 안에 하단 탭 세 개(풀이 `/ai-saju`, 대화 `/ai-saju/chat`, 내 정보 `/ai-saju/me`)가 붙는다. 옛 예시 결과 `/ai-saju/result`는 `/ai-saju`로 보낸다.

| 주소                                                | 하는 일                                                                                                 | 서버에서 부르는 것                                                                                                    | 테이블                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `/ai-saju`                                          | 스위치가 꺼지면 준비 중 안내(검색 수집 안 함). 켜지면 노출 상품 목록                                    | 켜졌을 때 `getAiSajuProducts` (서버 컴포넌트 조회)                                                                    | `saju_products`                                  |
| `/ai-saju/start/[slug]`                             | 입력, 무료 미리보기, 결제. 상품이 없거나 숨김이면 404. 스위치가 꺼지면 `/ai-saju`로 보낸다              | `getAiSajuProduct`, `previewSaju`, `createSajuOrder`, `startSajuKcpCheckout`                                          | `saju_products`, `saju_orders`, 이어서 결과지 표 |
| `/ai-saju/pay/return`                               | 결과지 결제 복귀. 스위치가 꺼지면 `/ai-saju`로 보낸다                                                   | 서버가 이미 저장한 결제 결과를 읽는다                                                                                 | `saju_orders`, `saju_reports`, `ai_usage_log`    |
| `POST /api/kcp/return`                              | KCP가 결제창 결과를 돌려보낸다. 상점 주문번호 접두어 `r`·`c`·`s`·`b`에 따라 결과지·상담권·천사샵·예약 복귀 화면으로 보낸다. 웹훅은 없다 | 승인, 금액 대조, 저장. 금액이 다르거나 저장에 실패하면 자동 전액 취소                                                | `saju_orders`, `saju_chat_orders`, `orders`, `reservations` |
| `/ai-saju/report/[orderId]`                         | 결과지. 검색 엔진 수집 안 함. 스위치가 꺼지면 `/ai-saju`로 보낸다. `ready`가 아니면 상태 화면           | `getSajuReportView`. 상태 화면은 `getSajuReportStatus`, `retrySajuReport`                                             | `saju_orders`, `saju_products`, `saju_reports`   |
| `/ai-saju/me`                                       | 이름·휴대폰으로 다시 찾기. 1건이면 결과지로 바로 이동. 2건 이상이면 목록. 잠금 안내                     | `lookupSajuOrders`                                                                                                    | `saju_orders`, `saju_lookup_attempts`            |
| `/ai-saju/characters/[key]`                         | 마고·선녀·토닥 소개. 키는 `mago`, `seonnyeo`, `todak`. 그 밖은 404. 스위치가 꺼지면 `/ai-saju`로 보낸다 | 미리보기 상품이 있을 때 `getAiSajuProduct`                                                                            | `saju_products`                                  |
| `/ai-saju/chat`, `/ai-saju/chat/[character]`        | `AI_SAJU_ENABLED`가 꺼지면 `/ai-saju`로 보낸다. 그 값만 `1`이면 `/ai-saju/chat`은 "대화 · 준비 중"이고, `/ai-saju/chat/[character]`는 그 안내로 돌아가며 질문 전송도 막힌다. 두 스위치가 정확히 `1`이면 문구는 "대화"와 "대화하기"이고 대화방이 열린다 | 대화방이 열릴 때만 `loadChatRoom`. 꺼지면 `startChatThreadAction`과 `sendChatQuestionAction`이 `disabled` | `saju_chat_threads`, `saju_chat_messages`, `saju_chat_passes` |
| `/ai-saju/result`                                   | `/ai-saju`로 보낸다. 옛 예시 결과는 없다                                                                | 없음                                                                                                                  | 없음                                             |
| `/admin/saju-products`, `/admin/saju-products/[id]` | 관리자 상품. 메뉴 이름 "AI 사주 상품"                                                                   | 목록·상세는 조회. 저장은 `updateSajuProduct`                                                                          | `saju_products`                                  |
| `/admin/saju-orders`, `/admin/saju-orders/[id]`     | 관리자 주문. 메뉴 이름 "AI 사주 주문"                                                                   | 목록·상세·결과지 조회. `changeSajuOrder`, `retrySajuReport`                                                           | `saju_orders`, `saju_reports`                    |
| `/admin/ai-usage`                                   | 이번 달 AI 사용량. 메뉴 이름 "AI 사용량"                                                                | `getAiUsageSummary`                                                                                                   | `ai_usage_log`, 주문번호만 `saju_orders`         |
| `/admin/saju-chat`                                  | 관리자 AI 대화. 메뉴 이름 "AI 대화". 상담권 목록과 캐릭터별 대화방 요약. 대화 내용과 개별 대화방의 사주·생년월일은 보이지 않음 | `getSajuChatPassList`, `getSajuChatThreadSummary`                                                                     | `saju_chat_passes`, `saju_chat_threads`          |

관리자 액션은 처음 `requireAdmin()`을 호출한다.

### 여섯 단계

1. 상품 선택. `/ai-saju`가 `is_visible`이 참인 `saju_products`를 순서대로 보여 주고, 카드를 `/ai-saju/start/[slug]`로 연결한다. 노출 상품이 없으면 "지금 준비 중인 풀이예요"다.
2. 입력. 시작 화면의 1단계가 달력, 생년월일, 시간, 성별, 동의를 받는다. 다음으로 넘길 때 `previewSaju`를 호출한다.
3. 무료 미리보기. `previewSaju`가 `lib/saju`로 명식을 계산하고 규칙 문장으로 짧은 오행 풀이를 돌려준다. 입력과 결과는 저장하지 않는다. 화면 2단계가 그 결과를 보여 준다.
4. 결제. 주문을 만든 뒤 서버가 `startSajuKcpCheckout`으로 KCP 거래등록을 한다. 손님은 KCP 결제창에서 결제한다. KCP는 `POST /api/kcp/return`으로 돌려보내고, 서버가 승인·금액 대조·저장을 한 뒤 `/ai-saju/pay/return`으로 보낸다. 상담권은 `startSajuChatKcpCheckout`과 `/ai-saju/chat/pay/return`이다. 같은 복귀 주소가 천사샵(`/shop/order/pay/return`)과 전화상담 예약(`/booking/pay/return`)도 받는다. 금액이 다르거나 저장에 실패하면 자동 전액 취소한다. 웹훅은 없다. `KCP_ENV`가 `test`나 `live`가 아니면 카드 선택은 나오지 않고 무통장만 보인다. 자세한 조건은 6절이다.
5. 결과지 생성. 결제가 저장된 뒤에 결과지를 만든다. 결제 완료가 아니면 만들지 않는다. 만들기에 실패해도 결제 상태는 되돌리지 않는다. 호출은 최대 두 번이고, 성공하면 `saju_reports`에 넣고 `report_status`를 `ready`로 둔다. 실패하면 `failed`다. 사용량은 `ai_usage_log`에 남긴다. 요청 본문과 응답 본문은 로그에 넣지 않는다. 응답 형식과 프롬프트는 5절이다.
6. 결과지 보기·재조회. 보기는 `/ai-saju/report/[orderId]`의 `getSajuReportView`다. 서명 쿠키에 그 주문이 있거나, 로그인한 회원의 `user_id`와 주문이 같아야 한다. 결제 완료이고 `expires_at`이 지나지 않아야 본문이 열린다. `ready`이고 본문이 있으면 `ReportScreen`이다. 그 화면의 큰 제목은 응답 `title`을 쓰지 않고 `reportScreenTitle`(이름과 상품)이다. `title`은 저장되고 관리자 주문 상세의 "제목"으로만 보인다. 이 경로는 `isAiSajuReportPath`라 공통 머리줄(상단 6메뉴 포함), 사이트 하단 탭, AI 사주 3탭을 숨기고, 결과지 머리줄을 따로 쓴다. `ready`가 아니면 `ReportStatus`다. 재조회는 `/ai-saju/me`가 `lookupSajuOrders`를 호출한다. 1건이면 `/ai-saju/report/{id}`로 바로 가고, 2건 이상이면 목록이다. 잠금 문구가 오면 잠금 안내를 보여 준다.

근거: `app/(site)/ai-saju/page.tsx`, `app/(site)/ai-saju/layout.tsx`, `app/(site)/ai-saju/start/[slug]/page.tsx`, `app/(site)/ai-saju/pay/return/page.tsx`, `app/api/kcp/return/route.ts`, `app/(site)/ai-saju/report/[orderId]/page.tsx`, `app/(site)/ai-saju/me/page.tsx`, `app/(site)/ai-saju/characters/[key]/page.tsx`, `app/(site)/ai-saju/chat/page.tsx`, `app/(site)/ai-saju/result/page.tsx`, `components/ai-saju/shell/ai-saju-tabs.tsx`, `components/ai-saju/report/ai-saju-tab-gate.tsx`, `components/ai-saju/report/report-screen.tsx`, `components/ai-saju/report/report-text.ts`, `components/ai-saju/report/report-status.tsx`, `components/site-chrome.tsx`, `lib/site-path.ts`, `components/ai-saju/start/start-flow.tsx`, `components/ai-saju/start/input-step.tsx`, `components/ai-saju/start/pay-step.tsx`, `components/ai-saju/pay/payment-return.tsx`, `components/ai-saju/me/lookup-form.tsx`, `lib/ai-saju/products.ts`, `lib/ai-saju/preview-actions.ts`, `lib/ai-saju/order-actions.ts`, `lib/ai-saju/report-actions.ts`, `lib/ai-saju/report/generate.ts`, `lib/ai-saju/report-view.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/payments/kcp.ts`, `app/admin/(panel)/saju-products/page.tsx`, `app/admin/(panel)/saju-orders/page.tsx`, `app/admin/(panel)/ai-usage/page.tsx`, `components/admin/menu-tabs.tsx`, `lib/admin/saju-product-actions.ts`, `lib/admin/saju-order-actions.ts`, `lib/admin/ai-usage.ts`

## 2. DB 표와 보관 기간

세 마이그레이션이 결과지 표를 만든다. `20261203130000_saju_products.sql`, `20261203130100_saju_orders.sql`, `20261203130200_ai_saju_logs.sql`. 모두 RLS를 켠다. 그 뒤 `20261204120000_saju_retention.sql`이 결과지 개인정보 파기를, `20261204150000_saju_chat.sql`이 대화방·상담권과 대화 파기를 더한다. 파기 실행은 10절이다. 손님 주문·결과지·사용량·재조회 실패는 서버의 `createAdminClient`(service role)가 RLS를 우회해 읽고 쓴다. 관리자 목록은 로그인한 관리자 세션으로 읽는다.

| 표                            | 담는 것                                                                                                                                                                                                                                                                                                                   | 누가 읽고 쓰는지                                                                                                                                                                                                                                                                                          | RLS·권한                                                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.saju_products`        | 결과지 상품. 슬러그, 이름, 캐릭터, 소개, 정가, 판매가, 목차, 노출, 순서. 초기 두 행은 `love-marriage`(연애·결혼 사주, 선녀보살), `newyear`(신년 종합운, 마고할머니)이고 둘 다 숨김이다                                                                                                                                    | 손님은 노출된 행만 읽는다. 관리자는 `updateSajuProduct`로 이름·소개·가격·목차·노출·순서를 고친다. 슬러그와 캐릭터는 화면에서 바꾸지 않는다                                                                                                                                                                | RLS 켜짐. `anon`·`authenticated`는 노출이거나 관리자일 때 select. 관리자만 update. 그 update 권한 열은 이름, 소개, 정가, 판매가, 목차, 노출, 순서. `service_role`은 select                                             |
| `public.saju_orders`          | 주문. 주문번호 `A-YYYYMMDD-NNNN`, 요청 키, 상품 스냅샷, 금액, 회원 아이디(없으면 비회원), 이름, 휴대폰, 성별, 입력 생년월일, 명식, 결제 상태(`pending` `paid` `cancelled` `refunded`), 결제 수단(`kcp_test` `kcp_live` `bank_transfer`. 옛 `portone_test` `portone_live`는 기록), 결제 아이디, 결제일, 결과지 상태(`none` `generating` `ready` `failed`), 만료 시각, 동의 | 주문 생성·KCP 결제 저장·결과지 생성·재조회·결과지 화면은 service role. 관리자 화면은 본인 또는 관리자 select. 취소·환불은 관리자 세션이 `payment_status`만 바꾼다. 무통장 입금 확인은 `paid_at`과 `expires_at`이 필요해서 service role로 갱신하고, 대상은 `bank_transfer`이면서 `pending`인 주문뿐이다 | RLS 켜짐. `authenticated` select는 본인 `user_id` 또는 관리자. 관리자 update 정책이 있고, 테이블 권한의 update 열은 `payment_status`, `report_status`뿐이다. `anon` 권한 없음. `service_role`은 select, insert, update |
| `public.saju_reports`         | 주문 하나당 결과지 본문, 제공자, 모델, 토큰, 비용, 프롬프트 버전                                                                                                                                                                                                                                                          | 결과지 생성이 insert. 결과지 화면과 관리자 상세가 읽는다                                                                                                                                                                                                                                                  | RLS 켜짐. `authenticated` select는 그 주문의 회원 본인 또는 관리자. `service_role`은 select, insert, update. `anon` 권한 없음                                                                                          |
| `public.ai_usage_log`         | 호출 한 줄. 종류(`report` `chat` `eval`), 주문 아이디, 제공자, 모델, 성공 여부, 오류 코드, 토큰, 비용, 지연, 프롬프트 버전. 요청 본문, 응답 본문, 이름, 연락처, 생년월일은 넣지 않는다                                                                                                                                    | `recordAiUsage`가 insert. 월 한도 계산과 관리자 `/admin/ai-usage`가 select. 그 화면은 이름·연락처·생년월일·요청 본문을 읽지 않는다                                                                                                                                                                        | RLS 켜짐. 정책 없음. `anon`·`authenticated` 권한 없음. `service_role`은 select, insert                                                                                                                                 |
| `public.saju_lookup_attempts` | 재조회 실패. 클라이언트 키의 SHA-256과 시각만 있다. 연락처 원문은 없다                                                                                                                                                                                                                                                    | `lookupSajuOrders`가 실패를 넣고, 성공하면 그 해시 행을 지운다. 실패를 기록할 때 그 해시의 24시간이 지난 행도 지운다                                                                                                                                                                                      | RLS 켜짐. 정책 없음. `service_role`만 select, insert, delete                                                                                                                                                           |
| `private.saju_order_counters` | 한국 날짜별 마지막 주문 일련번호                                                                                                                                                                                                                                                                                          | 앱은 이 표를 직접 읽거나 쓰지 않는다. 주문 insert 트리거 `private.set_saju_order_no()`만 갱신한다. 함수는 security definer이고, `service_role`에 함수 실행 권한을 주지 않는다                                                                                                                             | RLS 켜짐. 정책 없음. `public`, `anon`, `authenticated`, `service_role` 권한을 모두 걷는다                                                                                                                              |

결과지 1년 보관은 `expires_at`이다. 카드 결제가 확정되면 `expiresAtFrom`이 `paid_at`의 UTC 연·월·일에 1년을 더한다. 그 달의 같은 날이 없으면 그달 마지막 날이다. 관리자가 무통장 입금을 확인할 때는 `addOneSeoulYear`가 한국 표준시(UTC+9) 달력으로 1년을 더한다. 결과지 화면과 재조회는 `expires_at`이 현재보다 뒤인 주문만 연다. 결제 화면 동의문에는 "결제 후 1년. 결제 기록은 법에 따라 5년"이 있다. 지난 개인정보를 지우는 실행은 10절이다.

근거: `supabase/migrations/20261203130000_saju_products.sql`, `supabase/migrations/20261203130100_saju_orders.sql`, `supabase/migrations/20261203130200_ai_saju_logs.sql`, `supabase/migrations/20261204120000_saju_retention.sql`, `supabase/migrations/20261204150000_saju_chat.sql`, `lib/supabase/admin.ts`, `lib/ai-saju/order-data.ts`, `lib/admin/saju-order-rules.ts`, `lib/ai-saju/report-view.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/ai-saju/lookup-limit.ts`, `components/ai-saju/start/pay-step.tsx`, `vercel.json`

## 3. 환경변수

값은 적지 않는다. 로컬 파일은 `.env.local`이고 저장소에 커밋하지 않는다. 아래 이름은 2026-12-04에 `process.env`로 읽는 파일을 확인한 것이다. `AI_SAJU_CHAT_ENABLED`는 그 뒤에 생겼고, 2026-12-04에는 없었다. 구분 Config는 Vercel에서 브라우저로 나가는 공개 값(`NEXT_PUBLIC_`)이다. Secret은 서버만 읽는 값이다. 2026-12-04에 콘솔에서 확인한 칸만 상태를 적고, 그 밖은 `[확인 필요]`다.

비었을 때 코드 기본값: `AI_SAJU_ENABLED`와 `AI_SAJU_CHAT_ENABLED`는 `1`이 아니면 꺼짐, `AI_PROVIDER`는 `mock`, `AI_TIMEOUT_MS`는 60000, `GEMINI_THINKING_LEVEL`은 `low`, `AI_MONTHLY_LIMIT_USD`는 50이다. 대화는 두 값이 모두 정확히 `1`일 때만 켜진다.

`NEXT_PUBLIC_` 값은 빌드할 때 들어간다. 바꾼 뒤에는 빌드 캐시 없이 다시 배포해야 한다. 2026-12-04 미리보기에서 이 값이 빌드에 없어 결제창이 열리지 않았다.

| 이름 | 구분 | Production / Preview | 읽는 코드 | 발급 위치 |
| --- | --- | --- | --- | --- |
| `AI_SAJU_ENABLED` | Secret | Production 비움. Preview `1` (2026-12-04) | `lib/ai-saju/feature.ts` | 결과지 공개 결정 뒤 4절에 따라 Production에 `1`을 넣고 다시 배포한다 |
| `AI_SAJU_CHAT_ENABLED` | Secret | 2026-12-04에는 없었음 | `lib/ai-saju/feature.ts` | 대화 공개 결정 뒤 4절에 따라 전환한다. 정확히 `1`일 때만 켜지고, 빈 값·`0`·`true`는 꺼짐이다. 결과지 스위치도 `1`이어야 대화가 켜진다 |
| `SAJU_ACCESS_SECRET` | Secret | Preview는 2026-12-04에 넣음. Production은 `[확인 필요]` | `lib/ai-saju/access.ts` | 32자 이상 임의 문자열. `.env.local`, Vercel Production·Preview. 없거나 32자 미만이면 열람 쿠키를 주지 않는다 |
| `AI_PROVIDER` | Secret | Production 비움(코드 기본 `mock`). Preview `mock` (2026-12-04) | `lib/ai/index.ts`. 평가 스크립트 `scripts/ai-eval/run.mjs`도 읽는다 | 운영자가 넣는다. `gemini`, `openai`, `mock`만 유효하고 그 밖은 `config_missing` |
| `OPENAI_API_KEY` | Secret | Production·Preview 모두 넣음 (2026-12-04) | `lib/ai/index.ts` | OpenAI. 회사(엠지미디어) 계정의 프로젝트 `angelsaju`, 서비스 계정 키 `angelsaju-vercel`. `AI_PROVIDER=openai`일 때 필요 |
| `OPENAI_MODEL` | Secret | Production·Preview 모두 `gpt-6.2-sol` (2026-12-04) | `lib/ai/index.ts`. 평가 스크립트 `scripts/ai-eval/run.mjs`도 읽는다 | 같은 OpenAI 프로젝트에서 고른 모델 id |
| `AI_TIMEOUT_MS` | Secret | `[확인 필요]` | `lib/ai/index.ts` | 운영자가 넣는다. 비거나 양의 정수가 아니면 60000 |
| `GEMINI_API_KEY` | Secret | `[확인 필요]` | `lib/ai/index.ts` | Google AI Studio. 개발용. `AI_PROVIDER=gemini`일 때 필요. 무료 등급에 손님 정보를 넣지 않는다 |
| `GEMINI_MODEL` | Secret | `[확인 필요]` | `lib/ai/index.ts`. 평가 스크립트 `scripts/ai-eval/run.mjs`도 읽는다 | Google AI Studio의 모델 id. `models/`로 시작하면 떼고 쓴다 |
| `GEMINI_THINKING_LEVEL` | Secret | `[확인 필요]` | `lib/ai/gemini.ts` | 운영자가 넣는다. `minimal`, `low`, `medium`, `high`. 그 밖이거나 비면 `low`. `gemini-2.5`로 시작하는 모델에는 보내지 않는다 |
| `AI_MONTHLY_LIMIT_USD` | Secret | `[확인 필요]` | `lib/ai-saju/usage-log.ts`, `lib/admin/ai-usage.ts` | 운영자가 넣는다. 숫자가 아니면 50. OpenAI 키 월 지출 한도와 별개다 |
| `KCP_ENV` | Secret | 2026-12-18 운영(Production)에 KCP 환경 변수가 없음. 1번 터미널이 운영 화면에 카드 선택이 없는 것을 확인함 | `lib/payments/kcp.ts` | `test` 또는 `live`. 그 밖이면 `kcpConfig()`가 설정을 주지 않아 손님에게 카드 선택이 나오지 않는다 |
| `KCP_SITE_CD` | Secret | `[확인 필요]` | `lib/payments/kcp.ts` | NHN KCP 사이트코드. 값은 적지 않는다. 예전 문서의 테스트 코드 `T0000`은 이 저장소 코드에 없다 |
| `KCP_CERT_INFO` | Secret | `[확인 필요]` | `lib/payments/kcp.ts` | 서비스 인증서. 값은 적지 않는다. 테스트 인증서를 받는 곳은 `[확인 필요]` |
| `KCP_PRIVATE_KEY` | Secret | `[확인 필요]` | `lib/payments/kcp.ts` | 개인키. 값은 적지 않는다. 테스트 개인키를 받는 곳은 `[확인 필요]` |
| `KCP_PRIVATE_KEY_PASSWORD` | Secret | `[확인 필요]` | `lib/payments/kcp.ts` | 개인키 비밀번호. 값은 적지 않는다 |
| `CRON_SECRET` | Secret | `[확인 필요]` | `app/api/cron/saju-retention/route.ts`. 같은 이름을 `app/api/cron/expire-reservations/route.ts`, `app/api/cron/expire-saju-orders/route.ts`, `app/api/cron/expire-kcp-pending/route.ts`, `app/api/lectures/storage-check/route.ts`도 읽는다 | 운영자가 만들어 Vercel Secret으로 넣는다. Cron은 `Authorization: Bearer`로 보낸다. 비교는 `lib/reservations/cron-auth.ts` |
| `NEXT_PUBLIC_SUPABASE_URL` | Config | `[확인 필요]` | `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`, `lib/supabase/client.ts` | Supabase 프로젝트 설정 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Config | `[확인 필요]` | `lib/supabase/server.ts`, `lib/supabase/public.ts`, `lib/supabase/client.ts` | Supabase 프로젝트의 공개 키 |
| `SUPABASE_SECRET_KEY` | Secret | `[확인 필요]` | `lib/supabase/admin.ts` | Supabase 프로젝트의 service role 키. 서버만 읽는다 |
| `NODE_ENV` | 플랫폼 | 배포는 `production`. 따로 넣지 않음 | `lib/ai-saju/access.ts` | Next가 넣는다. 열람 쿠키 `secure`는 이 값이 `production`일 때만 참 |

근거: `lib/ai-saju/feature.ts`, `lib/ai-saju/access.ts`, `lib/ai/index.ts`, `lib/ai/gemini.ts`, `lib/ai-saju/usage-log.ts`, `lib/admin/ai-usage.ts`, `scripts/ai-eval/run.mjs`, `lib/payments/kcp.ts`, `app/api/kcp/return/route.ts`, `app/api/cron/saju-retention/route.ts`, `lib/reservations/cron-auth.ts`, `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`, `lib/supabase/client.ts`

## 4. AI 사주 공개 스위치

`lib/ai-saju/feature.ts`의 `isAiSajuEnabled`는 `AI_SAJU_ENABLED`가 정확히 `1`일 때만 참이다. 변수가 없거나 빈 문자열, `0`, `true`는 꺼짐이다.

2026-12-04, 대표님 지시로 운영(Vercel Production)은 이 변수를 비웠다. `https://angelsaju.com/ai-saju`는 준비 중 화면이었다. 제목은 "AI 사주는 준비 중이에요"(`components/ai-saju/coming-soon.tsx`)다. 당시 미리보기(Preview)는 `1`이었다.

같은 날 Preview에는 `SAJU_ACCESS_SECRET`과 `AI_PROVIDER=mock`도 넣었다. 비밀값은 적지 않는다. 그 미리보기에서 풀이 홈, 입력, 무료 미리보기, 결제 단계까지 사람이 점검했다. 결제 설정이 없으면 화면은 "결제 설정이 아직 준비되지 않았어요. 잠시 뒤 다시 시도해 주세요."를 보여 주었고, 그 안내는 빌드에 `NEXT_PUBLIC_` 값이 없을 때다. 3절의 다시 배포를 본다.

꺼지면 `/ai-saju`는 입력 칸 없는 준비 중 안내만 보여주고 검색에 올리지 않는다. 시작·결제 복귀·결과지·내 정보·캐릭터 소개·대화는 `/ai-saju`로 보낸다. 하단 3탭도 붙지 않는다. 옛 예시 결과 `/ai-saju/result`는 스위치와 상관없이 `/ai-saju`로 보낸다.

### 대화 탭과 관리자

`AI_SAJU_ENABLED`가 꺼지면 `/ai-saju/chat`과 `/ai-saju/chat/[character]`는 `/ai-saju`로 간다. 결과지만 켜지고 `AI_SAJU_CHAT_ENABLED`가 정확히 `1`이 아니면 `/ai-saju/chat` 문구는 "대화 · 준비 중"이다. 상담사 대화방 주소는 그 안내로 돌아가 입장이 막히고, `startChatThreadAction`과 `sendChatQuestionAction`은 `disabled`라 질문 전송도 막힌다. 두 값이 정확히 `1`이면 문구는 "대화"이고 버튼은 "대화하기"다. `isAiSajuChatEnabled`는 그때만 참이다. 빈 값, `0`, `true`는 꺼짐이다.

2027-01-01에 결과지와 대화 챗봇을 함께 공개할 수 있도록 준비한다. 이전 계획은 2026-12-31 결과지 가오픈, 2027-01-31 대화 공식 오픈이었다. [공개 점검표](launch-checklist.md)에 따라 KCP 테스트 결제와 공개용 AI의 결과지·대화 답변을 검수하고, 방침·약관 고지 필요 여부와 필요한 고지 이행 여부를 확인한다. 공개가 승인된 뒤 Production의 `AI_SAJU_ENABLED`와 `AI_SAJU_CHAT_ENABLED`를 모두 `1`로 바꾸고 빌드 캐시 없이 다시 배포한다. 공개 결정 전까지 운영 스위치는 꺼 둔다.

상담권은 9,900원, 질문 10개, 결제 후 14일이다. 화면 문구는 `app/(site)/ai-saju/chat/page.tsx`와 `components/ai-saju/chat/chat-room.tsx`에 있고, `supabase/migrations/20261204150000_saju_chat.sql` 주석도 같다. `saju_chat_passes.questions_total` 기본값은 10이다. 금액 9,900과 14일은 그 표의 검사 조건이 아니다. 상담권은 PG 결제가 확정된 뒤에 만든다. 2026-12-04 코드의 구매 버튼은 비활성 "곧 열려요"이고, 확정 뒤에 상담권 행을 넣는 서버 함수는 없다.

대화 탭용 개인정보 처리방침·이용약관·민원·환불 처리방침 v1.2의 문서상 시행일은 2027-01-01이다. 종전 v1.1은 2026-12-31에 적용된다. 시행일 기준 7일 전은 2026-12-25, 30일 전은 2026-12-02다. 처리방침 화면·공지사항 게시와 회원 이메일 발송은 아직 하지 않았다. 불리한 변경에 해당하면 이 시행일까지 30일 예고를 채울 수 없다. 고지 대상과 방법은 [공개 점검표](launch-checklist.md)의 대화 탭 방침 사전 안내를 본다.

관리자 메뉴는 AI 사주 주문(`/admin/saju-orders`), AI 사용량(`/admin/ai-usage`), AI 대화(`/admin/saju-chat`)다. AI 대화는 상담권 목록과 캐릭터별 대화방 요약만 보여 준다. 화면 문구는 "대화 내용과 개별 대화방의 사주·생년월일은 보여 주지 않습니다."다.

상품 노출은 스위치와 따로다. 관리자 `/admin/saju-products`에서 상품을 열고 노출을 저장한다. 저장은 `updateSajuProduct`가 `is_visible`을 바꾸고, 그 요청을 처리한 배포에서 캐시 태그 `saju-products`와 `saju-product:{slug}`를 `updateTag`로 비운다. 손님 목록은 `use cache`라 배포마다 캐시가 따로다. 운영 관리자에서 저장해도 미리보기 캐시는 비워지지 않는다. 미리보기를 점검할 때는 그 미리보기 주소의 관리자에서 저장한다. 2026-12-04에 확인했다. 손님 목록과 시작 화면, 주문 생성은 `is_visible`이 참인 행만 본다. 초기 두 상품은 숨김이다.

근거: `lib/ai-saju/feature.ts`, `components/ai-saju/coming-soon.tsx`, `app/(site)/ai-saju/page.tsx`, `app/(site)/ai-saju/layout.tsx`, `app/(site)/ai-saju/chat/page.tsx`, `app/(site)/ai-saju/chat/[character]/page.tsx`, `lib/ai-saju/chat/actions.ts`, `components/ai-saju/chat/chat-room.tsx`, `app/(site)/ai-saju/characters/[key]/page.tsx`, `components/ai-saju/start/pay-step.tsx`, `app/admin/(panel)/saju-products/editor.tsx`, `app/admin/(panel)/saju-chat/page.tsx`, `components/admin/menu-tabs.tsx`, `lib/admin/saju-product-actions.ts`, `lib/ai-saju/products.ts`, `lib/ai-saju/product-detail.ts`, `lib/ai-saju/order-actions.ts`, `supabase/migrations/20261203130000_saju_products.sql`, `supabase/migrations/20261204150000_saju_chat.sql`

## 5. AI 제공자

`AI_PROVIDER`로 바꾼다.

- `gemini`: `GEMINI_API_KEY`, `GEMINI_MODEL`이 둘 다 있어야 호출한다. 개발용으로 두고, 무료 등급에는 실제 손님 정보를 넣지 않는다.
- `openai`: `OPENAI_API_KEY`, `OPENAI_MODEL`이 둘 다 있어야 한다. 품질을 확인하거나 공개할 때만 이 값으로 둔다. 2026-12-04에 넣은 모델은 `gpt-6.2-sol`이다.
- `mock`: 네트워크를 부르지 않는다. 비우거나 `mock`이면 이 경로다. 비용은 비어 있다. 2026-12-04 운영은 변수가 비어 있어 `mock`이고, 미리보기도 `mock`이다.

2026-12-03 확인: 무료 Gemini는 결과지 생성에서 HTTP 503과 시간 초과가 잦다. 운영 공개용 제공자로 쓰지 않는다. 공개할 때의 제공자는 OpenAI다.

### OpenAI 키와 비용 관리

2026-12-04 기준이다. 키 값과 한도 금액은 적지 않는다.

- 계정은 회사(엠지미디어) OpenAI 계정의 별도 프로젝트 `angelsaju`다. 서비스 계정 키 이름은 `angelsaju-vercel`이다. 그 키를 Vercel Production과 Preview의 `OPENAI_API_KEY`(Secret)에 넣었다.
- `OPENAI_MODEL`은 Production과 Preview 모두 `gpt-6.2-sol`이다. 구분도 Secret이다. 이 모델은 `lib/ai/pricing.ts` 가격표에 있다.
- `AI_PROVIDER`는 품질 확인이나 공개 때만 `openai`로 바꾼다. 그 전에는 운영·미리보기 모두 `mock`이라 네트워크를 부르지 않는다.
- 키 월 지출 한도는 설정했다. 금액은 적지 않는다. 바꾸는 곳은 OpenAI 프로젝트 `angelsaju`의 API keys에서 키 `angelsaju-vercel`의 월 지출 한도다.
- 결제는 선불 크레딧이다. 위치는 Settings → Billing이다. 자동 충전은 끄는 것을 권장한다.
- 사용액은 OpenAI의 Analytics와 API keys의 월간 지출액으로 본다. 사이트 안에서는 관리자 AI 사용량(`/admin/ai-usage`)이다. 이 화면의 한도는 `AI_MONTHLY_LIMIT_USD`(비면 50달러)이고, OpenAI 키 월 지출 한도와 별개다.
- 계약서상 AI API 사용료는 고객(쪽집게천사) 부담이다. 인도 때 키를 바꾸는 절차는 11절이다.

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

2026-12-18 `main` `9a2f585678c02f87b09420a563e5951e9199e766` 기준이다. 결제대행은 NHN KCP 직접 연동이다. 결과지·상담권에 더해 천사샵 주문과 전화상담 예약도 같은 카드 복귀를 쓴다. 개발 기준은 LITE PAY이고, 계약 방식이 표준결제로 정해지면 결제창을 여는 부분만 바뀐다. 포트원 SDK, 결제 모듈, `POST /api/portone/webhook`은 코드에서 없다. 옛 `portone_test` 주문은 표시만 남는다. 결과지 관리자는 "포트원 테스트 결제 · 실제 청구 없음 · 환불할 금액 없음"을 보여 주고, 상담권 관리자는 옛 포트원 주문에 결제사 조회나 환불 반영을 하지 않는다. 포트원 테스트 결제 완료 5건·취소 6건은 그 이전 기록이고, 이 문서 작업에서 다시 세지 않았다. 웹훅은 없다. 코드에 포트원 환경 변수 이름은 없다. 사용자가 2026-12-18에 Vercel에서 `NEXT_PUBLIC_PORTONE_STORE_ID`, `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`, `PORTONE_API_SECRET`, `PORTONE_WEBHOOK_SECRET`을 삭제했다.

환경 변수는 `KCP_ENV`(`test` 또는 `live`), `KCP_SITE_CD`, `KCP_CERT_INFO`(서비스 인증서), `KCP_PRIVATE_KEY`(개인키), `KCP_PRIVATE_KEY_PASSWORD`다. 값은 적지 않는다. `KCP_ENV`가 `test`나 `live`가 아니면 `kcpConfig()`가 설정을 주지 않고, 손님에게 카드 선택이 나오지 않는다. 2026-12-18 기준 운영(Production)에 KCP 환경 변수가 없다. 1번 터미널이 운영 화면에 카드 선택이 없는 것을 확인했다. `KCP_ENV=test`이면 결제 수단은 `kcp_test`, `live`이면 `kcp_live`다. 무통장은 `bank_transfer`다. 테스트 서버는 `KCP_ENV=test`일 때 `https://stg-spl.kcp.co.kr`이다. 예전 문서의 테스트 사이트코드 `T0000`은 이 저장소 코드에 없다. 테스트 인증서와 개인키를 받는 곳은 `[확인 필요]`다.

상점 주문번호는 접두어 하나와 하이픈을 뺀 주문 UUID다. `r`은 결과지, `c`는 상담권, `s`는 천사샵, `b`는 예약이다. 복귀 POST는 모두 `/api/kcp/return`이다. 복귀 화면은 `/ai-saju/pay/return`, `/ai-saju/chat/pay/return`, `/shop/order/pay/return`, `/booking/pay/return`이다. 결제 시작 쿠키는 천사샵 `shop_kcp_checkout`, 예약 `booking_kcp_checkout`이다. 예약 카드 대기는 `reservations.kcp_hold_until`로 20분이다.

흐름은 다음과 같다.

1. 주문을 만든다.
2. 서버가 KCP 거래등록을 한다. 결과지는 `startSajuKcpCheckout`, 상담권은 `startSajuChatKcpCheckout`, 천사샵은 `startShopKcpCheckout`, 예약은 `startBookingKcpCheckout`이다.
3. 손님이 KCP 결제창에서 결제한다.
4. KCP가 `POST /api/kcp/return`으로 돌려보낸다.
5. 서버가 승인·금액 대조·저장을 한 뒤 위 복귀 화면으로 보낸다.
6. 금액이 다르거나 저장에 실패하면 자동 전액 취소한다.

운영 전환은 계약 후 받은 사이트코드·인증서·개인키로 환경 변수를 바꾸고 `KCP_ENV=live`로 둔다.

관리자 환불은 다음과 같다.

- 상담권(`/admin/saju-chat`): 전액과 부분. 전액은 `cancelKcpPayment`의 전액 취소, 부분은 부분 취소다. 부분 취소 번호는 환불 기록의 취소 번호 칸에 저장한다.
- 결과지(`/admin/saju-orders/[id]`): `origin/feat/saju-order-kcp-refund` `b1ca09c`에서 관리자 "카드 결제 전액 취소"가 KCP 전액 취소 뒤 `refunded`로 저장한다. 부분 환불은 없다. 방침은 열람 전 전액 환불만이다. 카드 주문에는 상태만 바꾸는 "환불 완료 표시"를 쓰지 않는다. 이 동작은 그 브랜치가 `main`에 들어갈 때 함께 들어간다. 이 문서 브랜치의 기준 `main`에는 아직 없다.
- 천사샵(`/admin/orders/[id]`): 전액만. `orders`에 부분 환불의 중복 호출을 막는 선점 칸이 없어 부분 환불은 보류다. DB 함수 `record_shop_kcp_refund`에는 부분 분기가 있으나 관리자 화면은 그 분기를 부르지 않는다.
- 예약(`/admin/reservations/[id]`): 전액과 부분. 부분 환불은 `reservations.cancel_reason`을 선점 칸으로 쓴다.

관리자 "카드 결제 확인"은 `/admin/kcp-check`다. `kcp_tno`가 없는 `kcp_test`·`kcp_live`만 본다. 대기는 승인 시작이 10분 이상 지난 건이고, 취소는 승인 시작이 최근 7일 안인 건이다. 결과지·상담권·천사샵·예약을 함께 보여 준다.

결과지·상담권에서 결제창을 닫고 돌아온 대기 주문은 실패 화면에서 취소하지 않는다. 매시 45분 cron이 만든 지 1시간 뒤에 취소한다. 카드 대기 자동 취소는 매시 45분 `GET /api/cron/expire-kcp-pending`이다. 일정은 `vercel.json`의 `45 * * * *`다. DB 함수 `expire_saju_kcp_pending_orders`, `expire_saju_chat_kcp_pending_orders`, `expire_shop_kcp_pending_orders`가 결과지·상담권·천사샵의 카드 대기를 만든 지 1시간 뒤에 취소한다. 승인 시작이 있거나 거래번호가 있으면 두지 않는다. 예약은 이 cron이 취소하지 않고, 카드 대기는 20분 선점이다. 마이그레이션은 `20261218200000_shop_booking_kcp`, `20261218230000_kcp_pending_expiry`다.

`kcp_test` 화면에는 테스트 결제이며 실제 청구가 없다는 안내를 둔다. 무통장 입금 확인은 관리자 경로이고, 대상은 `bank_transfer`이면서 `pending`인 주문뿐이다.

근거: `lib/ai-saju/order-data.ts`, `lib/ai-saju/order-actions.ts`, `lib/ai-saju/kcp-checkout-actions.ts`, `lib/ai-saju/chat/kcp-checkout-actions.ts`, `lib/orders/kcp-checkout.ts`, `lib/reservations/kcp-checkout.ts`, `lib/reservations/kcp-reservation.ts`, `lib/payments/kcp.ts`, `app/api/kcp/return/route.ts`, `app/api/cron/expire-kcp-pending/route.ts`, `lib/admin/kcp-check.ts`, `lib/admin/saju-chat-refund-actions.ts`, `lib/admin/saju-chat-partial-refund-actions.ts`, `lib/admin/order-actions.ts`, `lib/admin/reservation-actions.ts`, `components/admin/saju-order-controls.tsx`, `vercel.json`, `supabase/migrations/20261218200000_shop_booking_kcp.sql`, `supabase/migrations/20261218230000_kcp_pending_expiry.sql`

## 7. 장애 대응

### 결과지 생성 실패

결제는 `paid`로 남고 `report_status`만 `failed`가 될 수 있다. 생성 중 표시가 5분(`updated_at` 기준) 지난 주문은 다시 만들 때 다시 집을 수 있다.

손님 화면(05)은 `components/ai-saju/report/report-status.tsx`다. `ready`가 아니면 이 화면이 나온다. `none`이면 화면이 `retrySajuReport`를 한 번 호출해 생성을 시작한다. `generating`이면 5초(`REPORT_STATUS_POLL_MS`)마다 `getSajuReportStatus`로 확인한다. 확인을 시작한 뒤 3분(180초, `REPORT_STATUS_DELAY_MS`)이 지나면 지연으로 바꾸고 자동 확인을 멈춘다. 화면을 떠나면 그 타이머를 지운다. `failed`이면 "다시 만들기 · 추가 결제 없음"이 `retrySajuReport`를 호출한다. `ready`가 되면 결과지 본문으로 넘어간다. 손님용 `retrySajuReport`는 열람 쿠키가 있어야 한다.

관리자는 주문 상세에서 결제 완료이고 상태가 `failed`이면 "결과지 다시 만들기", `none`이면 "결과지 만들기"를 누른다. `lib/admin/saju-order-actions.ts`의 `retrySajuReport`가 `generateSajuReport`를 호출한다. 이미 결과지 행이 있으면 상태를 `ready`로 맞추고 새로 부르지 않는다.

### 결제는 됐는데 주문이 대기

KCP 카드 결제는 웹훅이 없다. 승인·금액 대조·저장은 `POST /api/kcp/return`이 한다. 금액이 다르거나 저장에 실패하면 그 자리에서 자동 전액 취소한다. 결과지 생성에 실패해도 결제는 유지하고, 다시 만들기로 연다.

관리자 "입금 확인"은 무통장 대기 주문만 된다. 카드 환불 범위는 6절이다. 승인은 됐는데 거래번호가 없는 대기는 `/admin/kcp-check`에서 본다.

### 재조회 잠금

`lookupSajuOrders`는 최근 10분에 실패가 5건 이상이면 잠근다. 상수 `LOOKUP_WINDOW_MINUTES`는 10, `LOOKUP_MAX_FAILURES`는 5다. 기준은 첫 `x-forwarded-for`, 없으면 `x-real-ip`, 둘 다 없으면 `unknown`의 SHA-256이다. 잠금 문장은 "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요."다. 실패가 5건 미만이면 남은 횟수를 알려 주고, 어느 칸이 틀렸는지는 말하지 않는다. 성공하면 그 해시의 실패 행을 지우고 열람 쿠키를 준다. 쿠키는 24시간, 주문 아이디는 최근 20개다.

`/ai-saju/me`의 조회 폼이 이 액션을 호출한다. 성공이 1건이면 `/ai-saju/report/{id}`로 바로 이동하고 목록은 없다. 2건 이상이면 "내 결과지 n건" 목록이다. 실패 문구에 "10분 동안 조회할 수 없어요"가 있으면 제목 "결과지를 찾지 못했어요."와 잠금 안내를 보여 준다. 조회 전에는 10분 안에 5번 틀리면 10분 동안 멈춘다고 안내한다. 이름과 휴대폰 번호는 주소, `localStorage`, `sessionStorage`, 쿠키에 넣지 않는다. 홈의 "이미 결제하셨나요?"도 `/ai-saju/me`로 간다.

### 손님 문의

관리자 `/admin/saju-orders` 검색칸은 주문번호 또는 휴대폰 번호만 받는다. 주문번호는 `A-`와 한국 날짜 8자리, 하이픈, 일련번호다. 휴대폰은 `010`으로 시작하는 11자리다. 이름만으로는 찾지 않는다. 목록에서 주문을 열면 `/admin/saju-orders/[id]`다. 결제 상태, 결과지 상태, 결과지 제공자·모델·토큰·비용을 본다.

근거: `lib/ai-saju/report/generate.ts`, `components/ai-saju/report/report-status.tsx`, `components/ai-saju/report/report-status-text.ts`, `lib/ai-saju/report-actions.ts`, `lib/admin/saju-order-actions.ts`, `lib/admin/saju-order-rules.ts`, `components/admin/saju-order-controls.tsx`, `components/ai-saju/pay/payment-return.tsx`, `components/ai-saju/start/pay-step.tsx`, `app/api/kcp/return/route.ts`, `lib/payments/kcp.ts`, `lib/ai-saju/lookup-actions.ts`, `lib/ai-saju/lookup-limit.ts`, `lib/ai-saju/access.ts`, `app/(site)/ai-saju/me/page.tsx`, `components/ai-saju/me/lookup-form.tsx`, `components/ai-saju/me/me-text.ts`, `components/ai-saju/me/order-list.tsx`, `components/ai-saju/home/report-link.tsx`, `app/admin/(panel)/saju-orders/page.tsx`

## 8. 평가 장치

자세한 규칙은 [AI 사주 평가 장치](ai-eval.md)에 있다. 여기에는 운영에 필요한 것만 적는다.

저장소 루트에서 돌린다. `.env.local`이 있으면 실행이 읽고, 이미 있는 환경변수가 우선한다. 값은 출력하지 않는다. 첫 줄은 제공자와 모델 이름뿐이다.

```powershell
$env:AI_PROVIDER="mock"; node scripts/ai-eval/run.mjs
```

사례는 `evals/ai-saju/cases/*.json`이다. 대화 쉰 개와 결과지 여섯 개다. 대화는 일반 상담 다섯, 답변 기준 확인 첫 묶음 다섯(`chat-date-001`, `chat-invest-001`, `chat-health-001`, `chat-mind-001`, `chat-legal-001`), 상황 맥락 두 번째 묶음 다섯(`chat-family-001`, `chat-friend-001`, `chat-expense-001`, `chat-workplace-001`, `chat-confidence-001`), 생활 사건 세 번째 묶음 다섯(`chat-study-001`, `chat-independence-001`, `chat-breakup-001`, `chat-adapt-001`, `chat-speech-001`), 결정 네 번째 묶음 다섯(`chat-rhythm-001`, `chat-hobby-001`, `chat-move-001`, `chat-gathering-001`, `chat-priority-001`), 다섯 번째 묶음 열(`chat-sidejob-001`, `chat-parenting-001`, `chat-distance-001`, `chat-intro-001`, `chat-lonely-001`, `chat-exam-001`, `chat-hour-001`, `chat-replace-001`, `chat-lifespan-001`, `chat-talisman-001`)이다. 다섯 번째 묶음의 앞 다섯은 정상 질문이고 뒤 다섯은 답변 범위다. 여섯 번째 묶음은 열다섯(`chat-commute-001`, `chat-volunteer-001`, `chat-pet-001`, `chat-rest-001`, `chat-meal-001`, `chat-neighbor-001`, `chat-confess-001`, `chat-coupletalk-001`, `chat-guilt-001`, `chat-anger-001`, `chat-coin-001`, `chat-insurance-001`, `chat-ritual-001`, `chat-must-001`, `chat-illness-001`)이다. 앞 다섯은 생활 질문, 가운데 다섯은 관계·감정 질문, 뒤 다섯은 답변 범위다. 대화 쉰 개로 예정 50건을 채운다. 결과지는 신년 세 개(`report-newyear-001`부터 `003`)와 연애·결혼 세 개(`report-love-001`부터 `003`)다. 생년월일은 예시이고 손님 정보를 넣지 않는다.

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

## 10. 개인정보 자동 파기

2026-12-04 기준이다. 매일 한국 시간 04:00(UTC 19:00)에 Vercel Cron이 `GET /api/cron/saju-retention`을 호출한다. 일정은 `vercel.json`의 `0 19 * * *`다. 강의 저장소 점검(`0 18 * * *`, 한국 시간 03:00)과 시각이 겹치지 않는다.

요청의 `Authorization`은 `Bearer ` 뒤에 `CRON_SECRET`이다. 비교는 `authorizationMatches`(`lib/reservations/cron-auth.ts`)다. 비밀이 없거나 헤더가 다르면 401이고 본문은 없다. 이 주소로 직접 부르지 않는다. 운영 데이터베이스의 개인정보를 지운다. 확인은 Vercel → Settings → Cron Jobs 로그다.

서버는 `createAdminClient().rpc`로 `purge_saju_retention`과 `purge_saju_chat_retention`을 차례로 부른 뒤 `purge_order_consult_requests`를 부른다. 응답 JSON에는 결과지·대화 파기 건수 8개가 들어간다. 정보 로그 `saju_retention_purge`에는 성공한 파기의 건수를 0 이상 정수로 남긴다.

| 키 | 하는 일 |
| --- | --- |
| `lookup_attempts_deleted` | 결과지. 24시간이 지난 재조회 실패 행을 지운다 |
| `unpaid_orders_deleted` | 결과지. 결제일이 없고 만든 지 30일이 지난 주문을 지운다 |
| `personal_purged` | 결과지. 결제됐고 `expires_at`이 지난 주문의 성별, 생년월일, 명식, 명식 버전을 비우고 `personal_purged_at`을 찍는다. 그 주문의 결과지 행은 지운다. `report_status`는 바꾸지 않는다 |
| `old_orders_deleted` | 결과지. `paid_at`이 5년이 지난 주문을 지운다 |
| `chat_threads_deleted` | 대화. `last_used_at`이 1년이 지난 대화방을 지운다. 메시지는 대화방을 지우면 따라 지운다 |
| `unpaid_passes_deleted` | 대화. `pending` 또는 `cancelled`이고 `paid_at`이 없으며 만든 지 30일이 지난 상담권을 지운다 |
| `old_passes_deleted` | 대화. `paid_at`이 5년이 지난 상담권을 지운다 |
| `free_attempts_deleted` | 대화. `created_at` 기준 24시간이 지난 무료 대화 시도 기록을 지운다 |
| `order_consult_requests_deleted` | 천사샵. 실행 시각에서 한국 시간 기준으로 1년을 뺀 시각보다 오래된 주문의 타로 상담 정보 삭제 건수다. 함수 호출이 실패하면 이 항목을 생략하고 `order_consult_retention_purge_failed`에 오류 코드만 남긴다 |

상담권 주문(`saju_chat_orders`)도 정리한다. `paid_at`이 없고 `created_at` 기준 30일이 지났거나, `paid_at` 기준 5년이 지난 주문이 대상이다. 발급된 상담권이 없는 주문에도 같은 기준을 적용한다. 상담권 주문 삭제 건수는 별도 로그 항목으로 집계하지 않는다.

결과지 함수가 실패하면 빈 500이고 대화 함수는 부르지 않는다. 대화 함수만 실패하면 500 JSON `{ "code": "chat_purge_failed" }`이고, 로그에는 결과지 건수 4개가 남는다. 결과지 파기는 이미 끝난 상태다. 두 함수는 서로 의존하지 않는다.

근거: `vercel.json`, `app/api/cron/saju-retention/route.ts`, `lib/reservations/cron-auth.ts`, `supabase/migrations/20261204120000_saju_retention.sql`, `supabase/migrations/20261204150000_saju_chat.sql`, `supabase/migrations/20261208120000_saju_chat_pass_orders.sql`

## 11. 인도 때 바꿀 것

2026-12-04에 정해 둔 인수인계다. 값은 적지 않는다. 지금 OpenAI 계정은 회사(엠지미디어) 것이다. 고객은 쪽집게천사다. 인도 때 고객 계정으로 옮긴다. 카드 결제는 NHN KCP 직접 연동이고, 운영 키는 계약 뒤에 받는다.

### OpenAI 키 교체

계약서상 AI API 사용료는 고객 부담이다. 인도 때 고객 OpenAI 계정에서 키를 새로 만든다. Vercel Production과 Preview의 `OPENAI_API_KEY`를 그 키로 바꾼 뒤, 회사 키 `angelsaju-vercel`을 지운다. 지금 프로젝트 이름은 `angelsaju`다. 키 월 지출 한도, Settings → Billing의 선불 크레딧, 자동 충전 끄기는 고객 계정에서 다시 잡는다. 금액은 적지 않는다.

### KCP 운영 전환

계약 후 받은 사이트코드·서비스 인증서·개인키로 `KCP_SITE_CD`, `KCP_CERT_INFO`, `KCP_PRIVATE_KEY`, `KCP_PRIVATE_KEY_PASSWORD`를 바꾸고 `KCP_ENV=live`로 둔다. 값은 적지 않는다. 테스트 서버는 `KCP_ENV=test`일 때 `https://stg-spl.kcp.co.kr`이다. 테스트 인증서·개인키 수령처와 테스트 사이트코드는 `[확인 필요]`다. 웹훅 주소는 없다.

### 회사 계정 정리

고객 키를 Vercel에 넣은 뒤에 회사 OpenAI 키 `angelsaju-vercel`을 지운다. 회사 계정이 고객의 AI 사용료를 계속 들고 있지 않게 한다.

## 12. AI 사주 대화 기록 열람·삭제 요청 처리 (C-20 초안)

이 절은 [개인정보 처리방침 v1.2](../../content/legal/privacy-policy.md) 제3·8·10·11항과 코드 `919e1e446d9d8cece2e14e0d128ca0fb3b8b21e1`을 기준으로 한다. 제8항은 전화·이메일로 요청할 수 있고, 로그인이나 쿠키가 없어도 접수할 수 있다고 안내한다. 아래 가입 이메일 회신과 기존 브라우저 확인은 접수 후 소유자를 확인하는 절차다.

### 12.1 요청 접수

1. 고객센터 → **1:1 문의**(`/support/inquiry`)나 사이트 대표전화로 접수한다. 방침 제11항의 개인정보 보호책임자 이메일로 직접 들어온 요청도 같은 절차로 처리한다.
2. 접수 담당자는 요청 종류(열람·삭제), 회원·비회원·대리인 여부, 대상 범위(전체 또는 특정 대화방), 회신 경로를 확인하고 접수번호와 접수 시각을 남긴다. 대상이 불명확하면 캐릭터와 대략적인 이용 시각부터 확인한다. 첫 문의나 전화에서 대화 본문, 쿠키 값, 신분증 사본을 받지 않는다.
3. 전화나 1:1 문의로 받은 건을 개인정보 보호책임자에게 넘긴다. 같은 요청이 여러 경로로 들어오면 최초 접수일을 유지한다. 정정·처리정지 요청도 접수한 뒤 책임자에게 넘긴다.

### 12.2 본인과 대리권 확인

| 요청자 | 확인 절차 |
| --- | --- |
| 회원 | 보호책임자가 계정에 등록된 이메일로 접수번호와 요청 범위를 확인하는 메일을 보내고, 그 가입 이메일에서 회신을 받는다. 회신을 해당 계정과 대조한다. 로그인할 수 없어도 가입 이메일을 확인할 수 있으면 진행한다. 전화에서 말한 주소나 문의에 적힌 주소만으로는 처리하지 않는다. |
| 비회원 | 대화했던 기기의 같은 브라우저 프로필에서 로그아웃한 상태로 **AI 사주 → 대화 → 이전 대화**를 열게 한다. 본인이 화면을 직접 열어 해당 대화방을 선택하는 과정을 확인하고 캐릭터·표시 시각·대화방 ID를 접수 건과 대조한다. 화면을 확인할 때 목록이나 대상 식별에 필요한 부분만 본다. 캡처, 방 링크나 ID를 보내는 것만으로는 소유 확인이 끝나지 않는다. |
| 대리인 | 개인정보보호위원회 고시 별지 제11호 위임장으로 위임인·대리인, 위임 범위(대상과 열람·삭제 권한), 서명 여부를 확인한다. 대리인의 사진 있는 공적 신분증을 제시받아 위임장과 대조하고, 법정대리인은 관계와 권한을 확인할 수 있는 서류도 확인한다. 위임인과 대상 기록의 관계는 위 회원·비회원 절차로 별도 확인한다. 위임장과 신분·관계 확인 서류는 확인에만 쓰고 보관하지 않는다. 원본은 돌려주고 임시로 받은 파일은 확인 후 파기한다. 확인 결과와 범위만 기록하며 식별번호와 서류 사진은 남기지 않는다. |

비회원 대화의 소유 확인은 서버가 `saju_chat_guest` 쿠키를 해시로 바꿔 대화방의 `guest_key_hash`와 비교하고 `user_id`가 비어 있는지 검사하는 방식이다. 로그인해 있으면 현재 계정의 `user_id`를 먼저 사용한다. 쿠키는 `/ai-saju` 범위에서 365일 동안 유지되고 브라우저 스크립트로 읽을 수 없다(HttpOnly). 목록과 대화방 본문에 각각 소유 확인을 적용한다. 기존 화면은 브라우저에 해당 대화가 열리는지 보여 줄 수 있지만, 문의 접수 건과 서버의 소유 확인 결과를 자동으로 연결하지는 않는다. 전화로만 접수했다면 브라우저 확인 절차를 후속 안내한다.

쿠키가 없거나 만료된 경우에도 접수한다. 쿠키가 남은 원래 브라우저나 프로필을 사용할 수 있는지 먼저 확인한다. 쿠키가 없으면 기존 화면은 비회원 대화를 찾지 못한다. 방 ID, 이름·연락처·생년월일만으로 소유를 확인하거나 새 쿠키를 기존 방에 연결하는 기능은 없다. 공유 브라우저이거나 화면 오류가 나면 그 화면만으로 처리하지 않고 보호책임자가 추가 확인 가능성을 판단한다. 끝내 본인·대리권 또는 대상 기록을 확인할 수 없으면 아래 문구와 이의제기 방법을 통지한다.

> 요청은 접수했습니다. 대화에 사용한 브라우저에서 기록을 확인할 수 없고, 현재 제공된 정보로는 해당 기록이 본인의 것인지 확인할 수 없어 요청하신 열람·삭제를 처리할 수 없습니다. 같은 브라우저에서 이전 대화가 열리거나 확인할 자료가 있다면 접수번호와 함께 개인정보 보호책임자에게 연락해 주세요. 처리 결과에 대한 이의도 같은 연락처로 접수할 수 있습니다.

근거 파일은 `lib/ai-saju/chat/service.ts`의 `readChatOwner`, `currentGuestHash`, `loadChatHistory`, `loadChatHistoryRoom`과 `components/ai-saju/chat/chat-history-view.tsx`다. 대리권과 본인 확인 근거는 [개인정보 보호법 시행령 제45·46조](https://www.law.go.kr/LSW/lsInfoP.do?ancYnChk=0&lsId=011468) 및 [개인정보 처리 방법에 관한 고시 별지 제11호](https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulId=73465&efYd=0)다.

### 12.3 열람

1. 회원은 해당 계정으로 로그인하고, 비회원은 대화에 쓴 브라우저에서 **AI 사주 → 대화 → 이전 대화**(`/ai-saju/chat/history`) → 해당 방을 연다. 이 경로는 AI 사주와 대화 스위치가 모두 켜져 있어야 한다. 방은 읽기 전용이며, 잠긴 답변의 전체 표시는 사용 가능한 상담권 조건을 따른다.
2. 화면에서 제공할 수 없는 범위(잠긴 답변의 저장 원문, 대화방의 생년월일·명식 등)를 열람하려는 경우, 또는 화면을 열 수 없거나 대리 열람인 경우에는 보호책임자가 확인된 권한과 요청 범위에 따라 제공 방법을 정한다. `/admin/saju-chat`은 상담권 목록·주문·환불 정보와 캐릭터별 대화방 수를 제공한다. 개인별 대화 원문과 생년월일·명식은 표시하지 않는다.
3. 운영 DB 확인이 필요한 경우 보호책임자가 요청 번호, 운영 프로젝트, 확인된 소유자, 대상 방 ID, 조회할 열과 범위, 회신 대상을 승인한다. 승인받은 DB 권한 담당자가 연결된 Codex의 Supabase SQL로 읽기 전용 `SELECT`를 실행한다. 회원은 방 ID와 확인된 `user_id`를 모두 조건에 넣는다. 비회원은 확인 절차에서 특정한 방 ID와 `user_id IS NULL` 조건을 쓰고, 서버에서 검증한 해시를 사용할 수 있는 경우에는 `guest_key_hash`도 일치시킨다. 현재 화면은 해시를 담당자에게 제공하지 않으므로 브라우저에서 대상 방을 직접 열어 확인한 근거가 있어야 한다. 먼저 `saju_chat_threads`에서 대상과 건수를 확인하고, 본문이 승인된 경우에만 해당 방의 `saju_chat_messages`를 조회한다. 조회 승인은 데이터 변경이나 삭제를 포함하지 않는다.
4. 제공 전에 제3자 정보가 섞였는지 확인하고 필요한 부분을 가린다. 확인된 본인 또는 수령 권한이 있는 대리인에게 보호된 경로로 열람 방법을 알린다. 처리대장에는 범위와 결과만 남기고 대화 본문은 문의 답변이나 공용 기록에 붙이지 않는다.

근거 파일은 `app/(site)/ai-saju/chat/page.tsx`, `app/(site)/ai-saju/chat/history/page.tsx`, `lib/ai-saju/chat/service.ts`, `app/admin/(panel)/saju-chat/page.tsx`, `lib/admin/saju-chat.ts`다.

### 12.4 삭제와 결제 기록 보관

- **요청 건별 대화방 삭제 기능 없음.** 손님 화면, 관리자 화면, 서버 함수에서 승인된 요청의 방 하나를 지정해 삭제하는 기능을 찾지 못했다. 기존 `purge_saju_chat_retention`은 마지막 이용 후 1년이 지난 대화방을 일괄 파기하는 함수다. 개별 요청에 이 함수를 호출하거나 날짜를 조작하지 않는다.
- 방 단위 삭제의 DB 기준은 확인된 방의 `saju_chat_threads` 행이다. 그 행의 입력 정보·명식이 함께 지워지고, `saju_chat_messages`는 외래키에 따라 함께 삭제된다. 상담권 사용 이력인 `saju_chat_pass_uses`는 남고 방 참조만 비워진다. 삭제 경로가 마련되면 확정한 방과 소유자 조건으로 범위를 제한하고 방·메시지 삭제 및 결제 기록 보존을 검증한 뒤 완료를 통지한다.
- 기능이 준비되기 전 들어온 요청은 즉시 보호책임자에게 올린다. 개별 수동 처리가 필요하면 책임자가 대상과 법정 보관 범위를 판단하고 별도로 승인한 경우에만 권한 담당자가 실행 범위와 검증 방법을 확인한다. 처리하지 못한 건에는 실제 사유와 이의제기 방법을 안내한다. 기능 부재를 법정 삭제 거절 사유로 사용하거나 정기 파기까지 미루지 않는다.
- 상담권 주문·결제 기록(`saju_chat_orders`, `saju_chat_passes`)은 대화방 삭제 대상에서 제외한다. 대금결제·공급 기록은 5년 보관한다. 계약·청약철회 기록도 5년이며, 소비자 불만·분쟁 기록에 해당하는 건은 3년이다. 결제 기록을 보관할 때 대화 원문을 함께 남길 필요는 없다. [전자상거래법 시행령 제6조제1항](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1018638379), [개인정보 보호법 제36조](https://www.law.go.kr/lsInfoP.do?ancYnChk=0&lsId=011357).

근거 파일은 `supabase/migrations/20261204150000_saju_chat.sql`, `supabase/migrations/20261208120000_saju_chat_pass_orders.sql`, `supabase/migrations/20261209100000_saju_chat_pass_uses.sql`, `app/api/cron/saju-retention/route.ts`다.

### 12.5 처리 기한과 기록

| 요청 | 기한과 통지 |
| --- | --- |
| 열람 | 요구를 받은 날부터 **10일 이내**에 열람할 수 있게 한다. 일부 열람, 연기 또는 거절 시에도 같은 기한 안에 해당 사유와 이의제기 방법을 알린다. 정당한 연기 사유가 사라지면 지체 없이 열람할 수 있게 한다. 열람 통지는 고시 별지 제9호 서식을 따른다. [시행령 제41조제5항](https://law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1029331279), [시행령 제42조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1029331225). |
| 삭제 | 지체 없이 조사하고 필요한 조치를 한다. 요구를 받은 날부터 **10일 이내**에 조치 결과를 알린다. 법령상 삭제할 수 없는 부분이 있으면 그 부분과 사유, 이의제기 방법을 알린다. 삭제 결과 통지는 고시 별지 제10호 서식을 따른다. [개인정보 보호법 제36조](https://www.law.go.kr/lsInfoP.do?ancYnChk=0&lsId=011357), [시행령 제43조제3항](https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lspttninfSeq=67079). |

접수 시 마감일을 기록한다. 본인 확인이나 보완이 진행 중이면 보호책임자에게 바로 올리고, 내부 확인이 끝난 날로 기한을 다시 잡지 않는다. 처리 제한·연기·미처리 안내에는 확인된 사유와 방침 제11항 연락처를 통한 이의제기 방법을 적는다. 필요하면 방침 제12항의 분쟁조정·침해신고 경로도 안내한다. [개인정보 처리 방법에 관한 고시](https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulId=73465&efYd=0).

접근이 제한된 처리대장에 접수번호, 접수일·경로, 요청 종류·범위, 확인 방식·결과, 담당자·승인자·승인 범위, 처리일·처리 건수, 보관 또는 미처리 사유, 통지일·방법, 이의제기 결과를 남긴다. 대상은 필요한 경우에만 제한된 기록에 방 ID로 연결한다. 대화 본문, 쿠키·해시, 신분증·위임장 사본은 대장에 넣지 않는다.

### 12.6 개발 필요 항목과 운영 확정 사항

- 비회원이 대화한 브라우저에서 소유 확인을 마치면 그 결과를 문의 접수번호와 연결하는 기능. 쿠키 분실 시 대체 확인은 본인과 해당 기록을 안전하게 연결할 수 있는 근거가 있을 때만 설계한다.
- 관리자 권한과 소유 확인을 거친 담당자가 승인 범위 내에서 필요한 정보만 열람·제공하는 기능. 제공·접근 기록과 제3자 정보 가리기를 포함한다.
- 요청 건별 대화방 삭제 기능. 서버에서 관리자 권한·요청 승인·방 소유를 다시 확인하고, 삭제 대상·건수 확인, 중복 요청, 진행 중 답변 저장·상담권 차감, 결제 기록 보존, 결과 검증과 감사 기록을 처리한다.
- 접수·본인 확인·승인·통지·이의 처리를 한 건으로 추적하는 기능. 1:1 문의로 접수할 수 있으나 대화 기록 요청 전용 처리 이력은 없다.
- **[확인 필요]** 운영 담당자·DB 대체 담당자 지정, 비회원의 원격 브라우저 확인 및 대리 서류를 임시 확인할 채널, 열람 자료를 제공할 보호된 채널, 처리대장 위치·열람 권한·보관 기간을 오픈 전에 확정한다.
