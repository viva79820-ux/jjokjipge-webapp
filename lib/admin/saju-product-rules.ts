import type { SajuCharacterKey as CharacterKey } from "@/lib/ai-saju/character-names";

export const sajuCharacterLabels = {
  mago: "마고할머니",
  seonnyeo: "선녀보살",
  todak: "토닥이(마음천사)",
  dosa: "쪽집게도사",
} as const;

export type SajuCharacterKey = keyof typeof sajuCharacterLabels;

export type SajuProductInput = {
  name: string;
  summary: string;
  list_price: number | null;
  price: number;
  toc: string[];
  is_visible: boolean;
  sort_order: number;
};

export type SajuProduct = SajuProductInput & {
  id: string;
  slug: string;
  character_key: SajuCharacterKey;
  updated_at: string;
};

export type SajuProductField = keyof SajuProductInput;

export type SajuProductErrors = Partial<Record<SajuProductField, string>>;

export const listPriceBelowPriceMessage = "정가는 판매가보다 작을 수 없어요";

const priceMax = 10_000_000;
const integerMax = 2_147_483_647;
const integerMin = -2_147_483_648;
const nameControl = /[\u0000-\u001F\u007F]/;
const textControl = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/;

export function isSajuProductId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function isSajuCharacterKey(key: unknown): key is SajuCharacterKey {
  return typeof key === "string" && Object.hasOwn(sajuCharacterLabels, key);
}

export function sajuCharacterLabel(
  key: string,
  names?: Partial<Record<CharacterKey, string>>,
) {
  return isSajuCharacterKey(key)
    ? (names?.[key] ?? sajuCharacterLabels[key])
    : key;
}

function charLength(value: string) {
  return Array.from(value).length;
}

function formText(form: FormData, key: string) {
  const values = form.getAll(key);
  return values.length === 1 && typeof values[0] === "string"
    ? values[0]
    : null;
}

function strictWon(value: string, max: number) {
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed > max ||
    String(parsed) !== trimmed
  )
    return null;
  return parsed;
}

function strictInteger(value: string) {
  const trimmed = value.trim();
  if (!/^-?(0|[1-9]\d*)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < integerMin ||
    parsed > integerMax ||
    String(parsed) !== trimmed
  )
    return null;
  return parsed;
}

export function parseSajuProductForm(form: FormData): {
  errors: SajuProductErrors;
  value: SajuProductInput | null;
} {
  const errors: SajuProductErrors = {};
  const nameRaw = formText(form, "name");
  const summaryRaw = formText(form, "summary");
  const listRaw = formText(form, "list_price");
  const priceRaw = formText(form, "price");
  const tocRaw = formText(form, "toc");
  const orderRaw = formText(form, "sort_order");

  let name = "";
  if (nameRaw === null) errors.name = "상품명을 입력해 주세요.";
  else if (nameControl.test(nameRaw))
    errors.name = "상품명에는 줄바꿈이나 제어문자를 넣을 수 없어요.";
  else {
    name = nameRaw.replace(
      /^[\p{White_Space}\u200B-\u200D\u2060\uFEFF]+|[\p{White_Space}\u200B-\u200D\u2060\uFEFF]+$/gu,
      "",
    );
    if (charLength(name) > 60) errors.name = "상품명은 1~60자로 입력해 주세요.";
    else if (
      !/(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}\p{S}\p{P}]/u.test(name)
    )
      errors.name = "상품명에 보이는 글자를 넣어 주세요.";
  }

  let summary = "";
  if (summaryRaw === null) errors.summary = "소개 문구를 보내 주세요.";
  else if (textControl.test(summaryRaw))
    errors.summary = "소개 문구에는 허용되지 않은 문자를 넣을 수 없어요.";
  else {
    summary = summaryRaw.trim();
    if (charLength(summary) > 500)
      errors.summary = "소개 문구는 500자 이하로 입력해 주세요.";
  }

  let price: number | null = null;
  if (priceRaw === null) errors.price = "판매가를 입력해 주세요.";
  else {
    price = strictWon(priceRaw, priceMax);
    if (price === null)
      errors.price =
        "판매가는 1원 이상 10,000,000원 이하의 정수로 입력해 주세요.";
  }

  let listPrice: number | null = null;
  if (listRaw === null)
    errors.list_price = "정가를 보내 주세요. 없으면 비워 주세요.";
  else if (listRaw.trim() !== "") {
    listPrice = strictWon(listRaw, integerMax);
    if (listPrice === null)
      errors.list_price = "정가는 비우거나 1원 이상의 정수로 입력해 주세요.";
  }
  if (
    price !== null &&
    listPrice !== null &&
    !errors.price &&
    !errors.list_price &&
    listPrice < price
  )
    errors.list_price = listPriceBelowPriceMessage;

  let toc: string[] = [];
  if (tocRaw === null) errors.toc = "목차를 보내 주세요.";
  else if (textControl.test(tocRaw))
    errors.toc = "목차에는 허용되지 않은 문자를 넣을 수 없어요.";
  else {
    toc = tocRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (toc.length < 1 || toc.length > 10)
      errors.toc = "목차는 1~10개로 입력해 주세요.";
    else if (toc.some((line) => charLength(line) < 1 || charLength(line) > 60))
      errors.toc = "목차 한 줄은 1~60자로 입력해 주세요.";
  }

  const visibleValues = form.getAll("is_visible");
  let isVisible = false;
  if (visibleValues.length === 0) isVisible = false;
  else if (visibleValues.length === 1 && visibleValues[0] === "true")
    isVisible = true;
  else if (visibleValues.length === 1 && visibleValues[0] === "false")
    isVisible = false;
  else errors.is_visible = "노출 여부를 확인해 주세요.";

  let sortOrder: number | null = null;
  if (orderRaw === null) errors.sort_order = "순서를 입력해 주세요.";
  else {
    sortOrder = strictInteger(orderRaw);
    if (sortOrder === null) errors.sort_order = "순서는 정수로 입력해 주세요.";
  }

  if (Object.keys(errors).length > 0 || price === null || sortOrder === null)
    return { errors, value: null };
  return {
    errors,
    value: {
      name,
      summary,
      list_price: listPrice,
      price,
      toc,
      is_visible: isVisible,
      sort_order: sortOrder,
    },
  };
}
