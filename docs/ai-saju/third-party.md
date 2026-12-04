# AI 사주 외부 구성요소·라이선스

이 글은 계약 인도물 중 외부 구성요소·라이선스 목록의 초안이다. 패키지 표는 `package.json`의 `dependencies`와 `devDependencies` 전체다. 버전은 `package-lock.json`의 `packages["node_modules/<이름>"].version`이다. 라이선스는 그 패키지 설치본 `package.json`의 `license` 칸이다. 확인 일자는 2026-12-04이고, 기준 잠금 파일은 `main` `3db5df70e672fc408fde62e2e3e13c30466ae24d`에 포함된 잠금 파일이다.

"AI 사주" 열은 이 기능의 화면·`lib/ai`·`lib/ai-saju`·`lib/saju`·`lib/payments`·관리자 사주 화면이 그 패키지를 불러 쓰거나, 그 화면의 글꼴·빌드에 쓰면 `사용`이다. OpenAI와 포트원의 계정 주체는 2026-12-04 콘솔 기준이다. 다른 서비스의 계정 주인은 코드에 없으므로 `[확인 필요]`다. 키와 비밀값은 적지 않는다.

## 1. npm 패키지

### dependencies

| 이름                            | 버전     | 라이선스            | 쓰는 곳                                                                                         | AI 사주    |
| ------------------------------- | -------- | ------------------- | ----------------------------------------------------------------------------------------------- | ---------- |
| `@aws-sdk/client-s3`            | 3.1181.0 | Apache-2.0          | 강의 영상 버킷. `lib/lectures/video/railway.ts`                                                 | 사용 안 함 |
| `@aws-sdk/s3-request-presigner` | 3.1181.0 | Apache-2.0          | 강의 영상 서명 주소. 같은 파일                                                                  | 사용 안 함 |
| `@portone/browser-sdk`          | 0.2.1    | (MIT OR Apache-2.0) | 결과지 결제창. `lib/payments/portone-client.ts`가 `@portone/browser-sdk/v2`를 불러 씀           | 사용       |
| `@portone/server-sdk`           | 0.20.4   | (Apache-2.0 OR MIT) | 웹훅 서명 검증. `lib/payments/portone-webhook.ts`가 `Webhook`을 불러 씀                         | 사용       |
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

코드가 부르는 서비스만 적는다. OpenAI와 포트원만 2026-12-04에 계정 주체를 적었다. 다른 서비스의 계정 주인은 확인하지 않았다.

| 서비스            | 쓰는 곳                                                                                                                                                                                                                     | 계정 주인                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Supabase          | 인증, Postgres, 상품·주문·결과지·사용량. `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`                                                                                                        | `[확인 필요]`                                                                                                               |
| Vercel            | 호스팅. `main`이 운영 배포. 함수 지역 `vercel.json`의 `icn1`. 운영 주소는 https://angelsaju.com                                                                                                                             | `[확인 필요]`                                                                                                               |
| 포트원            | 결과지 테스트 결제. 브라우저는 `@portone/browser-sdk`, 서버 단건 조회는 `https://api.portone.io` (`lib/payments/portone.ts`). 웹훅은 `POST /api/portone/webhook` (`lib/payments/portone-webhook.ts`, `@portone/server-sdk`) | 2026-12-04 현재 회사(엠지미디어) 계정. 인도 때 고객(쪽집게천사) 계정으로 이전. 테스트 채널은 [포트원 결제 확인](portone.md) |
| Google Gemini API | 개발용 JSON 호출. `https://generativelanguage.googleapis.com` (`lib/ai/gemini.ts`). 운영 결과지에는 쓰지 않음. 2026-12-03 확인은 [배포·운영](operations.md) 5장                                                             | `[확인 필요]`                                                                                                               |
| OpenAI API        | JSON 호출. `https://api.openai.com/v1/responses` (`lib/ai/openai.ts`). 2026-12-04 운영·미리보기는 `mock`이고, 공개할 때 OpenAI를 쓴다. [배포·운영](operations.md) 5장                                                       | 2026-12-04 현재 회사(엠지미디어) 계정, 프로젝트 `angelsaju`. 인도 때 고객(쪽집게천사) 계정에서 키를 새로 만들어 교체        |
| Resend            | 예약 확정·문의 답변 메일. `https://api.resend.com/emails` (`lib/email/send-resend.ts`). AI 사주 결과지 메일은 이 코드에 없다                                                                                                | `[확인 필요]`                                                                                                               |
| Railway Storage   | 강의 영상 비공개 버킷. `lib/lectures/video/railway.ts`. AI 사주 이미지는 여기 있지 않음                                                                                                                                     | `[확인 필요]`                                                                                                               |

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

근거: `package.json`, `package-lock.json`, `lib/payments/portone-client.ts`, `lib/payments/portone.ts`, `lib/payments/portone-webhook.ts`, `app/api/portone/webhook/route.ts`, `lib/supabase/admin.ts`, `lib/supabase/server.ts`, `lib/supabase/public.ts`, `lib/lectures/video/railway.ts`, `lib/email/send-resend.ts`, `lib/ai/gemini.ts`, `lib/ai/openai.ts`, `lib/saju/calculate.ts`, `lib/saju/solar-terms.ts`, `components/home/banner.tsx`, `components/ui/drag-row.tsx`, `app/layout.tsx`, `app/fonts/Pretendard-LICENSE.txt`, `app/fonts/PretendardVariable.woff2`, `components/ai-saju/shell/characters.ts`, `public/images/ai-saju/mago-square.webp`, `public/images/ai-saju/mago-tall.webp`, `public/images/ai-saju/seonnyeo-square.webp`, `public/images/ai-saju/seonnyeo-tall.webp`, `public/images/ai-saju/todak-square.webp`, `public/images/ai-saju/todak-tall.webp`, `vercel.json`
