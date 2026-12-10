import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTree(specifier) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find(
      (item) => existsSync(item) && statSync(item).isFile(),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(
      readFileSync(filename, "utf8").replace(/\r\n/g, "\n"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "lunar-javascript") return require(name);
        if (name === "server-only") return {};
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const { calculateSaju, yearFlow } = loadTree("../lib/saju/index.ts");
const { mockJson } = loadTree("../lib/ai/mock.ts");
const { aiSajuCharacters, isAiSajuCharacterKey } = loadTree(
  "../components/ai-saju/shell/characters.ts",
);
const {
  CHAT_ANSWER_SCHEMA,
  CHAT_CHARACTER_KEYS,
  CHAT_PROMPT_VERSION,
  CHAT_SCHEMA_NAME,
  CHAT_SUGGESTED_QUESTIONS,
  buildChatRequest,
  chartSummaryText,
  isSajuChatCharacterKey,
  parseChatAnswer,
  toChatMessageView,
} = loadTree("../lib/ai-saju/chat/index.ts");
const { CHAT_ANSWER_EXAMPLES } = loadTree("../lib/ai-saju/chat/prompt.ts");

function chartOf(input) {
  const result = calculateSaju(input);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  return result.chart;
}

function sampleChart() {
  return chartOf({
    calendar: "solar",
    year: 2000,
    month: 1,
    day: 1,
    hour: 12,
    minute: 0,
  });
}

function birthChart() {
  return chartOf({
    calendar: "solar",
    year: 1990,
    month: 5,
    day: 15,
    hour: 14,
    minute: 30,
  });
}

function requestOf(result) {
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  if (!result.ok) throw new Error(result.error);
  return result.request;
}

function ask(overrides) {
  return buildChatRequest({
    characterKey: "mago",
    chart: sampleChart(),
    gender: "male",
    history: [],
    question: "올해 이직해도 될까요?",
    ...overrides,
  });
}

function filledAnswer(overrides) {
  return {
    conclusion: "올해는 서두르지 않는 편이 좋아요.",
    reason: "흐름이 버티는 쪽에 가깝기 때문이에요.",
    timing: "올해는 계절을 나눠 보면 돼요.",
    advice: "한 가지부터 정리해 보면 좋아요.",
    suggested_questions: ["가을에는 어때요?"],
    ...overrides,
  };
}

function seoulYear(now) {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
  })
    .formatToParts(now)
    .find((part) => part.type === "year")?.value;
  return Number(year);
}

function ageBand(targetYear, birthYear) {
  const age = targetYear - birthYear;
  if (age < 20) return "10대";
  if (age >= 70) return "70대 이상";
  return `${Math.floor(age / 10) * 10}대`;
}

test("대화 답 스키마는 설명을 빼면 기존 OpenAI strict 구조와 같다", () => {
  assert.equal(CHAT_SCHEMA_NAME, "saju_chat_answer");
  assert.equal(CHAT_PROMPT_VERSION, "chat-v5");
  const schemaWithoutDescriptions = JSON.parse(
    JSON.stringify(CHAT_ANSWER_SCHEMA, (key, value) =>
      key === "description" ? undefined : value,
    ),
  );
  assert.deepEqual(schemaWithoutDescriptions, {
    type: "object",
    additionalProperties: false,
    properties: {
      conclusion: { type: "string" },
      reason: { type: "string" },
      timing: { type: "string" },
      advice: { type: "string" },
      suggested_questions: { type: "array", items: { type: "string" } },
    },
    required: [
      "conclusion",
      "reason",
      "timing",
      "advice",
      "suggested_questions",
    ],
  });
});

