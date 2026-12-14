"use server";

import { previewFromFields, type PreviewState } from "./preview-calculation";

export type {
  PreviewErrors,
  PreviewGlyph,
  PreviewPillar,
  PreviewProductSlug,
  PreviewState,
  SajuPreview,
} from "./preview-calculation";

/**
 * 무료 미리보기. 명식을 계산하고 규칙 문장으로 풀이를 돌려준다.
 * 입력과 결과는 저장하지 않는다.
 */
export async function previewSaju(
  _prev: unknown,
  form: FormData,
): Promise<PreviewState> {
  return previewFromFields(form);
}
