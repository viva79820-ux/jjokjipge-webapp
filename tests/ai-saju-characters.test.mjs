import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

function load(file, imports = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`unexpected import: ${name}`);
  }, exports);
  return exports;
}

const {
  aiSajuCharacterByKey,
  aiSajuCharacters,
  characterAvatarScale,
  characterImageSrc,
  isAiSajuCharacterKey,
} = load("components/ai-saju/shell/characters.ts");
const { characterPreviewButton } = load(
  "components/ai-saju/characters/preview-button.ts",
);
const { isSajuChatCharacterKey } = load("lib/ai-saju/chat/character-key.ts");
const phoneOffers = load("lib/phone-consult-offer.ts");
const { introOnlyCharacters, isIntroOnlyCharacterKey } = load(
  "components/ai-saju/characters/intro-only-characters.ts",
  { "@/lib/phone-consult-offer": phoneOffers },
);

const page = read("app/(site)/ai-saju/characters/[key]/page.tsx");
const intro = read("components/ai-saju/characters/character-intro.tsx");
const avatar = read("components/ai-saju/shell/character-avatar.tsx");
const card = read("components/ai-saju/home/product-card.tsx");
const todak = read("components/ai-saju/home/todak-card.tsx");

test("소개 화면은 기존 세 상담사와 쪽집게도사를 받는다", () => {
  for (const key of ["mago", "seonnyeo", "todak"]) {
    assert.equal(isAiSajuCharacterKey(key), true, key);
  }
  assert.equal(isAiSajuCharacterKey("xyz"), false);
  assert.equal(isAiSajuCharacterKey(""), false);
  assert.match(
    page,
    /if \(key !== "dosa" && !isAiSajuCharacterKey\(key\)\) notFound\(\)/,
  );
  assert.match(page, /params: Promise<\{ key: string \}>/);
  assert.match(page, /<Suspense/);
  assert.equal(
    /\bexport const (dynamic|revalidate|runtime)\b/.test(page),
    false,
  );
});

test("쪽집게도사는 기존 세 상담사 목록과 구분한다", () => {
  assert.equal(aiSajuCharacterByKey.dosa.name, "쪽집게도사");
  assert.equal(
    characterImageSrc("dosa", "square"),
    "/images/ai-saju/dosa.webp",
  );
  assert.equal(isAiSajuCharacterKey("dosa"), false);
  assert.deepEqual(aiSajuCharacterByKey.dosa.fieldTags, [
    "정통사주",
    "사업운",
    "재물운",
    "직업운",
    "문서운",
  ]);
  assert.deepEqual(
    aiSajuCharacters.map(({ key }) => key),
    ["mago", "seonnyeo", "todak"],
  );
});

test("청남보살과 다시봄 소개에서는 미리보기 상품을 불러오지 않는다", () => {
  assert.deepEqual(Object.keys(introOnlyCharacters), ["cheongnam", "dasibom"]);
  assert.equal(introOnlyCharacters.cheongnam.name, "청남보살");
  assert.equal(introOnlyCharacters.dasibom.name, "다시봄(재회천사)");
  assert.deepEqual(introOnlyCharacters.cheongnam.fieldTags, [
    "종합사주",
    "타로",
    "궁합",
    "사업운",
    "인생상담",
  ]);
  assert.deepEqual(introOnlyCharacters.dasibom.fieldTags, [
    "연애",
    "이별",
    "재회",
    "짝사랑",
    "속마음",
  ]);
  assert.equal(
    introOnlyCharacters.cheongnam.phoneConsultHref,
    `/consult/${phoneOffers.phoneConsultCounselorIds.cheongnam}`,
  );
  assert.equal("phoneConsultHref" in introOnlyCharacters.dasibom, false);

  for (const [key, character] of Object.entries(introOnlyCharacters)) {
    assert.equal(isIntroOnlyCharacterKey(key), true);
    assert.equal(isAiSajuCharacterKey(key), false);
    assert.equal(character.portrait, `/images/ai-saju/${key}.png`);
    assert.ok(
      readFileSync(new URL(`public${character.portrait}`, root)).length,
    );
  }
  for (const key of ["mago", "seonnyeo", "todak", "dosa", "constructor", ""]) {
    assert.equal(isIntroOnlyCharacterKey(key), false);
  }
  const introOnly = page.indexOf("product={null} chatOpen={chatOpen}");
  assert.ok(
    introOnly > 0 && introOnly < page.indexOf("getAiSajuProduct(slug)"),
  );
});

test("스위치가 꺼지면 풀이 첫 화면으로 보낸다", () => {
  const gate = page.indexOf('if (!isAiSajuEnabled()) redirect("/ai-saju")');
  const loadCall = page.indexOf("getAiSajuProduct(slug)");
  assert.ok(gate !== -1 && loadCall !== -1 && gate < loadCall);
});