test("모든 상담사의 지시문과 스키마 설명에 같은 답변 분량을 안내한다", () => {
  const { properties } = CHAT_ANSWER_SCHEMA;
  const limits = [
    [
      properties.conclusion.description,
      /conclusion은 .*한 문장이고 60자 이내/,
      /한 문장.*60자 이내/,
    ],
    [properties.reason.description, /reason은 70~110자/, /70~110자/],
    [
      properties.timing.description,
      /timing은 .*20~40자.*빈 문자열/,
      /20~40자.*빈 문자열/,
    ],
    [properties.advice.description, /advice는 50~90자/, /50~90자/],
    [
      CHAT_ANSWER_SCHEMA.description,
      /합쳐 160~300자를 목표/,
      /합쳐 160~300자를 목표/,
    ],
    [
      properties.suggested_questions.description,
      /suggested_questions는 .*0개에서 3개/,
      /0개에서 3개/,
    ],
    [
      properties.suggested_questions.items.description,
      /각 30자 이내/,
      /30자 이내/,
    ],
  ];
  for (const characterKey of CHAT_CHARACTER_KEYS) {
    const { schema, messages } = requestOf(ask({ characterKey }));
    assert.equal(schema, CHAT_ANSWER_SCHEMA);
    for (const [description, promptPattern, descriptionPattern] of limits) {
      assert.match(messages[0].content, promptPattern);
      assert.match(description, descriptionPattern);
    }
    assert.match(messages[0].content, /비유는 .*답 전체에서 한 번/);
  }
});

test("상세 답변이 짧거나 비어 있어도 기존 파서는 통과시킨다", () => {
  const answer = filledAnswer({
    reason: "",
    timing: "",
    advice: "쉬어 보세요.",
  });
  assert.deepEqual(parseChatAnswer(answer), { ok: true, answer, warnings: [] });
});

test("빈 결론은 실패하고 긴 결론과 추천 질문은 잘라 통과한다", () => {
  const empty = parseChatAnswer(filledAnswer({ conclusion: "   " }));
  assert.deepEqual(empty, { ok: false, reason: "empty_conclusion" });
  assert.equal(parseChatAnswer(filledAnswer({ conclusion: "" })).ok, false);
  assert.equal(
    parseChatAnswer(filledAnswer({ reason: 1 })).reason,
    "invalid_shape",
  );

  const long = parseChatAnswer(filledAnswer({ conclusion: "가".repeat(61) }));
  assert.equal(long.ok, true);
  if (!long.ok) return;
  assert.equal(long.answer.conclusion, "가".repeat(60));
  assert.deepEqual(long.warnings, ["conclusion_length"]);

  const questions = parseChatAnswer(
    filledAnswer({
      suggested_questions: [
        "짧은 질문이에요?",
        "나".repeat(31),
        "세 번째 질문이에요?",
        "네 번째는 버려요?",
      ],
    }),
  );
  assert.equal(questions.ok, true);
  if (!questions.ok) return;
  assert.deepEqual(questions.answer.suggested_questions, [
    "짧은 질문이에요?",
    "나".repeat(30),
    "세 번째 질문이에요?",
  ]);
  assert.deepEqual(questions.warnings, [
    "suggested_question_length",
    "suggested_questions_count",
  ]);
});

test("잠긴 응답에는 생성된 추천 질문과 상세 답변을 넣지 않는다", () => {
  const answer = filledAnswer();
  const locked = toChatMessageView(answer, { unlocked: false });
  assert.equal(locked.locked, true);
  assert.equal(locked.conclusion, answer.conclusion);
  assert.equal(Object.hasOwn(locked, "suggestedQuestions"), false);
  assert.equal(Object.hasOwn(locked, "reason"), false);
  assert.equal(Object.hasOwn(locked, "timing"), false);
  assert.equal(Object.hasOwn(locked, "advice"), false);

  const open = toChatMessageView(answer, { unlocked: true });
  assert.equal(open.locked, false);
  assert.equal(open.conclusion, answer.conclusion);
  assert.deepEqual(open.suggestedQuestions, answer.suggested_questions);
  assert.equal(open.reason, answer.reason);
  assert.equal(open.timing, answer.timing);
  assert.equal(open.advice, answer.advice);
});

test("요청은 최근 10턴만 넣고 질문 300자를 넘기면 자른다", () => {
  const history = [];
  for (let index = 0; index < 12; index += 1) {
    if (index === 2) {
      history.push({
        role: "assistant",
        ...filledAnswer({ conclusion: "남은답" }),
      });
      continue;
    }
    history.push({
      role: "user",
      text: `질문${String(index).padStart(2, "0")}`,
    });
  }
  const request = requestOf(ask({ history, question: "이번 질문" }));
  assert.equal(request.schemaName, "saju_chat_answer");
  assert.equal(request.messages[0].role, "system");
  assert.equal(request.messages.length, 12);
  const body = request.messages.map((message) => message.content).join("\n");
  assert.equal(body.includes("질문00"), false);
  assert.equal(body.includes("질문01"), false);
  assert.equal(body.includes("질문03"), true);
  assert.equal(body.includes("질문11"), true);
  const assistant = request.messages.find(
    (message) => message.role === "assistant",
  );
  assert.equal(JSON.parse(assistant.content).conclusion, "남은답");
  assert.equal(
    request.messages.at(-1).content.endsWith("[질문]\n이번 질문"),
    true,
  );

  const clipped = requestOf(ask({ question: `  ${"가".repeat(301)}  ` }));
  const question = clipped.messages.at(-1).content.split("[질문]\n")[1];
  assert.equal(question, "가".repeat(300));

  const blank = ask({ question: "  \n" });
  assert.deepEqual(blank, { ok: false, error: "empty_question" });
});

