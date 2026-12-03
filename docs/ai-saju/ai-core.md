# AI 호출 공통 모듈

AI 사주 결과지와 대화가 쓸 JSON 호출을 `lib/ai/` 한곳에 모은다. 화면과 DB는 이 모듈에 없다.

이 모듈은 받은 메시지를 그대로 제공자에게 보낸다. 이름, 연락처, 원본 생년월일을 넣지 않는 책임은 호출하는 쪽에 있다. 요청 본문과 응답 본문은 로그로 남기지 않고, 오류 메시지에도 키와 요청 본문을 넣지 않는다.

`.env.example`은 저장소에 없고 `.gitignore`의 `.env*`에 걸린다. 변수 이름은 아래에만 적는다. 값은 비운 채로 두고, 비밀값은 `.env.local`에만 넣는다.

## 공개 형태

타입은 `lib/ai/types.ts`에 있다.

- `AiProviderName`: `"gemini" | "openai" | "mock"`
- `AiMessage`: `{ role: "system" | "user" | "assistant"; content: string }`
- `AiJsonRequest`: `messages`, `schemaName`, `schema`, 선택 `maxOutputTokens`, 선택 `temperature`
- `AiUsage`: `inputTokens`, `outputTokens`, `costUsd`
- `AiJsonResult<T>`: 성공이면 `ok: true`와 `data`, `usage`, `provider`, `model`, `latencyMs`. 실패면 `ok: false`와 `error`, `message`, `provider`, `model`, `latencyMs`.

`error`는 `config_missing`, `timeout`, `provider_error`, `invalid_json`, `schema_mismatch` 중 하나다.

진입점은 `lib/ai/index.ts`다. 첫 줄은 `import "server-only"`라서 서버에서만 불러온다.

```ts
import { generateJson, setMockResponder } from "@/lib/ai";

const result = await generateJson({
  messages: [{ role: "user", content: "..." }],
  schemaName: "reading",
  schema: { type: "object", properties: {}, required: [] },
});
```

`setMockResponder(fn)`은 mock 제공자가 돌려줄 값을 바꾼다. `fn`은 `AiJsonRequest`를 받아 JSON으로 보낼 값을 돌려준다. `null`을 넘기면 스키마로 만든 고정 값으로 돌아간다. 고정 값은 스키마의 `enum` 첫 값, 문자열 `""`, 숫자 `0`, 불리언 `false`, 배열 `[]`, 객체의 필수 칸이다.

## 환경변수

| 이름                    | 뜻                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`           | `gemini`, `openai`, `mock`. 비어 있으면 `mock`                                                            |
| `GEMINI_API_KEY`        | Gemini 키. 없으면 네트워크를 부르지 않고 `config_missing`                                                 |
| `GEMINI_MODEL`          | 모델 id. 예: `gemini-3.8-flash`. `models/`로 시작하면 떼고 쓴다                                           |
| `GEMINI_THINKING_LEVEL` | `minimal`, `low`, `medium`, `high`. 없거나 잘못되면 `low`. `gemini-2.5`로 시작하는 모델에는 보내지 않는다 |
| `OPENAI_API_KEY`        | OpenAI 키. 없으면 `config_missing`                                                                        |
| `OPENAI_MODEL`          | 모델 id. 예: `gpt-6.2-sol`                                                                                |
| `AI_TIMEOUT_MS`         | 밀리초. 비어 있거나 양의 정수가 아니면 `60000`                                                            |

알 수 없는 `AI_PROVIDER`도 `config_missing`이다. 원격 제공자는 키와 모델 이름이 모두 있어야 호출한다.

## 제공자별 호출

새 패키지 없이 `fetch`만 쓴다. 시간은 `AbortController`로 끊고, 끊기면 `timeout`이다.

### OpenAI

확인한 문서: [Structured model outputs](https://developers.openai.com/api/docs/guides/structured-outputs) (2026-12-03).

`POST https://api.openai.com/v1/responses`

