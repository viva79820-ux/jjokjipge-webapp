import {
  isSajuCharacterKey,
  type SajuCharacterKey,
} from "@/lib/ai-saju/character-names";

export type SajuCharacter = {
  key: SajuCharacterKey;
  name: string;
  updated_at: string;
};

const dbTimestamp =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function formText(form: FormData, key: string) {
  const values = form.getAll(key);
  return values.length === 1 && typeof values[0] === "string"
    ? values[0]
    : null;
}

export function parseSajuCharacterForm(
  form: FormData,
): { value: SajuCharacter } | { message: string; nameInvalid?: true } {
  const key = formText(form, "key");
  const updatedAt = formText(form, "updated_at");
  if (!isSajuCharacterKey(key) || !updatedAt || !dbTimestamp.test(updatedAt)) {
    return { message: "요청 내용을 다시 확인해 주세요." };
  }

  const nameRaw = formText(form, "name");
  if (nameRaw === null) {
    return { message: "이름은 1~30자로 입력해 주세요.", nameInvalid: true };
  }
  if (/\p{Cc}/u.test(nameRaw)) {
    return {
      message: "이름에 줄바꿈이나 제어문자를 넣을 수 없어요.",
      nameInvalid: true,
    };
  }
  const name = nameRaw.replace(
    /^[\p{White_Space}\u200B-\u200D\u2060\uFEFF]+|[\p{White_Space}\u200B-\u200D\u2060\uFEFF]+$/gu,
    "",
  );
  if (Array.from(name).length > 30) {
    return { message: "이름은 1~30자로 입력해 주세요.", nameInvalid: true };
  }
  if (
    !/(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}\p{S}\p{P}]/u.test(name)
  ) {
    return { message: "이름에 보이는 글자를 넣어 주세요.", nameInvalid: true };
  }
  return { value: { key, name, updated_at: updatedAt } };
}