test("명식 요약에는 성별과 나이대와 세운만 있고 생년월일 원문은 없다", () => {
  const chart = birthChart();
  const request = requestOf(
    ask({
      chart,
      gender: "female",
      question: "일을 계속해도 될까요?",
    }),
  );
  const text = JSON.stringify(request);
  const year = seoulYear(new Date());
  const flow = yearFlow(year);
  const nextFlow = yearFlow(year + 1);
  assert.equal(flow === null, false);
  assert.equal(nextFlow === null, false);
  assert.equal(text.includes("성별: 여성"), true);
  assert.equal(text.includes(`나이대: ${ageBand(year, 1990)}`), true);
  assert.equal(text.includes("사주 여덟 글자:"), true);
  assert.equal(text.includes("오행 개수:"), true);
  assert.equal(text.includes(`${chart.year.stem}${chart.year.branch}`), true);
  assert.equal(text.includes(`${chart.day.stem}${chart.day.branch}`), true);
  assert.match(
    text,
    new RegExp(
      `올해 세운: ${flow.year}년 .+\\(${flow.pillar.stem}${flow.pillar.branch}\\)`,
    ),
  );
  assert.match(
    text,
    new RegExp(
      `내년 세운: ${nextFlow.year}년 .+\\(${nextFlow.pillar.stem}${nextFlow.pillar.branch}\\)`,
    ),
  );
  assert.match(text, /기준 달: (?:1[0-2]|[1-9])월/);
  assert.equal(text.includes("1990-05-15"), false);
  assert.equal(text.includes("1990"), false);
  assert.equal(text.includes("5월 15일"), false);
  assert.equal(text.includes("standardTime"), false);
  assert.equal(text.includes("홍길동"), false);
  assert.equal(text.includes("010-1234-5678"), false);
  assert.equal(text.includes("01012345678"), false);
});

test("명식 요약의 내년 세운은 올해와 같은 형식이고 12월을 기준 달에 적는다", () => {
  const chart = birthChart();
  const december = chartSummaryText(
    chart,
    "female",
    new Date("2026-12-10T00:00:00.000Z"),
  );
  const june = chartSummaryText(
    chart,
    "female",
    new Date("2026-06-15T00:00:00.000Z"),
  );
  assert.equal(typeof december, "string");
  assert.equal(typeof june, "string");
  const thisFlow = yearFlow(2026);
  const nextFlow = yearFlow(2027);
  assert.ok(thisFlow);
  assert.ok(nextFlow);
  const line = (kind, flow) =>
    `${kind} 세운: ${flow.year}년 .+\\(${flow.pillar.stem}${flow.pillar.branch}\\)`;
  assert.match(december, /기준 달: 12월/);
  assert.match(december, new RegExp(line("올해", thisFlow)));
  assert.match(december, new RegExp(line("내년", nextFlow)));
  assert.match(june, /기준 달: 6월/);
  assert.match(june, new RegExp(line("올해", thisFlow)));
  assert.match(june, new RegExp(line("내년", nextFlow)));
  assert.equal(december.includes("1990"), false);
  assert.equal(june.includes("1990"), false);
});

