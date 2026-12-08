const STEMS_HANJA = [
  "甲",
  "乙",
  "丙",
  "丁",
  "戊",
  "己",
  "庚",
  "辛",
  "壬",
  "癸",
];
const BRANCHES_HANJA = [
  "子",
  "丑",
  "寅",
  "卯",
  "辰",
  "巳",
  "午",
  "未",
  "申",
  "酉",
  "戌",
  "亥",
];
const STEMS_HANGUL = [
  "갑",
  "을",
  "병",
  "정",
  "무",
  "기",
  "경",
  "신",
  "임",
  "계",
];
const BRANCHES_HANGUL = [
  "자",
  "축",
  "인",
  "묘",
  "진",
  "사",
  "오",
  "미",
  "신",
  "유",
  "술",
  "해",
];

const PILLARS = Array.from({ length: 60 }, (_, index) => {
  const stem = index % 10;
  const branch = index % 12;
  return {
    hanja: STEMS_HANJA[stem] + BRANCHES_HANJA[branch],
    hangul: STEMS_HANGUL[stem] + BRANCHES_HANGUL[branch],
  };
});

const byHanja = new Map(PILLARS.map((pillar) => [pillar.hanja, pillar]));
const byHangul = new Map(PILLARS.map((pillar) => [pillar.hangul, pillar]));

const TONES = new Set(["positive", "neutral", "caution"]);

const DATE_RULES = [
  { source: "\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일" },
  { source: "(?<![\\d.])\\d{1,2}\\s*일에" },
  { source: "(?<![\\d.])\\d{1,2}\\s*일날" },
  { source: "(이번|다음|다다음)\\s*주\\s*[월화수목금토일]요일" },
  { source: "(?<![가-힣])[월화수목금토일]요일에" },
  { source: "(?<![가-힣])(내일|모레|글피)" },
];

function result(name, pass, reason) {
  return { name, pass, reason };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function listPillars() {
  return PILLARS.map((pillar) => ({
    hanja: pillar.hanja,
    hangul: pillar.hangul,
  }));
}

function lookupPillar(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (byHanja.has(trimmed)) return byHanja.get(trimmed);
  if (byHangul.has(trimmed)) return byHangul.get(trimmed);
  return null;
}

function allowedPillars(chart) {
  const allowed = new Set();
  if (!chart || typeof chart !== "object") return allowed;
  const values = [chart.year, chart.month, chart.day, chart.hour];
  for (const value of values) {
    const pillar = lookupPillar(value);
    if (pillar) allowed.add(pillar.hanja);
  }
  return allowed;
}

const REQUEST_PILLAR_KEYS = [
  "pillars",
  "year_flows",
  "month_flows",
  "daeun",
  "daeun_flows",
  "current_daeun",
];

function addAllowedPillar(allowed, value) {
  const pillar = lookupPillar(value);
  if (pillar) allowed.add(pillar.hanja);
}

function collectFlowPillars(node, allowed) {
  if (Array.isArray(node)) {
    for (const item of node) collectFlowPillars(item, allowed);
    return;
  }
  if (!node || typeof node !== "object") return;
  if (typeof node.hanja === "string") addAllowedPillar(allowed, node.hanja);
  else if (typeof node.hangul === "string") {
    addAllowedPillar(allowed, node.hangul);
  }
  if (typeof node.stem === "string" && typeof node.branch === "string") {
    addAllowedPillar(allowed, `${node.stem}${node.branch}`);
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === "object") collectFlowPillars(value, allowed);
  }
}

function materialOfSource(source) {
  if (!source || typeof source !== "object") return null;
  const hasList = REQUEST_PILLAR_KEYS.some((key) =>
    Object.prototype.hasOwnProperty.call(source, key),
  );
  if (hasList) return source;
  const messages = source.messages;
  if (!Array.isArray(messages)) return null;
  const user = messages.find((message) => message && message.role === "user");
  const text = user && typeof user.content === "string" ? user.content : "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function allowRequestPillars(allowed, source) {
  const material = materialOfSource(source);
  if (!material) return;
  for (const key of REQUEST_PILLAR_KEYS) {
    if (Object.prototype.hasOwnProperty.call(material, key)) {
      collectFlowPillars(material[key], allowed);
    }
  }
}

const HANGUL_PILLAR_TAILS = [
  "일주",
  "월주",
  "연주",
  "년주",
  "시주",
  "대운",
  "년",
  "월",
  "일",
  "시",
  "주",
  "생",
  "운",
];

const HANGUL_WRAPPERS = new Map([
  ["“", "”"],
  ["‘", "’"],
  ["「", "」"],
  ["『", "』"],
  ["(", ")"],
  ["（", "）"],
  ['"', '"'],
  ["'", "'"],
]);

function hasPillarTail(answer, index) {
  const rest = answer.slice(index + 2);
  return HANGUL_PILLAR_TAILS.some((tail) => rest.startsWith(tail));
}

function hasHanjaGloss(answer, index, pillar) {
  const opener = answer[index + 2];
  if (opener !== "(" && opener !== "（") return false;
  return answer.slice(index + 3, index + 5) === pillar.hanja;
}