test("상품이 없으면 미리보기 버튼을 만들지 않는다", () => {
  assert.equal(characterPreviewButton(null), null);
  assert.deepEqual(
    characterPreviewButton({
      slug: "newyear",
      displayName: "2027 신년 종합운",
    }),
    {
      href: "/ai-saju/start/newyear",
      label: "2027 신년 종합운 무료 미리보기",
    },
  );
  assert.deepEqual(
    characterPreviewButton({
      slug: "love-marriage",
      displayName: "연애·결혼 사주",
    }),
    {
      href: "/ai-saju/start/love-marriage",
      label: "연애·결혼 사주 무료 미리보기",
    },
  );
  assert.match(intro, /characterPreviewButton\(product\)/);
  assert.match(intro, /\{preview \? \(/);
  assert.match(page, /mago: "newyear"/);
  assert.match(page, /seonnyeo: "love-marriage"/);
  assert.match(page, /todak: null/);
  assert.match(page, /dosa: "traditional-saju"/);
  assert.equal(page.includes("2027"), false);
  assert.equal(intro.includes("2027"), false);
});

test("대화하기는 그 상담사 채팅방으로 연결된다", () => {
  for (const key of ["cheongnam", "dosa", "dasibom"]) {
    assert.equal(isSajuChatCharacterKey(key), true, key);
  }
  assert.match(
    intro,
    /const showChatLink =\s*isAiSajuCharacterKey\(characterKey\) \|\|\s*\(chatOpen && isSajuChatCharacterKey\(characterKey\)\)/,
  );
  assert.match(intro, /\{showChatLink \? \(/);
  assert.match(intro, /href=\{`\/ai-saju\/chat\/\$\{characterKey\}`\}/);
  assert.match(intro, /chatOpen \? "대화하기" : "대화 준비 중"/);
  assert.match(page, /const chatOpen = isAiSajuChatEnabled\(\)/);
  assert.equal(page.match(/chatOpen=\{chatOpen\}/g)?.length, 2);
});

test("원형 사진 확대는 선녀에게만 있다", () => {
  assert.equal(characterAvatarScale("seonnyeo"), "scale(1.15)");
  assert.equal(characterAvatarScale("mago"), undefined);
  assert.equal(characterAvatarScale("todak"), undefined);
  assert.match(avatar, /transform: characterAvatarScale\(characterKey\)/);
  assert.equal(avatar.includes('transform: "scale(1.15)"'), false);
  assert.match(avatar, /mago: "50% 30%"/);
  assert.match(avatar, /seonnyeo: "50% 28%"/);
  assert.match(avatar, /todak: "50% 30%"/);
});

test("홈 카드 사진은 상담사 소개로, 무료 버튼은 미리보기로 연결된다", () => {
  assert.match(
    card,
    /const characterHref = `\/ai-saju\/characters\/\$\{product\.characterKey\}`/,
  );
  assert.match(card, /href=\{characterHref\}/);
  assert.match(card, /<StartLink slug=\{product.slug\}/);
  assert.match(todak, /href=\{`\/ai-saju\/characters\/\$\{character\.key\}`\}/);
  assert.match(card, /min-h-11/);
  assert.match(todak, /min-h-11/);
  assert.match(card, /focus-visible:outline-brand/);
  assert.match(todak, /focus-visible:outline-brand/);
});

test("소개 글자는 담당 줄, 분야 태그, 대표 말을 쓴다", () => {
  const mago = aiSajuCharacterByKey.mago;
  const seonnyeo = aiSajuCharacterByKey.seonnyeo;
  const todakCharacter = aiSajuCharacterByKey.todak;
  assert.equal(mago.dutyLine, "신년운세 결과지 · 대화");
  assert.deepEqual(mago.fieldTags, ["인생총운", "신년운세", "가족운"]);
  assert.equal(
    mago.signature,
    "“아이고 야야, 결론부터 말해 주꾸마. 서두르지 말고 내 말 한번 들어 봐라.”",
  );
  assert.equal(seonnyeo.dutyLine, "연애·결혼 결과지 · 대화");
  assert.deepEqual(seonnyeo.fieldTags, ["연애", "궁합", "재회"]);
  assert.equal(
    seonnyeo.signature,
    "“두 분은 물과 나무처럼 서로를 키우는 사이예요.”",
  );
  assert.equal(todakCharacter.dutyLine, "대화 전용");
  assert.deepEqual(todakCharacter.fieldTags, [
    "마음 위로",
    "인간관계",
    "직장 고민",
    "일상 타로",
  ]);
  assert.equal(
    todakCharacter.signature,
    "“많이 힘들었죠? 괜찮아요! 제가 다 들어 드릴게요.”",
  );
  assert.equal(mago.role.includes(mago.dutyLine), true);
  assert.match(intro, /character\.dutyLine/);
  assert.match(intro, /character\.fieldTags/);
  assert.match(intro, /character\.signature/);
  assert.match(intro, /AI 사주 · AI 가상 상담사/);
  assert.match(intro, /캐릭터 이미지/);
  assert.match(intro, /characterImageSrc\(characterKey, "tall"\)/);
  assert.match(intro, /linear-gradient/);
});

test("소개 글 영역은 단어 중간에서 줄바꿈하지 않는다", () => {
  const start = intro.indexOf("relative z-10");
  const end = intro.indexOf("character.dutyLine");
  assert.ok(start !== -1 && end > start);
  const region = intro.slice(start, end);
  assert.match(region, /\bbreak-keep\b/);
  assert.match(region, /\bwrap-anywhere\b/);
});