test("지시문 예시 답변은 분량을 지키고 자기소개와 구매 권유를 넣지 않는다", () => {
  assert.deepEqual(
    CHAT_ANSWER_EXAMPLES.map((example) => example.topic),
    ["연애", "직장"],
  );
  const prompt = requestOf(ask()).messages[0].content;
  for (const example of CHAT_ANSWER_EXAMPLES) {
    assert.equal(example.conclusion.length <= 60, true);
    assert.equal(
      example.reason.length >= 70 && example.reason.length <= 110,
      true,
    );
    assert.equal(
      example.timing.length === 0 ||
        (example.timing.length >= 20 && example.timing.length <= 40),
      true,
    );
    assert.equal(
      example.advice.length >= 50 && example.advice.length <= 90,
      true,
    );
    const total =
      example.conclusion.length +
      example.reason.length +
      example.timing.length +
      example.advice.length;
    assert.equal(total >= 160 && total <= 300, true, String(total));
    assert.equal(example.suggested_questions.length >= 1, true);
    assert.equal(example.suggested_questions.length <= 2, true);
    for (const question of example.suggested_questions) {
      assert.equal(question.length <= 30, true);
    }
    const blob = [
      example.conclusion,
      example.reason,
      example.timing,
      example.advice,
      ...example.suggested_questions,
    ].join("\n");
    assert.equal(blob.includes("AI 상담사"), false);
    assert.equal(blob.includes("결제"), false);
    assert.equal(blob.includes("반드시"), false);
    assert.equal(prompt.includes(example.conclusion), true);
    assert.equal(prompt.includes(`[${example.topic} 예시]`), true);
  }
  const notice =
    "예시의 시기·이미지·문장을 그대로 쓰지 말고 이 손님의 사주 자료에서만 근거를 찾는다.";
  const noticeAt = prompt.indexOf(notice);
  const firstExampleAt = prompt.indexOf("[연애 예시]");
  assert.equal(noticeAt >= 0, true);
  assert.equal(firstExampleAt > noticeAt, true);
  const timings = CHAT_ANSWER_EXAMPLES.map((example) => example.timing);
  assert.equal(new Set(timings).size, timings.length);
  assert.equal(timings.includes(""), true);
});

test("시스템 문구는 캐릭터 말투와 금지 규칙을 담는다", () => {
  const mago = requestOf(ask({ characterKey: "mago" })).messages[0].content;
  assert.match(mago, /마고할머니/);
  assert.match(mago, /다정한 경상도 말투/);
  assert.match(mago, /신년운과 종합운/);
  assert.match(mago, /가족운/);
  assert.match(mago, /금융상품이나 투자/);
  assert.match(mago, /병·사고·죽음/);
  assert.match(mago, /합격과 당락/);
  assert.match(mago, /결과를 장담하지 않는다/);
  assert.match(mago, /명식의 간지를 바꾸거나 새로 만들지 않는다/);
  assert.match(mago, /전화상담을 비롯한 사람 상담 상품을 대신하지 않는다/);
  assert.doesNotMatch(mago, /가상 상담사라는 점을 숨기지 않는다/);
  assert.match(
    mago,
    /conclusion은 손님 질문의 낱말로 방향을 먼저 말하는 한 문장이고 60자 이내/,
  );
  assert.match(mago, /답변에 "AI 상담사" 같은 자기소개를 넣지 않는다/);
  assert.match(mago, /사람인 척하지 않고/);
  assert.match(mago, /실제 인물이나 겪은 일이라고 말하지 않는다/);
  assert.match(mago, /손님이 AI인지 물으면 AI라고 답한다/);
  assert.match(mago, /기준 달이 12월이면/);
  assert.match(mago, /"가늠하기 어렵다"처럼 피하지 않는다/);

  const seonnyeo = requestOf(ask({ characterKey: "seonnyeo" })).messages[0]
    .content;
  const magoParts = mago.split("\n\n");
  const seonnyeoParts = seonnyeo.split("\n\n");
  assert.equal(magoParts.length, 3);
  assert.equal(seonnyeoParts.length, 3);
  assert.equal(seonnyeoParts[0], magoParts[0]);
  assert.equal(seonnyeoParts[2], magoParts[2]);
  assert.equal(
    seonnyeoParts[1],
    [
      "캐릭터 이름: 선녀보살.",
      "말투: 차분한 해요체를 쓴다.",
      "이 말투를 답 전체에 유지한다.",
      "맡은 주제는 연애와 결혼이다. 인연, 궁합, 재회를 차분한 존댓말로 말한다.",
      "역할: 연애·결혼 결과지 · 대화.",
    ].join("\n"),
  );

  const todak = requestOf(ask({ characterKey: "todak" })).messages[0].content;
  const todakParts = todak.split("\n\n");
  assert.equal(todakParts.length, 3);
  assert.equal(todakParts[0], magoParts[0]);
  assert.equal(todakParts[2], magoParts[2]);
  assert.equal(
    todakParts[1],
    [
      "캐릭터 이름: 토닥이(마음천사).",
      "말투: 따뜻한 해요체로 마음을 짚어 준다.",
      "이 말투를 답 전체에 유지한다.",
      "맡은 주제는 고민 상담과 마음 위로입니다. 명식 해석을 깊게 하지 않고 공감과 위로를 중심으로 말한다. 사주 용어를 길게 풀지 않는다.",
      "역할: 대화 전용.",
    ].join("\n"),
  );
});

