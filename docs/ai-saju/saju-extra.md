# 사주 결과지 재료 (십신, 세운, 월운)

결과지 풀이에 넣을 십신과 올해·달별 간지를 계산한다. 해석 문장, 화면, AI 호출은 만들지 않는다.
시각과 명식은 `docs/ai-saju/saju-calc.md`의 절기와 오호둔을 그대로 쓴다.

## 십신

십신은 일간과 다른 글자의 오행·음양으로 정한다. 음양이 같으면 왼쪽, 다르면 오른쪽이다.

| 오행 관계          | 음양이 같음 | 음양이 다름 |
| ------------------ | ----------- | ----------- |
| 같은 오행          | 비견        | 겁재        |
| 일간이 생하는 오행 | 식신        | 상관        |
| 일간이 극하는 오행 | 편재        | 정재        |
| 일간을 극하는 오행 | 편관        | 정관        |
| 일간을 생하는 오행 | 편인        | 정인        |

오행이 생하는 순서는 목→화→토→금→수→목이다. 극하는 순서는 목→토→수→화→금→목이다.

지지는 본기 천간 하나로만 십신을 매긴다. 지장간의 나머지 글자는 쓰지 않는다.

| 지지 | 子  | 丑  | 寅  | 卯  | 辰  | 巳  | 午  | 未  | 申  | 酉  | 戌  | 亥  |
| ---- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 본기 | 癸  | 己  | 甲  | 乙  | 戊  | 丙  | 丁  | 己  | 庚  | 辛  | 戊  | 壬  |

명식의 연·월·일·시 기둥마다 천간 십신과 지지 십신을 붙인다. 일주 천간은 일간 자신이라 십신 대신 "일간"이다. 태어난 시간을 모르면 시주는 null이다.

다섯 묶음은 일간을 빼고 센다. 시간을 모르면 시주의 두 글자도 빠진다.

| 묶음 | 십신       |
| ---- | ---------- |
| 비겁 | 비견, 겁재 |
| 식상 | 식신, 상관 |
| 재성 | 편재, 정재 |
| 관성 | 편관, 정관 |
| 인성 | 편인, 정인 |

정해진 천간·지지가 아니면 null이다. 예외를 던지지 않는다.

## 세운·월운

세운은 사주 해의 연주다. 해의 경계는 입춘이다. `yearFlow(2027)`의 기둥은 丁未다.

월운은 그 사주 해의 열두 달이다. 인월 입춘부터 다음 해 축월 소한까지 12절의 시작 순간을 순서대로 쓴다. 월간은 그 세운 천간의 오호둔이다. 양력 1월의 축월도 그 사주 해의 천간으로 매긴다. `monthFlows(2027)`의 첫달은 壬寅, 마지막은 癸丑이다.

`startUtcMs`는 절입 순간이다. `startSeoul`은 그 순간의 한국 실제 시계(`Asia/Seoul`)를 `YYYY-MM-DD HH:mm`까지 적는다. 초는 표시하지 않는다.
1900년부터 2099년 밖이거나 정수 해가 아니면 세운과 월운은 null이다.

## 결과지에서 쓰는 곳

- 연애 풀이: 관성과 재성
- 신년 풀이: 세운과 월운

청남 선생님 확인 필요.

## 공개 함수

```ts
export type TenGod =
  | "비견"
  | "겁재"
  | "식신"
  | "상관"
  | "편재"
  | "정재"
  | "편관"
  | "정관"
  | "편인"
  | "정인";

export function tenGodOfStem(dayStem: string, otherStem: string): TenGod | null;

export function tenGodOfBranch(dayStem: string, branch: string): TenGod | null;

export function chartTenGods(chart: SajuChart): {
  year: { stem: TenGod | "일간"; branch: TenGod };
  month: { stem: TenGod | "일간"; branch: TenGod };
  day: { stem: TenGod | "일간"; branch: TenGod };
  hour: { stem: TenGod | "일간"; branch: TenGod } | null;
} | null;

export function countTenGroups(chart: SajuChart): {
  비겁: number;
  식상: number;
  재성: number;
  관성: number;
  인성: number;
} | null;

export function monthStartsOfSajuYear(
  sajuYear: number,
): { branch: string; utcMs: number }[];

export function yearFlow(
  sajuYear: number,
): { year: number; pillar: { stem: string; branch: string } } | null;

export function monthFlows(sajuYear: number):
  | {
      index: number;
      branch: string;
      pillar: { stem: string; branch: string };
      startUtcMs: number;
      startSeoul: string;
    }[]
  | null;
```
