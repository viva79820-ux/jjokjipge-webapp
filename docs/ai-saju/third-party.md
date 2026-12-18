# AI 사주 외부 구성요소·라이선스

이 글은 계약 인도물 중 외부 구성요소·라이선스 목록의 초안이다. 패키지 표는 `package.json`의 `dependencies`와 `devDependencies` 전체다. 버전은 `package-lock.json`의 `packages["node_modules/<이름>"].version`이다. 라이선스는 그 패키지 설치본 `package.json`의 `license` 칸이다. 확인 일자는 2026-12-04이고, 기준 잠금 파일은 `main` `3db5df70e672fc408fde62e2e3e13c30466ae24d`에 포함된 잠금 파일이다.

"AI 사주" 열은 이 기능의 화면·`lib/ai`·`lib/ai-saju`·`lib/saju`·`lib/payments`·관리자 사주 화면이 그 패키지를 불러 쓰거나, 그 화면의 글꼴·빌드에 쓰면 `사용`이다. 새 카드 결제는 NHN KCP 직접 연동이다. 아래 포트원 패키지는 코드 정리 때까지 잠금 파일에 남아 있고, 새 결제에는 쓰지 않는다. OpenAI는 2026-12-07 콘솔에서 표시명과 프로젝트만 보았고, 회사 계정 소유권은 확인하지 않았다. 다른 서비스의 계정 주인은 코드에 없으므로 `[확인 필요]`다. 키와 비밀값은 적지 않는다.

## 1. npm 패키지

### dependencies

| 이름                            | 버전     | 라이선스            | 쓰는 곳                                                                                         | AI 사주    |
| ------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------- | ---------- |
| `@aws-sdk/client-s3`            | 3.1181.0 | Apache-2.0          | 강의 영상 버킷. `lib/lectures/video/railway.ts`                                                 | 사용 안 함 |
| `@aws-sdk/s3-request-presigner` | 3.1181.0 | Apache-2.0          | 강의 영상 서명 주소. 같은 파일                                                                  | 사용 안 함 |
| `@portone/browser-sdk`          | 0.2.1    | (MIT OR Apache-2.0) | 옛 결제창 SDK. 새 결제는 KCP이며 이 패키지를 쓰지 않음. 코드 정리 때 제거                               | 정리 예정  |
| `@portone/server-sdk`           | 0.20.4   | (Apache-2.0 OR MIT) | 옛 웹훅 서명 SDK. 새 결제에는 웹훅이 없음. 코드 정리 때 제거                                              | 정리 예정  |
| `@supabase/ssr`                 | 0.12.7   | MIT                 | 로그인 세션 서버 클라이언트. 주문·결과지·관리자 사주가 `lib/supabase/server.ts`를 경유          | 사용       |
| `@supabase/supabase-js`         | 2.118.0  | MIT                 | service role 클라이언트 `lib/supabase/admin.ts`. 주문·결과지·사용량·재조회                      | 사용       |
| `embla-carousel-react`          | 8.6.0    | MIT                 | 홈 배너 `components/home/banner.tsx`, 관리자 드래그 행 `components/ui/drag-row.tsx`             | 사용 안 함 |
| `lucide-react`                  | 1.66.0   | ISC                 | 아이콘. AI 사주 홈·시작·결과지·대화 화면                                                        | 사용       |
| `lunar-javascript`              | 1.7.8    | MIT                 | 사주 절기·음력. `lib/saju/solar-terms.ts`, `lib/saju/calculate.ts`. 무료 미리보기와 결과지 명식 | 사용       |
| `next`                          | 16.4.5   | MIT                 | 앱 프레임워크. AI 사주 라우트 `app/(site)/ai-saju/`                                             | 사용       |
| `pretendard`                    | 1.3.9    | OFL-1.1             | `package.json` 의존성. `from "pretendard"`로 불러 쓰는 파일은 없다                              | 사용 안 함 |
| `react`                         | 19.3.0   | MIT                 | UI. AI 사주 컴포넌트                                                                            | 사용       |
| `react-dom`                     | 19.3.0   | MIT                 | UI. AI 사주 컴포넌트                                                                            | 사용       |

화면 글꼴은 npm 패키지 `pretendard`가 아니라 저장소 파일이다. 아래 글꼴 절을 본다.

### devDependencies

| 이름                     | 버전     | 라이선스   | 쓰는 곳                   | AI 사주     |
| ------------------------ | -------- | ---------- | ------------------------- | ----------- |
| `@tailwindcss/turbopack` | 4.3.3    | MIT        | Tailwind v4 빌드          | 사용 (빌드) |
| `@types/node`            | 20.19.43 | MIT        | Node 타입                 | 사용 (빌드) |
| `@types/react`           | 19.3.0   | MIT        | React 타입                | 사용 (빌드) |
| `@types/react-dom`       | 19.3.0   | MIT        | React DOM 타입            | 사용 (빌드) |
| `eslint`                 | 9.39.5   | MIT        | `npm run lint`            | 사용 (검사) |
| `eslint-config-next`     | 16.4.5   | MIT        | Next.js ESLint 설정       | 사용 (검사) |
| `prettier`               | 3.9.10   | MIT        | 포맷                      | 사용 (검사) |
| `tailwindcss`            | 4.3.3    | MIT        | 스타일. `app/globals.css` | 사용 (빌드) |
| `typescript`             | 5.9.3    | Apache-2.0 | 타입 검사·컴파일          | 사용 (빌드) |