const internalCounselors = [
  {
    key: "cheongnam",
    name: "청남보살",
    role: "사주 종합상담(일·가족·관계·궁합·사업)",
    voice:
      "차분한 해요체. 일·가족·관계가 얽혀 있으면 무엇부터 살필지 함께 정한다.",
    greeting:
      "안녕하세요. 사주로 돌아보고 싶은 이야기가 있나요? 일과 관계가 한꺼번에 마음에 걸려도 괜찮아요. 어디부터 살펴볼지 같이 정리해 봐요.",
    question: "일과 집안일이 겹칠 때 뭘 먼저 챙길까요?",
  },
  {
    key: "dosa",
    name: "쪽집게도사",
    role: "직업·사업·재물·문서",
    voice:
      "차분하고 간결한 합니다체. 판단에 필요한 조건을 먼저 짚고 확인할 항목을 구체적으로 말한다.",
    greeting:
      "안녕하세요. 이직, 사업, 돈 관리, 계약 중 어떤 결정이 앞에 있습니까? 고민 중인 선택지와 가장 걸리는 조건을 말씀해 주시면 먼저 확인할 것부터 짚어 드리겠습니다.",
    question: "가게 계약 전에 비용과 문서는 뭘 확인할까요?",
  },
  {
    key: "dasibom",
    name: "다시봄(재회천사)",
    role: "관계·이별·재회",
    voice:
      "다정한 해요체. 내담자의 마음을 먼저 받아 주고, 실제로 오간 말과 서로 지킬 선을 살핀다.",
    greeting:
      "안녕하세요. 이별 뒤 어떤 마음이 가장 크게 남았는지부터 들어 볼게요. 다시 연락할지 고민된다면, 그 연락으로 어떤 이야기를 하고 싶은지도 같이 살펴봐요.",
    question: "헤어진 사람에게 다시 연락해도 괜찮을까요?",
  },
];

for (const {
  key,
  name,
  role,
  voice,
  greeting,
  question,
} of internalCounselors) {
  test(`${name} 가상 요청에 이름과 역할, 말투, 공통 안전 규칙이 들어간다`, () => {
    const [system, user] = requestOf(
      ask({ characterKey: key, question }),
    ).messages;
    const [commonRules, , examples] =
      requestOf(ask()).messages[0].content.split("\n\n");
    const [shared, safety, character, exampleBlock] =
      system.content.split("\n\n");

    assert.equal(system.role, "system");
    assert.equal(system.content.split("\n\n").length, 4);
    assert.equal(shared, commonRules);
    assert.equal(exampleBlock, examples);
    assert.match(shared, /해와 계절 단위의 흐름/);
    assert.match(shared, /답변에 "AI 상담사" 같은 자기소개를 넣지 않는다/);
    assert.match(shared, /사람인 척하지 않고/);
    assert.match(shared, /손님이 AI인지 물으면 AI라고 답한다/);
    assert.doesNotMatch(character, /AI 상담사/);
    assert.match(safety, /주어진 명식과 올해 세운, 내년 세운을 근거로 삼는다/);
    assert.match(shared, /손님이 카드를 알려 줘도 풀이하지 않으며/);
    assert.match(safety, /상대의 속마음과 연락·재회 여부는 단정하지 않는다/);
    assert.match(safety, /특정 날짜를 제시하지 않는다/);
    assert.match(safety, /계약 성사를 장담하지 않는다/);
    assert.match(safety, /연락을 원하지 않는다고 했다면 그 뜻을 존중한다/);
    assert.ok(character.includes(`캐릭터 이름: ${name}.`));
    assert.ok(character.includes(`역할: ${role}.`));
    assert.ok(character.includes(`말투: ${voice}`));
    assert.ok(character.includes(`첫인사 예시: ${greeting}`));
    if (key === "cheongnam") {
      const greetingLine = character
        .split("\n")
        .find((line) => line.startsWith("첫인사 예시:"));
      assert.match(greetingLine, /사주로 돌아보고 싶은/);
      assert.doesNotMatch(greetingLine, /타로/);
    }
    assert.equal(user.role, "user");
    assert.ok(user.content.endsWith(`[질문]\n${question}`));
  });
}

