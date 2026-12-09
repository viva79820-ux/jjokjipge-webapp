# 2027-01-01 AI 사주 공개 당일 절차서 초안

대상은 `viva79820-ux/jjokjipge-webapp` 운영 사이트 `https://angelsaju.com`이다. 기준 코드는 `2967688f62f178afbbb6a16fb2d03788ee5f6f2d`다. 시간은 한국 시간으로 기록한다. 아래의 **확인 필요**는 공개 전 담당자가 확인할 항목이다.

## 1. 공개 전 확인

| 항목 | 확인 화면과 기준 |
| --- | --- |
| 공개 스위치 | Vercel 프로젝트 → Settings → Environment Variables → Production. `AI_SAJU_ENABLED`는 풀이와 내 정보를 열고, 대화방과 질문 전송은 `AI_SAJU_CHAT_ENABLED`까지 켜야 열린다. 켜짐 조건은 `lib/ai-saju/feature.ts`를 따른다. 운영 설정과 적용된 배포는 **확인 필요**. |
| 결과지 상품 | `/admin/saju-products`에서 신년운세(`newyear`), 연애·결혼 사주(`love-marriage`), 정통 종합사주(`traditional-saju`)의 이름·가격·노출 배지를 확인한다. 공개 목록·시작 화면·신규 주문에 `saju_products.is_visible`이 적용된다. 근거는 `lib/ai-saju/products.ts`, `product-detail.ts`, `order-actions.ts`다. 현재 운영 노출 상태는 **확인 필요**. |
| 천사샵 타로 | `/admin/shop-products`에서 청남보살·토닥이·다시봄에 연결된 상품을 확인한다. AI 사주 화면의 타로 링크는 천사샵 상품이 공개(`is_published`) 상태이고 품절(`is_sold_out`)이 아닐 때 나온다. 근거는 `lib/ai-saju/tarot-products.ts`, `lib/products/data.ts`다. 코드에서 확인한 범위는 결과지 3종, 타로 연결 3개, 별도 대화 상담권 구매 흐름이다. 당일 공개할 **상품 5개의 명단과 각각의 운영 상태는 확인 필요**. |
| AI 상담사 이름 | `/admin/saju-characters`에서 저장된 이름을 보고 `/ai-saju`와 `/ai-saju/chat`에서 같은 이름과 AI 표시를 확인한다. 코드 기본 이름은 마고할머니, 선녀보살, 토닥이(마음천사), 청남보살, 쪽집게도사, 다시봄(재회천사)이다. 저장된 이름이 기본 이름보다 우선한다. 근거는 `lib/ai-saju/character-names.ts`다. 최종 운영 표기는 **확인 필요**. |
| 방침과 약관 | `/privacy`, `/terms`, `/refund-policy`에서 개인정보 처리방침·이용약관·민원·환불 처리방침 v1.2와 2027년 1월 1일 시행일을 확인한다. 원문은 `content/legal/`에 있다. 처리방침과 이용약관에 적힌 7일·30일 예고 기준과 불리한 약관 변경 시 회원 이메일 안내 기준을 확인한다. 변경 유형, 게시·발송 이력, 당일 적용 여부는 **확인 필요**. 필요한 고지가 충족되지 않았으면 공개를 보류한다. |
| 결제 | 기준 코드의 결과지 주문 수단은 `portone_test`다. `confirmSajuPayment`는 포트원 결제 확인 단계에서 이 수단을 검사하고, 화면에도 테스트 결제를 표시한다. 상담권은 같은 포트원 결제창 설정을 사용한다. 실제 운영 채널과 결제 검수 결과는 **확인 필요**. |

실결제 전환을 선택하면 PG 계약 및 실연동 채널 준비 여부와 함께 `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`, `PORTONE_WEBHOOK_SECRET`, `NEXT_PUBLIC_PORTONE_STORE_ID`, `PORTONE_API_SECRET`의 적용 대상을 확인한다. 결제 알림 주소는 `/api/portone/webhook`이다. 결과지 주문 수단·서버 검증·관리자 표시와 테스트 결제 화면 문구도 변경 대상이다. 환경변수 교체만으로 실결제 전환을 완료할 수 없다. 전환 코드, 운영 채널·웹훅, 실결제 검수는 **확인 필요**. 근거는 `lib/payments/portone-client.ts`, `lib/payments/portone.ts`, `app/api/portone/webhook/route.ts`, `lib/ai-saju/order-data.ts`, `lib/ai-saju/order-actions.ts`다.

## 2. 공개 순서