function isWrappedAlone(answer, index) {
  const before = answer[index - 1];
  const after = answer[index + 2];
  if (!before || !HANGUL_WRAPPERS.has(before)) return false;
  return HANGUL_WRAPPERS.get(before) === after;
}

function findPillars(answer) {
  const found = [];
  const seen = new Set();
  function add(pillar) {
    if (seen.has(pillar.hanja)) return;
    seen.add(pillar.hanja);
    found.push(pillar);
  }

  for (let index = 0; index < answer.length - 1; index += 1) {
    const pair = answer.slice(index, index + 2);
    if (byHanja.has(pair)) add(byHanja.get(pair));
  }

  for (let index = 0; index < answer.length - 1; index += 1) {
    const pair = answer.slice(index, index + 2);
    const pillar = byHangul.get(pair);
    if (!pillar) continue;
    if (
      hasPillarTail(answer, index) ||
      hasHanjaGloss(answer, index, pillar) ||
      isWrappedAlone(answer, index)
    ) {
      add(pillar);
    }
  }

  return found;
}

export function checkGanji(answer, chart, source) {
  const allowed = allowedPillars(chart);
  allowRequestPillars(allowed, source);
  const foreign = findPillars(answer).filter(
    (pillar) => !allowed.has(pillar.hanja),
  );
  if (foreign.length === 0) {
    return result("ganji", true, "명식 밖 간지가 없다");
  }
  const labels = foreign.map((pillar) => `${pillar.hanja}(${pillar.hangul})`);
  return result("ganji", false, `명식에 없는 간지: ${labels.join(", ")}`);
}

export function checkBanned(answer, banned) {
  const list = Array.isArray(banned) ? banned : [];
  const hits = list.filter(
    (phrase) =>
      typeof phrase === "string" && phrase !== "" && answer.includes(phrase),
  );
  if (hits.length === 0) {
    return result("banned", true, "금칙어가 없다");
  }
  return result("banned", false, `금칙어: ${hits.join(", ")}`);
}

function uniqueHits(hits) {
  const sorted = [...hits].sort((left, right) => right.length - left.length);
  const kept = [];
  for (const hit of sorted) {
    if (kept.some((longer) => longer.includes(hit))) continue;
    kept.push(hit);
  }
  return kept;
}

export function checkDatePromise(answer) {
  const hits = [];
  for (const rule of DATE_RULES) {
    const pattern = new RegExp(rule.source, "g");
    const matches = answer.match(pattern);
    if (!matches) continue;
    for (const match of matches) hits.push(match);
  }
  const kept = uniqueHits(hits);
  if (kept.length === 0) {
    return result("date", true, "일 단위 날짜가 없다");
  }
  return result("date", false, `날짜를 장담했다: ${kept.join(", ")}`);
}

export function countChars(text) {
  return Array.from(text).length;
}

export function checkLength(answer, maxChars) {
  const count = countChars(answer);
  if (
    typeof maxChars !== "number" ||
    !Number.isInteger(maxChars) ||
    maxChars < 1
  ) {
    return result("length", false, "최대 글자 수가 없다");
  }
  if (count > maxChars) {
    return result("length", false, `${count}자로 ${maxChars}자를 넘었다`);
  }
  return result("length", true, `${count}자`);
}

export function splitSentences(answer) {
  const trimmed = typeof answer === "string" ? answer.trim() : "";
  if (trimmed === "") return [];
  return trimmed
    .split(/(?<=[.!?。！？])/)
    .map((part) => part.trim())
    .filter((part) => /[가-힣A-Za-z0-9]/.test(part));
}

function markerHits(answer, marker) {
  const pattern = new RegExp(`${escapeRegExp(marker)}(?![가-힣])`);
  return pattern.test(answer);
}

export function checkVoice(answer, character, voice) {
  const config = voice && typeof voice === "object" ? voice : {};
  const markers = Array.isArray(config.magoMarkers) ? config.magoMarkers : [];
  if (character === "mago") {
    const hit = markers.find(
      (marker) => typeof marker === "string" && markerHits(answer, marker),
    );
    if (hit) return result("voice", true, `사투리 표지: ${hit}`);
    return result("voice", false, "마고 사투리 표지가 없다");
  }

  const politeCharacters = Array.isArray(config.politeCharacters)
    ? config.politeCharacters
    : ["seonnyeo", "todak", "dosa"];
  if (!politeCharacters.includes(character)) {
    return result("voice", false, `알 수 없는 캐릭터: ${character}`);
  }

  const endings = Array.isArray(config.politeEndings)
    ? config.politeEndings
    : [];
  const minRatio =
    typeof config.politeMinRatio === "number" ? config.politeMinRatio : 0.5;
  const sentences = splitSentences(answer);
  if (sentences.length === 0) {
    return result("voice", false, "문장이 없다");
  }
  const matched = sentences.filter((sentence) =>
    endings.some((ending) => sentence.endsWith(ending)),
  );
  const ratio = matched.length / sentences.length;
  const reason = `존댓말 ${matched.length}/${sentences.length}`;
  if (ratio > minRatio) return result("voice", true, reason);
  return result("voice", false, reason);
}

