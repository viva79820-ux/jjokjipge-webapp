# 포트원 결제 확인

12/31 가오픈은 포트원 테스트 모드로 결과지 결제 흐름을 시연한다. PG사가 정해지면 같은 서버 함수로 실결제를 확인한다. 이번 코드는 서버에서 결제 단건을 조회해 확인하는 일만 한다. 결제창과 웹훅은 만들지 않았다.

## 흐름

1. 결과지 주문을 만든다.
2. 결제창의 `paymentId`는 `sajuPaymentId(orderId)`다. 값은 `saju-` 뒤에 주문 아이디를 붙인 문자열이고, 주문 한 건과 결제 한 건을 1:1로 잇는다.
3. 결제창이 닫힌 뒤 서버가 `verifyPortonePaid(paymentId, 주문 금액)`를 호출한다. 비교 금액은 서버에 있는 주문 금액이다. 브라우저가 보낸 금액은 쓰지 않는다.
4. 확인이 성공하면 주문을 결제 완료(`paid`)로 두고 `paid_at`과 `expires_at`을 기록한다.
5. 그 다음 결과지를 만든다.

3번의 확인이 실패하면 주문을 결제 완료로 두지 않는다. 주문 상태 변경, 결제창, 웹훅은 다음 작업이다.

## 함수

`lib/payments/portone.ts`의 첫 줄은 `import "server-only"`다. 브라우저 번들에서 불러오지 않는다.

```ts
sajuPaymentId(orderId: string): string

getPortonePayment(paymentId: string): Promise<
  | { ok: true; status: string; amountTotal: number; currency: string; paidAt: string | null }
  | { ok: false; error: "config_missing" | "not_found" | "http_error" | "invalid_response" | "timeout" }
>

verifyPortonePaid(paymentId: string, expectedAmount: number): Promise<
  | { ok: true; paidAt: string | null }
  | { ok: false; reason: "not_paid" | "amount_mismatch" | "currency_mismatch" | "config_missing" | "not_found" | "http_error" | "invalid_response" | "timeout" }
>
```

`getPortonePayment`는 `GET https://api.portone.io/payments/{paymentId}`를 호출한다. 경로의 `paymentId`는 `encodeURIComponent`로 이스케이프한다. 헤더는 `Authorization: PortOne {PORTONE_API_SECRET}`이다. 상점 아이디 쿼리 `storeId`는 보내지 않는다.

시크릿이 없거나 공백만 있으면 네트워크를 호출하지 않고 `config_missing`을 반환한다. 시간 초과는 10초다. 응답 본문, 시크릿, 요청 헤더는 로그와 반환 값에 넣지 않는다.

`verifyPortonePaid`는 조회 결과의 `status`가 `PAID`이고, `amount.total`이 `expectedAmount`와 같고, `currency`가 `KRW`일 때만 성공이다. 금액이 다르면 성공으로 보지 않는다. 상태, 금액, 통화 순서로 보고, 먼저 어긋난 이유를 반환한다.

테스트는 이 함수의 선택 인자로 `fetch`를 바꿔 끼운다. `lib/ai/http.ts`는 전역 `fetch`만 쓰고 갈아 끼우는 인자가 없다.

## 환경변수

값은 이 문서에 적지 않는다. 포트원 관리자콘솔에서 발급한 뒤 아래 두 곳에 직접 넣는다.

- 로컬: `.env.local` (저장소에 커밋하지 않는다)
- Vercel: Production과 Preview

| 이름                              | 구분                                            | 이번 코드                             |
| --------------------------------- | ----------------------------------------------- | ------------------------------------- |
| `PORTONE_API_SECRET`              | 서버 전용. `NEXT_PUBLIC_`을 붙이지 않는다.      | 결제 단건 조회 인증에 쓴다.           |
| `NEXT_PUBLIC_PORTONE_STORE_ID`    | 결제창에 넘길 상점 아이디. 브라우저에 노출된다. | 이름만 둔다. 조회 요청에 넣지 않는다. |
| `NEXT_PUBLIC_PORTONE_CHANNEL_KEY` | 결제창에 넘길 채널 키. 브라우저에 노출된다.     | 이름만 둔다. 이번 코드는 읽지 않는다. |

## 테스트 모드

테스트 결제는 포트원 관리자콘솔에서 테스트 채널을 만들어 그 채널로 연다. 테스트 채널 결제에서는 실제 돈이 나가지 않는다. PG사가 정해지면 결제창의 채널을 실결제 채널로 바꾸고, 서버 확인은 같은 `verifyPortonePaid`를 쓴다.

## 확인한 응답 필드

확인 날짜: 2026-12-03.

결제 단건 조회 페이지(https://developers.portone.io/api/rest-v2/payment)는 타입 이름만 나열하고 필드 목록은 `...`로 접혀 있었다. 같은 문서의 OpenAPI JSON(https://developers.portone.io/schema/v2.openapi.json, OpenAPI 3.0.3, `info.version` 1.16.0, 서버 `https://api.portone.io`)을 열어 필드 이름을 확인했다. 실제 포트원 API는 호출하지 않았다.

`GET /payments/{paymentId}` 성공 응답은 `Payment`다. `status`로 갈라지는 oneOf이고, 모든 갈래에 `status`, `amount`, `currency`가 필수다.

| 필드           | 확인한 내용                                                                                                                                                                                                                                                                                  | 이 코드                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `status`       | 문자열. 결제 건 판별 값으로 명세에 `PAID`, `READY`, `PAY_PENDING`, `VIRTUAL_ACCOUNT_ISSUED`, `FAILED`, `PARTIAL_CANCELLED`, `CANCELLED`가 있다. 별도 enum `PaymentStatus`에는 `PAY_PENDING` 대신 `PENDING`이 있다. 대기 상태가 실제로 어느 문자열인지는 API를 호출하지 않아 확인하지 못했다. | `PAID`일 때만 결제 완료로 본다.                                                   |
| `amount.total` | `PaymentAmount.total`. integer, int64, 필수. 제목은 총 결제금액.                                                                                                                                                                                                                             | `amountTotal`로 읽고 `expectedAmount`와 비교한다.                                 |
| `amount.paid`  | integer, 필수. 제목은 실제 결제금액. `total`과 다른 필드다.                                                                                                                                                                                                                                  | 비교하지 않는다.                                                                  |
| `currency`     | 문자열 enum `Currency`. 필수이고 `KRW`가 들어 있다.                                                                                                                                                                                                                                          | `KRW`일 때만 성공이다.                                                            |
| `paidAt`       | 문자열, date-time, 제목은 결제 완료 시점. `PaidPayment`에서는 필수다. `CancelledPayment`와 `PartialCancelledPayment`에는 선택 필드로 있다. `FailedPayment`, `PayPendingPayment`, `ReadyPayment`, `VirtualAccountIssuedPayment`에는 이 속성이 없다.                                           | 문자열이 있으면 그대로 두고, 없으면 `null`이다. 시각 형식은 다시 검사하지 않는다. |

404 응답 설명은 `PaymentNotFoundError`(결제 건이 존재하지 않는 경우)다. 본문은 읽지 않고 `not_found`로 본다. 인증 스킴 `portOne`의 설명은 `Authorization: PortOne 발급된 API 시크릿`이다.

## 웹훅

웹훅 수신과 서명 확인은 다음 작업이다. 지금은 서버가 결제 단건 조회를 직접 호출해 확인한다.
