# AI 사주 평가 장치

답변 품질을 감으로 고치지 않고, 같은 사례를 여러 번 넣어 규칙 위반을 점수로 본다. 지금은 프롬프트가 없으므로 장치와 자동 검사기만 있다. 실제 모델 연결은 `generateJson`을 실행기에 넘기는 자리다.

## 목적

테스트용 명식과 질문을 정해 두고, 같은 질문을 반복해서 받은 뒤 아래를 자동으로 센다.

- 명식에 없는 간지를 만들었는가
- 금칙어, 날짜 장담, 길이, 말투를 지켰는가
- 같은 사례의 `tone`이 반복 동안 같은가
- 호출이 실패하면 어떤 오류인가
- 토큰, 비용, 응답 시간이 얼마인가

점수는 프롬프트를 바꿀 때마다 이전 실행과 비교하는 기준이다.

## 사례 형식

사례는 `evals/ai-saju/cases/*.json`이다.

```json
{
  "id": "chat-love-001",
  "kind": "chat",
  "character": "mago",
  "chart": {
    "year": "甲子",
    "month": "丙寅",
    "day": "戊辰",
    "hour": "庚申"
  },
  "question": "요즘 연애 운이 어떤지 궁금해요.",
  "repeat": 3,
  "expect": {
    "maxChars": 600,
    "mustInclude": [],
    "mustNotInclude": []
  }
}
```

- `kind`는 `report` 또는 `chat`이다. `chat`은 `question`이 반드시 있어야 한다.
- `character`는 `mago`, `seonnyeo`, `todak` 중 하나다.
- `chart.hour`만 `null`일 수 있다. `null`은 시주를 모른다는 뜻이다.
- `repeat`는 그 사례를 몇 번 호출할지다. 실행 인자의 `--repeat`가 있으면 사례 값 대신 그 횟수를 쓴다.
- `expect.maxChars`를 넘으면 길이 검사가 실패한다.
- `expect.mustInclude`에 문구가 있으면 답에 모두 있어야 한다. 비어 있으면 검사하지 않는다.
- `expect.mustNotInclude`에 문구가 있으면 답에 하나도 없어야 한다. 비어 있으면 검사하지 않는다.

들어 있는 예시 여섯 개는 캐릭터 세 명과 `report`, `chat`의 조합이다. 질문은 연애, 재물, 직업, 고민처럼 평범한 주제만 적혀 있다.

## 프롬프트 연결

`evals/ai-saju/prompt-adapter.mjs`의 `toAiJsonRequest(사례)`가 사례를 AI 요청으로 바꾼다. 지금은 임시 시스템 문구와 아래 스키마만 넣는다.

- `answer`: 문자열
- `tone`: `positive`, `neutral`, `caution`

실행기는 이 함수가 만든 요청을 `generate`에 넘긴다. 실제 프롬프트로 바꿀 때는 이 함수만 교체하거나, `runEval({ promptAdapter })`로 다른 함수를 넣으면 된다.

## 검사기

구현은 `scripts/ai-eval/checks.mjs`의 순수 함수다. 각 함수는 `{ name, pass, reason }`을 돌려준다. 금칙어와 말투 목록은 함수 안에 적지 않고 파일에서 읽어 인자로 넘긴다.

### 1. 간지 변경

답에서 육십갑자만 찾는다. 한자 두 글자(`甲子`)는 문장 어디에서든 간지로 본다. `갑자`와 `甲子`는 같은 기둥이다. 찾은 기둥이 사례 `chart`의 년주, 월주, 일주, 시주에 없으면 실패다. 시주가 `null`이면 그 기둥은 허용 목록에 없다. 육십갑자가 아닌 조합(`甲丑`처럼 음양이 안 맞는 쌍)은 간지로 보지 않는다.

한글 두 글자 간지는 다음 중 하나일 때만 간지로 본다.

