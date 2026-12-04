# 포트원 결제 확인

12/31 가오픈은 포트원 테스트 모드로 결과지 결제 흐름을 시연한다. PG사가 정해지면 같은 서버 함수로 실결제를 확인한다. 서버 코드는 결제 단건 조회와 결제 완료 웹훅이다. 브라우저 결제창 호출은 아래 절이다.

## 흐름

1. 결과지 주문을 만든다.
2. 결제창의 `paymentId`는 `sajuPaymentId(orderId)`다. 값은 `saju-` 뒤에 주문 아이디를 붙인 문자열이고, 주문 한 건과 결제 한 건을 1:1로 잇는다.
3. 결제창이 닫힌 뒤 서버가 `verifyPortonePaid(paymentId, 주문 금액)`를 호출한다. 비교 금액은 서버에 있는 주문 금액이다. 브라우저가 보낸 금액은 쓰지 않는다.
4. 확인이 성공하면 주문을 결제 완료(`paid`)로 두고 `paid_at`과 `expires_at`을 기록한다.
5. 그 다음 결과지를 만든다.
6. 손님이 복귀 화면에 도착하지 못하면 `POST /api/portone/webhook`이 4번과 5번을 대신한다.

3번의 확인이 실패하면 주문을 결제 완료로 두지 않는다. 웹훅도 주문을 결제 완료로 두기 전에 같은 단건 조회를 한다.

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

| 이름                              | 구분                                            | 이번 코드                                                                   |
| --------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| `PORTONE_API_SECRET`              | 서버 전용. `NEXT_PUBLIC_`을 붙이지 않는다.      | 결제 단건 조회 인증에 쓴다.                                                 |
| `NEXT_PUBLIC_PORTONE_STORE_ID`    | 결제창에 넘길 상점 아이디. 브라우저에 노출된다. | `portoneClientConfig`가 읽어 `storeId`로 넘긴다. 조회 요청에는 넣지 않는다. |
| `NEXT_PUBLIC_PORTONE_CHANNEL_KEY` | 결제창에 넘길 채널 키. 브라우저에 노출된다.     | `portoneClientConfig`가 읽어 `channelKey`로 넘긴다.                         |
| `PORTONE_WEBHOOK_SECRET`          | 서버 전용. `NEXT_PUBLIC_`을 붙이지 않는다.      | 웹훅 서명 검증에 쓴다. API 시크릿과 다른 값이다.                            |

## 테스트 모드

테스트 결제는 포트원 관리자콘솔에서 테스트 채널을 만들어 그 채널로 연다. 테스트 채널 결제에서는 실제 돈이 나가지 않는다. PG사가 정해지면 결제창의 채널을 실결제 채널로 바꾸고, 서버 확인은 같은 `verifyPortonePaid`를 쓴다.

2026-12-04에 콘솔(admin.portone.io)에서 아래 순서로 넣었다. 값은 이 문서에 적지 않는다. 변수는 Vercel Production과 Preview에 넣었다. `NEXT_PUBLIC_` 두 개는 Config이고, 시크릿 두 개는 Secret이다. `NEXT_PUBLIC_` 값은 빌드에 들어가므로 바꾸면 빌드 캐시 없이 다시 배포한다.

1. 테스트 채널을 만든다. 채널 이름은 `angelsaju-test`다.
2. 결제대행사는 토스페이먼츠다.
3. 결제 모듈은 V2다. PG Provider는 `tosspayments`다.
4. 상점 아이디는 공용 테스트 상점 아이디(토스페이먼츠 결제창 일반결제)다. 이 값을 `NEXT_PUBLIC_PORTONE_STORE_ID`에 넣는다.
5. 그 채널의 채널 키를 `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`에 넣는다.
6. V2 API Secret을 만든다. 이름은 `angelsaju-server`다. 이 값을 `PORTONE_API_SECRET`에 넣는다. 웹훅 시크릿과 다른 값이다.
7. 결제알림(Webhook) 관리 → V2 테스트에서 웹훅을 등록한다.
   - 주소는 `https://angelsaju.com/api/portone/webhook`이다.
   - Content Type은 `application/json`이다.
   - 웹훅 시크릿을 발급해 `PORTONE_WEBHOOK_SECRET`에 넣는다.
   - 이 코드가 처리하는 이벤트는 `Transaction.Paid`다.