헤더는 `Authorization: Bearer <키>`, `Content-Type: application/json`. 키는 주소에 넣지 않는다.

본문은 그 문서의 구조화 출력 예와 같다.

- `model`
- `input`: `{ role, content }` 배열. `system`, `user`, `assistant`를 그대로 보낸다
- `text.format`: `{ type: "json_schema", name, schema, strict: true }`
- `max_output_tokens`, `temperature`는 요청에 있을 때만

`strict: true`는 문서의 구조화 출력이다. 호출하는 쪽이 넘기는 스키마는 모든 칸이 `required`이고, 객체마다 `additionalProperties: false`여야 한다. 이 모듈은 스키마를 고치지 않고 그대로 넣는다. 조건이 아니면 거절되고 `provider_error`다.

스키마 이름은 문서 예시처럼 영문, 숫자, `_`, `-`로 64자 이하가 안전하다.

응답은 `output` 안의 `type: "message"` → `type: "output_text"`인 `text`를 JSON으로 읽는다. `refusal`이면 `provider_error`다. 사용량은 `usage.input_tokens`, `usage.output_tokens`다. `output_tokens`에 추론 토큰이 들어 있으므로 더하지 않는다.

### Gemini

확인한 문서:

- [Generating content](https://ai.google.dev/api/generate-content) (2026-12-03). `GenerationConfig.responseMimeType`은 `application/json`을 받고, `responseJsonSchema`는 JSON 스키마다. 둘을 같이 쓴다. `responseSchema`(OpenAPI 형식)는 보내지 않는다.
- [Structured output](https://ai.google.dev/gemini-api/docs/structured-output)

`POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`

헤더는 `x-goog-api-key`, `Content-Type: application/json`. 키는 주소에 넣지 않는다.

- `system` 메시지는 `systemInstruction.parts[].text`로 모은다
- `user`는 `contents`의 `user`, `assistant`는 `model`
- `generationConfig.responseMimeType`: `application/json`
- `generationConfig.responseJsonSchema`: 요청의 `schema`
- `maxOutputTokens`, `temperature`는 요청에 있을 때만
- `generationConfig.thinkingConfig.thinkingLevel`: `GEMINI_THINKING_LEVEL`. 허용 값은 `minimal`, `low`, `medium`, `high`이고, 없거나 그 밖이면 `low`다. 앞뒤 공백과 대소문자는 무시하고, 요청에는 소문자로 넣는다. [Generating content](https://ai.google.dev/api/generate-content)의 `ThinkingLevel` 이름은 `MINIMAL`, `LOW`, `MEDIUM`, `HIGH`이고, [텍스트 생성](https://ai.google.dev/gemini-api/docs/text-generation)의 generateContent 예시는 `"thinkingLevel": "low"`다. 이 모듈은 그 REST 예시의 소문자를 보낸다 (2026-12-03 확인).
- 모델 id가 `gemini-2.5`로 시작하면 `thinkingConfig`를 보내지 않는다. 2.5는 `thinkingBudget` 방식이고, 그 모델에 `thinkingLevel`을 넣으면 오류가 된다. `models/` 접두사는 뗀 뒤 비교한다.

본문은 `candidates[0].content.parts`에서 `thought`가 아닌 `text`만 JSON으로 읽는다. 안전 정책으로 막히면 `provider_error`다.

사용량은 `usageMetadata.promptTokenCount`가 입력이고, 출력은 `candidatesTokenCount`와 `thoughtsTokenCount`를 더한 값이다. 가격 문서가 출력에 생각 토큰을 포함하기 때문이다.

### mock

네트워크를 부르지 않는다. 키 없이 테스트와 평가가 돌 수 있다. 모델 이름은 `mock`이고, 가격표에 없으므로 `costUsd`는 `null`이다.

## 스키마 검사

`lib/ai/validate.ts`의 `validateJsonSchema`가 순수 함수로 검사한다.

- 타입: `string`, `number`, `integer`, `boolean`, `array`, `object`
- `enum`
- 객체의 `required`, `properties`, `additionalProperties`
- 배열의 `items`

틀리면 `schema_mismatch`다. 메시지에는 칸 경로만 있고 받은 값은 없다. 모델 본문이 JSON으로 파싱되지 않으면 `invalid_json`이다.

## 권장 설정

개발은 Gemini 무료 등급을 쓴다.

- `AI_PROVIDER=gemini`
- `GEMINI_MODEL=gemini-3.8-flash` (무료 등급이 있다)
- `GEMINI_THINKING_LEVEL`을 비우면 `low`를 보낸다. Gemini 3는 생각 수준을 생략하면 기본값이 높아 결과지가 60초 안에 끝나지 않기 때문이다.

운영은 OpenAI를 쓴다.

- `AI_PROVIDER=openai`
- `OPENAI_MODEL=gpt-6.2-sol`

## 호출하는 쪽 주의

OpenAI 구조화 출력(`strict: true`)은 스키마의 모든 칸이 `required`이고, 객체마다 `additionalProperties: false`여야 한다. 이 모듈은 스키마를 고치지 않고 그대로 보낸다. 하나라도 빠지면 제공자가 거절하고 결과는 `provider_error`다.

## 비용

`lib/ai/pricing.ts`가 모델별 100만 토큰당 입력·출력 달러로 계산한다.

`costUsd = (inputTokens × 입력 단가 + outputTokens × 출력 단가) / 1_000_000`

표에 없는 모델은 `null`이다. 캐시 할인, 배치 단가, 20만 토큰을 넘는 구간 단가는 적용하지 않는다. 단가가 입력 길이에 따라 둘로 나뉜 모델은 표에 넣지 않았다.

확인 날짜는 2026-12-03이다.

OpenAI Standard 첫 표. [가격 문서](https://developers.openai.com/api/docs/pricing)

| 모델            | 입력 |  출력 |
| --------------- | ---: | ----: |
| `gpt-6.2-sol`   | 2.00 | 10.00 |
| `gpt-6.2-astra` | 8.00 | 40.00 |
| `gpt-6.1-sol`   | 2.00 | 10.00 |

Gemini 유료 표준. 텍스트 단가다. [가격 문서](https://aistudio.google.com/docs/pricing)

| 모델                    | 입력 | 출력 |
| ----------------------- | ---: | ---: |
| `gemini-3.8-flash`      | 1.50 | 7.50 |
| `gemini-3.5-flash-lite` | 0.30 | 2.50 |
| `gemini-3.1-flash-lite` | 0.25 | 1.50 |
| `gemini-2.5-flash-lite` | 0.10 | 0.40 |

`gemini-3.8-flash`는 2026-12-31까지 입력 0.75·출력 3.75이고, 2027-01-01부터 입력 1.50·출력 7.50이다. 표는 운영 기간 기준인 높은 쪽이다. 지금 가격 페이지 첫 표에 없는 모델은 빼 두었다. 그 모델을 쓰면 `costUsd`는 `null`이다.

Gemini 무료 등급은 실제 청구가 없다. 이 모듈은 등급을 보지 못하므로 위 유료 단가로 `costUsd`를 계산한다. 0으로 두지 않는다.

## 개인정보

호출하는 쪽이 메시지에서 이름, 연락처, 원본 생년월일을 빼야 한다. 이 모듈은 그 내용을 검사하거나 지우지 않고 그대로 보낸다.

## Gemini 무료 등급

개발 중 Gemini 무료 등급을 쓸 때 가격 문서의 무료 등급은 입력을 제품 개선에 쓸 수 있다고 적혀 있다. 유료 등급은 그렇지 않다. 무료 등급에는 실제 손님 정보를 넣지 않는다.

무료 등급은 요청 수 제한이 있다. 현재 한도는 [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)를 본다. 한도를 넘으면 제공자 오류로 돌아온다.

운영에서 OpenAI로 바꿀 때는 `AI_PROVIDER=openai`, `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-6.2-sol`로 둔다.