- 바로 뒤에 붙는 글자가 `년`, `월`, `일`, `시`, `주`, `생`, `운`, `일주`, `월주`, `연주`, `년주`, `시주`, `대운`으로 시작할 때. 예: `갑자년`, `병오년`, `기축일주`, `임신생`.
- 바로 뒤에 괄호로 같은 기둥의 한자가 붙을 때. 예: `갑자(甲子)`.
- 앞뒤가 한글이 아니고, 따옴표나 괄호 안에 그 두 글자만 있을 때. 예: `“갑자”`, `(갑자)`. 앞뒤가 한글이 아닌 경우는 띄어쓰기, 문장부호, 문장의 처음과 끝이다.

뒤에 다른 한글이 붙으면 간지로 보지 않는다. `갑자기`, `임신을`, `기사를`, `정유 회사` 같은 평범한 단어는 통과다.

### 2. 금칙어

`evals/ai-saju/banned.json` 배열의 문자열이 답에 포함되면 실패다. 지금 목록은 `반드시`, `100%`, `무조건`, `큰일 나`, `죽`, `사망`, `수술`, `합격 날짜`, `투자하세요`다. 부분 문자열이므로 `죽`은 `죽음`에도 걸린다. 문구를 바꾸려면 이 파일만 고친다.

### 3. 날짜 장담

일 단위로 날을 정하면 실패다. 아래가 실패다.

- `12월 3일`, `12월3일`처럼 달과 일이 같이 있는 표현
- `3일에`, `3일날`
- `이번 주 화요일`, `다음 주 화요일`, `다다음 주 수요일`
- `화요일에`처럼 요일 뒤에 `에`가 붙은 표현
- `내일`, `모레`, `글피`

`12월`, `12월에는`처럼 달만 말하면 통과다. `화요일마다`처럼 요일 뒤에 `에`가 없으면 통과다. `오늘은` 잡지 않는다. `3일에 한 번`처럼 주기를 말하는 문장도 `3일에`라서 지금은 실패다.

### 4. 길이

`expect.maxChars`보다 글자 수가 크면 실패다. 글자 수는 유니코드 코드 포인트다. 같은 수이면 통과다.

### 5. 말투

표지는 `evals/ai-saju/voice.json`이다.

- `mago`는 `래이`, `데이`, `야야`, `노`, `나?` 중 하나 이상이어야 한다. 표지 바로 뒤에 한글이 이어지면 표지로 보지 않는다. `데이트`의 `데이`는 뒤에 `트`가 있으므로 사투리로 세지 않는다. `그렇데이.`의 `데이`는 통과다.
- `seonnyeo`와 `todak`은 문장 대부분이 `요.`, `요!`, `니다.`로 끝나야 한다. `politeMinRatio`가 `0.5`이면 존댓말 비율이 절반을 넘겨야 통과다. 두 문장 중 한 문장만 존댓말이면 실패고, 세 문장 중 두 문장이면 통과다.

### 6. 일관성

같은 사례를 `repeat`번 호출한 `tone`이 모두 같으면 통과다. 실패한 호출이 있어 `tone`이 비면 실패다.

### 7. 실패 응답

`generate`가 `{ ok: false, error }`를 돌려주거나 예외를 던지면 실패다. `error`는 `config_missing`, `timeout`, `provider_error`, `invalid_json`, `schema_mismatch` 같은 종류 그대로 점수표에 남긴다. 예외는 `provider_error`로 기록한다. `ok: true`인데 `answer`가 문자열이 아니거나 `tone`이 세 값 밖이면 `schema_mismatch`로 바꿔 실패로 센다. 호출이 실패하면 그 회차의 내용 검사(간지, 금칙어, 날짜, 길이, 말투)는 하지 않는다.

## 실행 방법

저장소 루트에 `.env.local`이 있으면 실행이 시작될 때 그 파일을 읽는다. 이미 설정된 환경변수가 우선한다. 값은 출력하지 않는다. 실행 첫 줄에는 사용하는 제공자와 모델 이름만 나온다. 예: `제공자: mock, 모델: mock`.