8. 실결제로 바꿀 때는 결제대행사와 계약한 뒤 실연동 채널을 만들고, 채널 키와 실연동 웹훅 시크릿으로 바꾼다.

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

## 브라우저 결제창

확인 날짜: 2026-12-03. 화면은 만들지 않았다. `lib/payments/portone-client.ts`는 결제 화면(`"use client"`)에서 불러오는 순수 모듈이다. `server-only`가 아니고, 첫 줄에 `"use client"`도 없다.

### 패키지

npm 페이지(https://www.npmjs.com/package/@portone/browser-sdk)에서 확인한 최신 버전은 `0.2.1`이다. 라이선스는 `(MIT OR Apache-2.0)`이다. `npm install @portone/browser-sdk`로 이 버전을 설치했다. 런타임 의존 패키지는 없다.

패키지가 내보내는 함수 이름은 `requestPayment`다. 문서의 불러오기 예는 아래다.

```ts
import * as PortOne from "@portone/browser-sdk/v2";
```

설치한 `0.2.1`의 `dist/v2/requestPayment.d.ts`에서 시그니처는 `requestPayment(request: PaymentRequest): Promise<PaymentResponse | undefined>`다. 구현은 `https://cdn.portone.io/v2/browser-sdk.js`를 불러온 뒤 그 객체의 `requestPayment`에 넘긴다. 이 주소에는 버전 쿼리가 없다.

### 요청 인자

요청 형식 페이지(https://developers.portone.io/sdk/ko/v2-sdk/payment-request)와 SDK `PaymentRequestBase`에서 확인한 이름이다.

| 인자            | 확인한 내용                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storeId`       | 상점 아이디. 필수.                                                                                                                                            |
| `channelKey`    | 채널 키. 채널 키와 채널 그룹 ID 중 하나를 지정한다. 이 코드는 `channelKey`만 쓴다.                                                                            |
| `paymentId`     | 결제 ID. 필수.                                                                                                                                                |
| `orderName`     | 주문명. 필수.                                                                                                                                                 |
| `totalAmount`   | 결제 금액. 정수. 원화는 1배. 이 모듈의 `amount`를 이 이름으로 넘긴다.                                                                                         |
| `currency`      | 요청 형식과 SDK `PaymentCurrency`는 원화일 때 `KRW`다. 인증 결제 연동 예제와 일부 PG 예제는 `CURRENCY_KRW`를 쓴다. 이 코드는 타입과 요청 형식에 맞춰 `KRW`다. |
| `payMethod`     | 카드는 `CARD`.                                                                                                                                                |
| `customer`      | 선택. 구매자 전체 이름은 `fullName`, 휴대전화 번호는 `phoneNumber`다.                                                                                         |
| `redirectUrl`   | 리디렉션 방식에서 결제 후 이동할 URL. 대부분의 모바일 결제가 이 방식이라 모바일에서는 사실상 필수다. `http://` 또는 `https://`로 시작해야 한다.               |
| `forceRedirect` | `true`면 프로미스로 끝날 상황도 `redirectUrl`로 보낸다. 이 코드는 넣지 않는다.                                                                                |

`redirectUrl`이 있고 `forceRedirect`가 아니면, 문서(인증 결제 연동하기)는 PC를 반환값으로, 모바일을 리디렉션으로 본다. 이 코드는 `redirectUrl`만 넘긴다.

### 반환

응답 형식 페이지(https://developers.portone.io/sdk/ko/v2-sdk/payment-response)의 `PaymentResponse` 필드는 `transactionType`(`PAYMENT`), `txId`, `paymentId`, `paymentToken`, `code`, `message`, `pgCode`, `pgMessage`다. `code`가 있으면 오류다. `code`가 없는 것은 결제창이 오류 없이 끝난 것이지, 결제가 완료됐다는 뜻이 아니다.

결제창이 뜨기 전에 나는 오류(파라미터 형식, 네트워크)는 프로미스가 reject된다. 모바일 앱 연동 문서에 그렇게 적혀 있다. reject는 `failed`다.

`Promise`가 `undefined`로 resolve되는 경우는 타입에만 있고, 문서에서 언제인지는 확인하지 못했다. `undefined`는 성공이나 취소로 보지 않고 `failed`다.

### 모바일 리디렉션 쿼리

인증 결제 연동하기 3-1 표에 적힌 쿼리 이름은 `paymentId`, `code`, `message`, `pgCode`, `pgMessage`다. 성공 예는 `redirectUrl` 뒤에 `paymentId`만 붙는다. 같은 표는 전체 목록을 응답 형식으로 보낸다. 응답 형식에는 `txId`와 `paymentToken`도 있다.

2026-12-03에 받은 `https://cdn.portone.io/v2/browser-sdk.js`는 리디렉션할 때 `txId`, `paymentId`, `paymentToken`, `code`, `message`, `pgCode`, `pgMessage`를 쿼리에 넣는다. `transactionType`은 넣지 않는다.

### 사용자가 창을 닫는 경우

문서의 응답 형식은 사용자가 창을 닫았을 때의 `code` 값을 적지 않는다. 그 코드 문자열은 확인하지 못했다.

같은 CDN 스크립트에서, 결제창이 강제로 닫히고(`onForceClose`) 거래 상태가 `STATUS_PREPARED`이면 실패 API에 메시지 `사용자가 결제를 취소하였습니다.`를 보낸다. 프로미스는 그 API 응답의 `code`와 `message`로 resolve된다. 응답 `code`는 스크립트에 고정되어 있지 않다. 이 모듈은 `message`가 그 문장과 정확히 같을 때만 `cancelled`다. 문장이 다르면 `failed`다. 실패 API가 다른 문장을 돌려주면 창을 닫아도 `cancelled`로 보지 못한다.

### 이 모듈의 함수

```ts
portoneClientConfig(): { storeId: string; channelKey: string } | null

requestSajuPayment(input: {
  paymentId: string;
  orderName: string;
  amount: number;
  customerName: string;
  customerPhone: string;
  redirectUrl: string;
}): Promise<
  | { ok: true; paymentId: string }
  | {
      ok: false;
      reason: "config_missing" | "cancelled" | "failed";
      message?: string;
    }
>

parseSajuPaymentRedirect(
  searchParams: URLSearchParams | Record<string, string | string[] | undefined>,
): { paymentId: string; ok: boolean; message?: string }
```

`NEXT_PUBLIC_PORTONE_STORE_ID`와 `NEXT_PUBLIC_PORTONE_CHANNEL_KEY`가 둘 다 비어 있지 않은 문자열일 때만 설정을 돌려준다. 하나라도 없거나 공백만 있으면 `null`이다. 화면은 `null`이면 "테스트 결제 준비 중"을 보여 준다. 브라우저에서 Next가 값을 넣으려면 `process.env.NEXT_PUBLIC_...`를 속성 이름으로 직접 읽어야 한다.

`requestSajuPayment`는 설정이 없으면 SDK를 호출하지 않고 `config_missing`을 돌려준다. `customerPhone`은 `customer.phoneNumber`로만 넘기고, 로그와 반환 문구에는 넣지 않는다. `code`가 없는 반환은 `{ ok: true, paymentId }`다. 이것은 결제 완료가 아니다. 서버의 `finalizeSajuPayment`가 포트원 API로 다시 확인한다.

`parseSajuPaymentRedirect`는 쿼리의 `paymentId`, `code`, `message`만 본다. `code`가 없으면 `ok: true`다. 이것도 결제 완료가 아니다. `code`가 있으면 `ok: false`이고, `message`가 있으면 그대로 둔다. 창을 닫은 경우와 다른 실패를 이 함수는 나누지 않는다.

## 웹훅

휴대폰 결제 뒤 손님이 복귀 화면(`/ai-saju/pay/return`)에 오기 전에 창을 닫아도, 포트원이 결제 완료를 알리면 주문을 결제 확인하고 결과지를 만든다. 브라우저의 `finalizeSajuPayment`와 같은 `confirmSajuPayment`, `generateSajuReport`를 쓴다. 열람 쿠키는 주지 않는다. 손님은 내 정보에서 이름과 휴대폰 번호로 결과지를 찾는다.

확인 날짜: 2026-12-04. `@portone/server-sdk` 0.20.4의 `dist/webhook.d.ts`와 README를 확인했다. `Webhook.verify(secret, payload, headers)`가 서명을 검증하고 본문을 객체로 돌려준다. 시크릿은 Base64로 읽고, 앞에 `whsec_`가 있으면 그 접두사를 뗀다. 헤더는 `webhook-id`, `webhook-timestamp`, `webhook-signature`다. 서명은 `v1,` 뒤에 `${id}.${timestamp}.${본문}`의 HMAC-SHA256을 Base64로 둔 값이다. 타임스탬프는 지금으로부터 5분을 넘으면 거절한다. 결제 완료 이벤트의 `type`은 `Transaction.Paid`이고 `data.paymentId`가 있다. 실제 포트원 API와 웹훅은 호출하지 않았다.

### 주소

`POST /api/portone/webhook`

운영에 반영된 뒤 콘솔에 등록할 주소는 `https://angelsaju.com/api/portone/webhook`이다. 2026-12-04에 이 운영 주소를 V2 테스트에 등록했다. 메뉴 이름은 테스트 모드 절과 같다. 미리보기에서 시험할 때는 그 미리보기 주소 뒤에 같은 경로를 붙인다.

### 콘솔에서 등록할 것

포트원 관리자 콘솔에서 모드(테스트·실연동)별로 웹훅 시크릿을 발급한다. 그 값을 `PORTONE_WEBHOOK_SECRET`에 그대로 넣는다. 값은 이 문서에 적지 않는다. API 시크릿 `PORTONE_API_SECRET`과 다른 값이다. 로컬은 `.env.local`, Vercel은 시험 중 Preview, 운영 반영 뒤에는 Production에도 넣는다.

테스트 모드에서 등록한다.

1. 웹훅 주소는 위의 `POST /api/portone/webhook` 전체 URL이다.
2. 이벤트는 `Transaction.Paid`다.

### 처리 순서

1. `PORTONE_WEBHOOK_SECRET`이 없거나 공백이면 500이다. 로그는 `portone-webhook config`만 남기고 값은 남기지 않는다. 포트원이 나중에 다시 보낸다.
2. 본문은 `request.text()` 원문 그대로 읽고, 헤더와 함께 검증한다. 실패하면 400이다.
3. `Transaction.Paid`가 아니거나 `data.paymentId`가 `saju-` 뒤의 주문 uuid가 아니면 200으로 무시한다. 다른 결제와 다른 이벤트는 여기서 끝난다.
4. 주문 id가 있으면 `confirmSajuPayment(orderId)`가 포트원 결제 단건 조회로 금액·상태·통화를 다시 확인한다. 실패하면 500이라 다시 받는다. 이미 결제된 주문은 그대로 다음으로 간다. 이 확인에는 `PORTONE_API_SECRET`이 필요하다.
5. 확인되면 `after()`로 응답 뒤에 `generateSajuReport(orderId)`를 부르고, 200을 바로 돌려준다.
6. 같은 알림이 여러 번 오거나 브라우저 확인과 겹쳐도 결과지는 한 번만 만든다. `generateSajuReport`가 결과지 행이 있으면 `already_ready`를 돌려주고, 없을 때는 `report_status`가 `none`, `failed`, 또는 5분이 지난 `generating`일 때만 `generating`으로 바꾸기 때문이다. 그 사이에 다른 호출이 선점하면 `in_progress`다. 결과지 행의 주문 id는 기본 키라, 동시에 넣으려 해도 한 건만 남는다.
7. 로그에는 주문 id와 결과 코드만 남긴다. 이름, 전화, 생년월일, 본문 원문은 남기지 않는다.