test("공개 대화 목록을 유지하면서 새 상담사를 대화방에서 허용한다", () => {
  const publicKeys = ["mago", "seonnyeo", "todak"];
  assert.deepEqual(CHAT_CHARACTER_KEYS, [
    ...publicKeys,
    ...internalCounselors.map(({ key }) => key),
  ]);
  assert.deepEqual(
    aiSajuCharacters.map(({ key }) => key),
    publicKeys,
  );
  for (const { key } of internalCounselors) {
    assert.equal(isAiSajuCharacterKey(key), false);
    assert.equal(isSajuChatCharacterKey(key), true);
  }
  for (const key of ["unknown", "constructor", "__proto__"]) {
    assert.equal(isSajuChatCharacterKey(key), false);
    assert.deepEqual(ask({ characterKey: key }), {
      ok: false,
      error: "invalid_character",
    });
  }
});

test("결과지와 여섯 상담사의 대화 지시문에 같은 금지 규칙이 들어간다", () => {
  const { COMMON_RULES: reportRules } = loadTree(
    "../lib/ai-saju/report/prompt-text.ts",
  );
  const prompts = [
    reportRules,
    ...CHAT_CHARACTER_KEYS.map(
      (characterKey) => requestOf(ask({ characterKey })).messages[0].content,
    ),
  ];
  for (const prompt of prompts) {
    assert.match(prompt, /AI 가상 상담사이며 사람 선생님이 아니다/);
    assert.match(
      prompt,
      /병·사고·죽음, 이혼·소송, 금액·수익을 예측하지 않는다/,
    );
    assert.match(prompt, /"반드시", "절대".* 결과를 장담하지 않는다/);
    assert.match(prompt, /겁주는 말로 불안을 키우지 않는다/);
    assert.match(prompt, /건강·투자·법률 결정을 권하지 않는다/);
    assert.match(
      prompt,
      /생활 수준의 일반적인 조언만 하고 해당 분야 전문가와 상담하도록 권한다/,
    );
    assert.match(prompt, /타로 카드를 뽑거나 풀이하지 않는다/);
    assert.match(prompt, /사람 상담 상품을 대신하지 않는다/);
    assert.match(
      prompt,
      /"타로는 천사샵에서 상담사가 직접 봐 드려요"라고 안내만 하고, 고민에는 사주 관점으로 답한다/,
    );
  }
});

test("마고 추천 질문은 시안 문구 네 개다", () => {
  assert.deepEqual(CHAT_SUGGESTED_QUESTIONS.mago, [
    "올해 이직해도 될까요?",
    "올해 재물운은 어때요?",
    "가을에 움직여도 될까요?",
    "제 귀인은 누구예요?",
  ]);
  for (const key of ["mago", "seonnyeo", "todak"]) {
    assert.equal(CHAT_SUGGESTED_QUESTIONS[key].length, 4);
    for (const question of CHAT_SUGGESTED_QUESTIONS[key]) {
      assert.equal(question.length <= 30, true);
    }
  }
});

test("mock 대화 답은 답 형식 검사를 통과한다", async () => {
  const data = await mockJson({
    messages: [{ role: "user", content: "올해 이직해도 될까요?" }],
    schemaName: "saju_chat_answer",
    schema: CHAT_ANSWER_SCHEMA,
  });
  const parsed = parseChatAnswer(data);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.warnings, []);
  for (const field of ["conclusion", "reason", "timing", "advice"]) {
    assert.equal(data[field].startsWith("[mock]"), true);
  }
  assert.equal(data.suggested_questions[0].startsWith("[mock]"), true);

  const other = await mockJson({
    messages: [],
    schemaName: "reading",
    schema: {
      type: "object",
      additionalProperties: false,
      properties: { answer: { type: "string" } },
      required: ["answer"],
    },
  });
  assert.equal(other.answer, "");
});