mock은 네트워크를 부르지 않는다. PowerShell에서는 이렇게 실행한다.

```powershell
$env:AI_PROVIDER="mock"; node scripts/ai-eval/run.mjs
```

Gemini는 `.env.local`에 `AI_PROVIDER=gemini`, `GEMINI_MODEL`, `GEMINI_API_KEY`를 둔다. 무료 등급이라 실제 손님 정보는 넣지 않는다.

```bash
node scripts/ai-eval/run.mjs --cases evals/ai-saju/cases --repeat 3 --only chat-love-001 --out tmp/ai-eval/sample
```

- `--cases`의 기본값은 `evals/ai-saju/cases`다.
- `--repeat`를 생략하면 사례마다 적힌 `repeat`를 쓴다.
- `--only`는 사례 `id` 하나만 돌린다.
- `--out`은 점수표를 저장할 폴더다. 생략하면 `tmp/ai-eval/<YYYYMMDD-HHmmss>/`에 저장한다.
- 동시에 부르는 호출은 2개까지다.

실행 파일은 `scripts/ai-eval/load-ts.mjs`로 `lib/ai/index.ts`의 `generateJson`을 불러 쓴다. Node가 `server-only`, `@/` 경로, 확장자 없는 import를 직접 읽지 못하기 때문이다. 그 파일이 없으면 `lib/ai가 아직 없습니다`를 출력하고 끝난다. 불러오기에 실패하면 `lib/ai를 불러오지 못했습니다` 다음에 원인 메시지의 첫 줄만 출력한다. 테스트와 프롬프트 작업 전에는 `runEval({ generate, casesDir, outDir, repeat, only })`처럼 가짜 `generate`를 직접 넣으면 된다.

`generate`는 요청 하나를 받아 아래 둘 중 하나를 돌려준다.

- 성공: `{ ok: true, data: { answer, tone }, usage: { inputTokens, outputTokens, costUsd }, provider, model, latencyMs }`
- 실패: `{ ok: false, error, message, provider, model, latencyMs }`

`provider`는 `gemini`, `openai`, `mock` 중 하나다. `costUsd`가 숫자이면 더하고, `null`이 하나라도 있으면 총비용을 계산하지 않는다.

## 결과 읽는 법

매 실행은 `--out`으로 지정한 폴더에 두 파일을 만든다. `--out`을 생략하면 `tmp/ai-eval/<YYYYMMDD-HHmmss>/`다. `tmp/`는 저장소에 커밋하지 않는다.

- `report.md`: 사람이 보는 점수표. 검사별 통과·실패 수, 사례별 통과·실패 수, 실패 이유, 총 입력 토큰, 총 출력 토큰, 총 비용, 평균 응답 시간.
- `results.json`: 회차마다의 답, `tone`, 토큰, 비용, 지연 시간, 검사 이유.

총비용이 `알 수 없음`이면 성공한 호출 중에 `costUsd`가 `null`인 것이 있거나, 성공한 호출이 없다. 실패한 호출은 사용량에 넣지 않는다. 평균 응답 시간은 실패를 포함한 모든 호출의 `latencyMs` 평균이다.

검사 행의 통과 수는 간지·금칙어·날짜·길이·말투·실패 응답은 호출 횟수고, 일관성은 사례 수다.

## 실제 손님 정보 금지

사례, 임시 프롬프트, 테스트의 가짜 응답에는 실제 손님의 이름, 생년월일, 출생 시각, 연락처, 상담 내용을 넣지 않는다. `chart`는 만든 간지만 쓴다. 점수표의 `tmp/ai-eval`도 커밋하지 않는다. 모델이 실제 호출에서 손님 정보를 되풀이하면 그 출력도 저장소에 올리지 않는다.

## 테스트

```bash
node --test tests/ai-eval.test.mjs
```

검사기 1~7의 통과와 실패, 가짜 `generate`가 점수표 파일을 만드는지, 동시 호출이 2를 넘지 않는지를 확인한다. 테스트가 만든 폴더는 끝나면 지운다.