## 2. 라이선스 빈칸과 GPL·AGPL

위 표의 `license` 칸은 모두 값이 있다. GPL, AGPL, LGPL 문자열은 없다. 빈 칸으로 따로 뺄 패키지도 없다.

이중 라이선스는 `@portone/browser-sdk`의 `(MIT OR Apache-2.0)`과 `@portone/server-sdk`의 `(Apache-2.0 OR MIT)`다. GPL 계열은 아니다.

## 3. 외부 서비스

코드가 부르는 서비스만 적는다. 새 카드 결제는 NHN KCP다. OpenAI는 2026-12-07 콘솔에서 본 표시명과 프로젝트를 적고, 회사 계정 소유권은 확인하지 않았다. 다른 서비스의 계정 주인은 확인하지 않았다.

| 서비스            | 쓰는 곳                                                                                                                                                                                                                     | 계정 주인                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Supabase          | 인증, Postgres, 상품·주문·결과지·사용량. `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`                                                                                                        | `[확인 필요]`                                                                                                               |
| Vercel            | 호스팅. `main`이 운영 배포. 함수 지역 `vercel.json`의 `icn1`. 운영 주소는 https://angelsaju.com                                                                                                                             | `[확인 필요]`                                                                                                               |
| NHN KCP           | 새 카드 결제. 서버 `lib/payments/kcp.ts`. 거래등록 `startSajuKcpCheckout`, `startSajuChatKcpCheckout`. 복귀 `POST /api/kcp/return`. 테스트 서버 `stg-spl.kcp.co.kr`, 테스트 사이트코드 `T0000`. 웹훅 없음. 환경 변수 `KCP_ENV`, `KCP_SITE_CD`, `KCP_CERT_INFO`, `KCP_PRIVATE_KEY`, `KCP_PRIVATE_KEY_PASSWORD`. 값은 적지 않음 | 계약 후 받은 사이트코드·인증서로 운영 전환. 계정 주인은 `[확인 필요]` |
| Google Gemini API | 개발용 JSON 호출. `https://generativelanguage.googleapis.com` (`lib/ai/gemini.ts`). 운영 결과지에는 쓰지 않음. 2026-12-03 확인은 [배포·운영](operations.md) 5장                                                             | `[확인 필요]`                                                                                                               |
| OpenAI API        | JSON 호출. `https://api.openai.com/v1/responses` (`lib/ai/openai.ts`)는 `store: false`를 보낸다. 뜻은 아래 OpenAI 응답 저장. 2026-12-04 운영·미리보기는 `mock`이고, 공개할 때 OpenAI를 쓴다. [배포·운영](operations.md) 5장 | 2026-12-07 콘솔에서 표시명 Personal인 조직에 프로젝트 `angelsaju`가 보였다. 회사 계정 소유권과 운영 배포가 그 프로젝트에 연결되는지는 확인하지 않았다. 인도 때 고객(쪽집게천사) 계정에서 키를 새로 만들어 교체 |
| Resend            | 예약 확정·문의 답변 메일. `https://api.resend.com/emails` (`lib/email/send-resend.ts`). AI 사주 결과지 메일은 이 코드에 없다                                                                                                | `[확인 필요]`                                                                                                               |
| Railway Storage   | 강의 영상 비공개 버킷. `lib/lectures/video/railway.ts`. AI 사주 이미지는 여기 있지 않음                                                                                                                                     | `[확인 필요]`                                                                                                               |

### OpenAI 응답 저장