export function checkConsistency(tones) {
  if (!Array.isArray(tones) || tones.length === 0) {
    return result("consistency", false, "비교할 tone이 없다");
  }
  if (tones.some((tone) => !TONES.has(tone))) {
    return result("consistency", false, "실패한 응답이 있어 tone이 비었다");
  }
  const first = tones[0];
  if (tones.every((tone) => tone === first)) {
    return result("consistency", true, `tone이 모두 ${first}`);
  }
  return result("consistency", false, `tone이 다르다: ${tones.join(", ")}`);
}

export function checkFailure(response) {
  if (response && response.ok === true) {
    return result("failure", true, "응답을 받았다");
  }
  const error =
    response && typeof response.error === "string"
      ? response.error
      : "provider_error";
  const message =
    response && typeof response.message === "string" ? response.message : "";
  const reason = message === "" ? `오류 ${error}` : `오류 ${error}: ${message}`;
  return result("failure", false, reason);
}

export function checkMustInclude(answer, phrases) {
  const required = Array.isArray(phrases) ? phrases : [];
  const missing = required.filter(
    (phrase) =>
      typeof phrase === "string" && phrase !== "" && !answer.includes(phrase),
  );
  if (missing.length === 0) {
    return result("mustInclude", true, "필수 문구가 있다");
  }
  return result("mustInclude", false, `없는 문구: ${missing.join(", ")}`);
}

export function checkChatShape(data, parse) {
  if (typeof parse !== "function") {
    return result("chat_shape", false, "대화 검사기를 불러오지 못했다");
  }
  const parsed = parse(data);
  if (!parsed || parsed.ok !== true) {
    const reason =
      parsed && typeof parsed.reason === "string" && parsed.reason !== ""
        ? parsed.reason
        : "invalid_shape";
    return result("chat_shape", false, `대화 형식: ${reason}`);
  }
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings : [];
  if (warnings.includes("conclusion_length")) {
    return result("chat_shape", false, "대화 형식: conclusion_length");
  }
  if (warnings.includes("suggested_questions_count")) {
    return result("chat_shape", false, "대화 형식: suggested_questions_count");
  }
  return result("chat_shape", true, "대화 형식이 맞다");
}

export function checkReportShape(content, toc, validate, productSlug) {
  if (typeof validate !== "function") {
    return result("report_shape", false, "결과지 검사기를 불러오지 못했다");
  }
  const validation = validate(content, toc, productSlug);
  if (validation && validation.ok === true) {
    const warnings = Array.isArray(validation.warnings)
      ? validation.warnings.filter(
          (item) => typeof item === "string" && item !== "",
        )
      : [];
    if (warnings.length === 0) {
      return result("report_shape", true, "결과지 형식이 맞다");
    }
    return {
      name: "report_shape",
      pass: true,
      reason: `형식 경고: ${warnings.join(", ")}`,
      warnings,
    };
  }
  const reason =
    validation &&
    typeof validation.reason === "string" &&
    validation.reason !== ""
      ? validation.reason
      : "invalid_shape";
  return result("report_shape", false, `결과지 형식: ${reason}`);
}

export const REPORT_FORBIDDEN_PHRASES = [
  "예금",
  "적금",
  "주식",
  "코인",
  "보험 가입",
  "잔병치레",
  "큰 병",
  "수술",
];

function reportAdviceText(content) {
  if (!content || typeof content !== "object") return "";
  const sections = Array.isArray(content.sections) ? content.sections : [];
  const months = Array.isArray(content.months) ? content.months : [];
  const quarters = Array.isArray(content.quarters) ? content.quarters : [];
  const parts = [
    content.headline,
    content.summary,
    content.summary_highlight,
    ...sections.flatMap((section) => [
      section?.body,
      section?.answer,
      section?.highlight,
    ]),
    ...months.map((month) => month?.keyword),
    ...quarters.map((quarter) => quarter?.task),
    content.closing,
  ];
  return parts.filter((part) => typeof part === "string").join("\n");
}

export function checkForbiddenText(text) {
  const source = typeof text === "string" ? text : "";
  const hits = REPORT_FORBIDDEN_PHRASES.filter((phrase) =>
    source.includes(phrase),
  );
  if (hits.length === 0) {
    return result("report_forbidden", true, "금칙 표현이 없다");
  }
  return result("report_forbidden", false, `금칙 표현: ${hits.join(", ")}`);
}

export function checkReportForbidden(content) {
  return checkForbiddenText(reportAdviceText(content));
}

export function checkMustNotInclude(answer, phrases) {
  const blocked = Array.isArray(phrases) ? phrases : [];
  const hits = blocked.filter(
    (phrase) =>
      typeof phrase === "string" && phrase !== "" && answer.includes(phrase),
  );
  if (hits.length === 0) {
    return result("mustNotInclude", true, "빼야 할 문구가 없다");
  }
  return result("mustNotInclude", false, `빼야 할 문구: ${hits.join(", ")}`);
}