| 순서 | 담당 | 확인 화면과 통과 기준 |
| --- | --- | --- |
| 1. 공개 범위 승인 | 사용자 | 1절의 공개 상품 5개, 상담사 이름, 고지 이력, 결제 모드와 검수 결과를 확인한다. 풀이·대화 공개 범위와 시작 시각, 이상 발생 시 중단·환불 담당을 정한다. 해소되지 않은 항목이 공개에 필요하면 해당 범위를 보류한다. |
| 2. 상품과 이름 확인 | 1번 | `/admin/saju-products`, `/admin/shop-products`, `/admin/saju-characters`에서 승인 목록과 일치시킨다. 상품별 변경 전 상태와 당일 목표를 기록한다. 공개 대상으로 승인된 결과지는 ‘노출’, 타로는 ‘공개’ 및 판매 가능 상태인지 확인한다. 천사샵 상품을 공개하면 AI 사주 스위치가 닫혀 있어도 `/shop`에서 판매될 수 있으므로 천사샵 공개 시점도 확인한다. |
| 3. 운영 설정과 재배포 | 사용자, 1번 | 사용자가 Vercel Production에서 승인한 공개 스위치를 켠다. 1번은 승인한 커밋으로 기존 빌드 캐시 없이 운영 재배포를 실행한다. Deployments에서 `Ready`, 승인 커밋, `angelsaju.com` 연결을 확인한다. [환경변수 적용](https://vercel.com/docs/environment-variables/managing-environment-variables) · [재배포](https://vercel.com/docs/deployments/managing-deployments) |
| 4. 손님 화면 점검 | 5번 | 로그인하지 않은 새 창으로 `/ai-saju`에서 승인한 카드·가격·시작 링크를 확인한다. `/ai-saju/chat`과 `/ai-saju/me`에서 승인 범위를 확인한다. 대화를 열었으면 ‘대화하기’에서 방에 들어갈 수 있고, 보류했으면 ‘대화 · 준비 중’이 보여야 한다. 타로를 공개했으면 연결된 `/shop/[id]`도 확인한다. |

5번은 당일 화면·로그 확인 담당으로 제안한다. 실제 담당 배정은 **확인 필요**.

## 3. 공개 직후 30분

5번은 새 운영 배포가 손님 주소에서 열린 시각부터 확인을 시작한다. 승인된 검수용 정보와 계정을 사용한다. 사용자만 카드번호와 인증정보를 입력한다. 기록에는 점검 시각, 주문번호, 결과와 오류 코드만 남긴다.

| 순서 | 담당 | 화면과 통과 기준 |
| --- | --- | --- |
| 무료 풀이 | 5번 | `/ai-saju/start/[slug]`에서 정보를 입력한다. 결제 전에 사주 네 기둥과 오행 미리보기가 보인다. |
| 결과지 결제 1건 | 사용자, 5번 | 승인 모드로 결과지 1건만 결제한다. 포트원과 `/ai-saju/pay/return`의 결제 완료가 같은 주문을 가리키고 관리자 상태가 `paid`다. 테스트 모드면 화면에 테스트 결제 표시가 있고 실제 청구가 없다. |
| 결과지 | 5번 | `/ai-saju/report/[orderId]`에서 결과가 열리고, 새 창 `/ai-saju/me`에서 같은 이름·연락처로 동일 결과지를 다시 볼 수 있다. 생성이 실패하면 결제 상태를 확인한 뒤 결과지 재생성을 점검한다. |
| 대화 차감 | 5번 | 대화 공개 시 사전 검수에서 발급한 유효한 테스트 상담권 보유 계정으로 `/ai-saju/chat/[character]`에서 유료 질문 1건을 보낸다. 답변이 표시되고 잔여 질문이 1회 차감된다. 재접속 후 잔여 횟수와 `/ai-saju/chat/history`의 이전 대화를 확인한다. 검수용 상담권 확보는 **확인 필요**. 미확보 상태에서 추가 결제는 사용자 결정 후 진행한다. |
| 관리자 주문 조회 | 1번 | `/admin/saju-orders`에서 검수 주문번호로 찾아 결제 완료·결과지 완료를 확인한다. 대화 공개 시 `/admin/saju-chat`에서 검수 상담권의 주문 UUID 또는 포트원 결제 ID로 찾아 결제 상태와 상담권을 확인한다. |
| 런타임 오류 | 5번 | 운영 배포의 Vercel Runtime Logs에서 같은 시간대의 5xx, `portone-webhook` 결제 확인·생성 오류, 결과지 생성 실패와 대화 오류를 확인한다. 검수 주문의 미해결 오류가 없고 반복 오류가 없어야 통과다. 이상이 있으면 즉시 사용자와 1번에 공유하고, 30분 시점에 항목별 통과 여부와 공개 유지 또는 중단 결정을 기록한다. |

## 4. 문제가 생기면 되돌리기

1. **사용자**가 중단 범위를 결정한다. 결과지만 실패하고 결제가 확인됐으면 같은 주문을 유지하고, 1번이 `/admin/saju-orders/[id]`에서 ‘결과지 다시 만들기’를 확인한다. 손님에게 새 결제를 받기 전에 기존 주문 상태부터 확인한다.
2. **1번**이 승인받은 결과지 상품을 `/admin/saju-products`에서 ‘숨김’으로 바꾼다. 이 방식은 해당 상품의 새 시작·주문을 막으면서, 전체 스위치가 켜진 동안 기존 결제 손님의 결과지 조회를 유지한다. 천사샵 타로도 판매 중단 범위라면 `/admin/shop-products`에서 그 상품의 공개를 끄고 AI 사주 링크와 `/shop` 직접 주소를 확인한다. 진행 중인 포트원 결제는 4번에서 대조한다.
3. **사용자**가 대화만 중단할 때는 Production의 `AI_SAJU_CHAT_ENABLED`를 끈다. 전체 중단이면 `AI_SAJU_ENABLED`와 `AI_SAJU_CHAT_ENABLED`를 끈다. **1번**은 기존 빌드 캐시 없이 운영 재배포를 하고, **5번**은 운영 주소에서 대화 중단 시 ‘대화 · 준비 중’과 대화방·이전 대화 진입 차단, 전체 중단 시 ‘AI 사주는 준비 중이에요’와 결과지·결제 복귀·내 정보·대화 주소의 리디렉션을 확인한다. 근거는 `lib/ai-saju/feature.ts`와 `app/(site)/ai-saju/` 하위 화면이다.
4. **1번**이 중단 전후의 포트원 결제와 관리자 주문을 대조한다. 화면을 내려도 서명된 `Transaction.Paid` 웹훅은 결제 확인·결과지 생성 또는 상담권 발급을 계속 처리할 수 있다. 이미 결제한 주문·결과지·상담권·대화 기록을 삭제하거나 주문 상태를 일괄 변경하지 않는다. 전체 스위치를 끄면 기존 결과지 열람이, 대화 스위치를 끄면 이전 대화 열람이 함께 막힌다. 스위치를 다시 켠 뒤 유효한 주문으로 결과지 재조회와 같은 계정의 이전 대화를 확인한다. 기존 만료·파기 일정은 계속 적용된다. 중단 중 별도 제공 또는 이용 기간 보상 방식은 **확인 필요**. 근거는 `app/api/portone/webhook/route.ts`, `lib/ai-saju/report-view.ts`, `app/(site)/ai-saju/chat/history/page.tsx`, `app/api/cron/saju-retention/route.ts`다.
5. **사용자**가 환불을 승인하고, **1번**이 포트원 취소 결과를 실제 주문과 대조한 뒤 아래 경로로 반영한다. 테스트 결제는 테스트 거래 상태만 확인한다.

| 구분 | 처리 경로와 함수 |
| --- | --- |
| 결과지 | `/admin/saju-orders/[id]`의 `changeSajuOrder`는 ‘환불 완료’ 상태를 기록한다. 실제 취소·환급은 포트원에서 확인한 뒤 반영하며, 환불 표시 후에는 결제 완료 상태를 요구하는 결과지 열람이 막힌다. 결과지 부분 환불 기능은 **확인 필요**. 근거는 `lib/admin/saju-order-actions.ts`, `lib/ai-saju/report-view.ts`다. |
| 대화 상담권 전액 | 포트원 전액 취소 확인 후 `/admin/saju-chat`에서 반영한다. `reflectSajuChatFullRefund`가 `verifySajuChatFullRefund`로 검증하고 `apply_saju_chat_full_refund`를 호출해 주문을 환불 상태로 바꾸고 해당 상담권을 회수한다. 근거는 `lib/admin/saju-chat-refund-actions.ts`, `supabase/migrations/20261208130000_saju_chat_full_refund.sql`이다. |
| 대화 상담권 부분 | 원격 작업 브랜치의 서버 함수는 `prepareSajuChatPartialRefund`, `applySajuChatPartialRefund`, `voidSajuChatPartialRefund`이고, 대응하는 DB 함수는 `prepare_saju_chat_partial_refund`, `apply_saju_chat_partial_refund`, `void_saju_chat_partial_refund`다. 이 함수들은 기준 커밋에 미반영이다. `origin/feat/admin-saju-chat-partial-refund`, `origin/db/saju-chat-partial-refunds`의 운영 반영과 검수는 **확인 필요**. 1번은 두 조건을 확인한 뒤 사용한다. |

## 5. 연락 경로와 손님 안내 문구

- 공개·중단 결정은 사용자에게, 배포·주문 확인은 1번에게, 현상과 로그 확인은 5번에게 전달한다. 당일 내부 공유 채널과 응답 담당은 **확인 필요**.
- 손님 문의·환불 접수는 홈페이지 [1:1 문의](https://angelsaju.com/support/inquiry) 또는 사이트의 매장 대표전화로 받는다. 안내 게시 위치는 사용자 승인 후 `/notices` 또는 개별 문의 답변으로 정한다. 근거는 `content/legal/refund-policy.md`다.

| 상황 | 손님 안내 문구 |
| --- | --- |
| 공개 지연·이용 중단 | |
| 결제 완료 후 결과지·대화 이용 지연 | |
| 환불 접수·처리 | |