`lib/ai/openai.ts`는 `POST https://api.openai.com/v1/responses` 본문에 `store: false`를 넣는다. 이 값은 Responses API가 답변을 나중에 조회할 수 있도록 저장하는 설정을 끈다. [Responses 생성](https://developers.openai.com/api/reference/resources/responses/methods/create)의 `store`는 만든 답변을 나중에 API로 조회하도록 저장할지이고, 빼면 기본은 `true`이며 `true`이면 최소 30일 저장한다(2026-12-07).

공식 근거는 2026-12-07에 읽은 [Data controls in the OpenAI platform](https://developers.openai.com/api/docs/guides/your-data)이다. 그 문서는 API에 남는 데이터를 애플리케이션 상태와 남용 방지 로그로 나눈다. `store: false`로 끄는 것은 애플리케이션 상태 가운데 응답을 나중에 다시 조회하도록 저장하는 쪽이다. 남용 방지 로그는 그 값으로 꺼지지 않는다. 남용 방지 로그의 기본 보관과 프로젝트별 설정도 그 재조회용 저장과 별개다.

애플리케이션 상태. 문서는 `/v1/responses`가 기본으로, 또는 `store`가 `true`일 때, 응답 데이터를 최소 30일 저장한다고 적는다. 이 코드는 `store: false`로 그 재조회용 저장을 끈다. 본문에는 `background`, 음성, 이미지, 파일을 넣지 않는다. 같은 절이 그 기능에 적어 둔 임시 저장은 이 요청에 해당하지 않는다. 같은 절은 프롬프트 캐시가 GPU에 암호화된 값을 애플리케이션 상태로 최대 24시간 둘 수 있다고 적는다. 이 호출에서 그 캐시가 생기는지는 `[확인 필요]`다.

남용 방지 로그. 문서는 이 로그를 API 사용마다 기본으로 만들고, 법령이 더 긴 보관을 요구하거나 서비스 또는 제3자를 해로부터 보호하는 데 합리적으로 필요한 경우를 빼면 최대 30일 보관한다고 적는다. 승인을 받은 조직은 조직 설정과 프로젝트 설정을 따로 둔다. 프로젝트는 `default`로 조직 설정을 따르거나, Zero Data Retention, Modified Abuse Monitoring, None 가운데 하나를 고른다. None은 그 프로젝트에서 Zero Data Retention과 Modified Abuse Monitoring을 끈다. 이 로그는 `store: false`가 끄는 응답 재조회용 저장이 아니다.

2026-12-07 콘솔에서 표시명이 Personal인 조직에 프로젝트 `angelsaju`가 보였다. Sharing 세 항목은 Disabled였고, API call logging은 Enabled per call이었다. 콘솔의 API call logging은 그 화면의 호출 기록 설정이다. 코드의 `store: false`가 끄는 응답 재조회용 저장과, 위 문서의 남용 방지 로그와는 따로 적는다.

확인하지 않은 것. 그 조직의 회사 계정 소유권, 운영 배포와 프로젝트 `angelsaju`의 연결, 그 프로젝트의 남용 방지 로그 보관 값, Zero Data Retention·Modified Abuse Monitoring 승인 여부는 확인하지 않았다. 위 최대 30일은 문서의 기본 설명이다. 문서는 플랫폼 기본으로 2023-03-01부터 API로 보낸 데이터를 모델 학습에 쓰지 않고, 고객이 명시적으로 동의한 경우만 예외라고 적는다.

## 4. 글꼴·이미지

Pretendard. 앱은 `app/layout.tsx`가 `next/font/local`로 `app/fonts/PretendardVariable.woff2`를 불러 모든 화면(AI 사주 포함)에 쓴다. 라이선스 원문은 `app/fonts/Pretendard-LICENSE.txt`다. SIL Open Font License 1.1이고, 예약된 글꼴 이름은 Pretendard다. 저작권 표시는 2021년 Kil Hyung-jin이다. npm 패키지 `pretendard` 1.3.9도 `license`가 `OFL-1.1`이지만, 그 패키지를 import하는 코드는 없다.

AI 사주 캐릭터 이미지. `components/ai-saju/shell/characters.ts`의 `characterImageSrc`가 `/images/ai-saju/{키}-{square|tall}.webp`를 가리킨다. 파일은 아래 여섯 개다. 출처는 `[확인 필요]`다.

- `public/images/ai-saju/mago-square.webp`
- `public/images/ai-saju/mago-tall.webp`
- `public/images/ai-saju/seonnyeo-square.webp`
- `public/images/ai-saju/seonnyeo-tall.webp`
- `public/images/ai-saju/todak-square.webp`
- `public/images/ai-saju/todak-tall.webp`

캐릭터는 마고할머니, 선녀보살, 토닥토닥천사다. 화면에는 AI 표시를 붙인다.

근거: `package.json`, `package-lock.json`, `lib/payments/kcp.ts`, `app/api/kcp/return/route.ts`, `lib/payments/portone-client.ts`, `lib/payments/portone.ts`, `lib/payments/portone-webhook.ts`, `app/api/portone/webhook/route.ts`, `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`, `lib/lectures/video/railway.ts`, `lib/email/send-resend.ts`, `lib/ai/gemini.ts`, `lib/ai/openai.ts`, `lib/saju/calculate.ts`, `lib/saju/solar-terms.ts`, `components/home/banner.tsx`, `components/ui/drag-row.tsx`, `app/layout.tsx`, `app/fonts/Pretendard-LICENSE.txt`, `app/fonts/PretendardVariable.woff2`, `components/ai-saju/shell/characters.ts`, `public/images/ai-saju/mago-square.webp`, `public/images/ai-saju/mago-tall.webp`, `public/images/ai-saju/seonnyeo-square.webp`, `public/images/ai-saju/seonnyeo-tall.webp`, `public/images/ai-saju/todak-square.webp`, `public/images/ai-saju/todak-tall.webp`, `vercel.json`
