"use server";

import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import type { SajuInput } from "@/lib/saju";

import type { SajuChatCharacterKey } from "./character-key";
import type { SajuChatGender } from "./prompt";
import {
  askChatQuestion,
  loadChatRoom,
  openChatThread,
  type ChatRoomData,
  type SendChatResult,
  type StartChatResult,
} from "./service";

export async function startChatThreadAction(
  characterKey: SajuChatCharacterKey,
  gender: SajuChatGender,
  birth: SajuInput,
): Promise<StartChatResult | { ok: false; error: "disabled" }> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  return openChatThread(characterKey, gender, birth);
}

export async function sendChatQuestionAction(
  characterKey: SajuChatCharacterKey,
  threadId: string,
  question: string,
  requestId: string,
  allowPass = true,
): Promise<SendChatResult | { ok: false; error: "disabled" }> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  return askChatQuestion(
    characterKey,
    threadId,
    question,
    requestId,
    allowPass,
  );
}

export async function reopenChatRoomAction(
  characterKey: SajuChatCharacterKey,
): Promise<
  { ok: true; room: ChatRoomData } | { ok: false; error: "disabled" }
> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  return { ok: true, room: await loadChatRoom(characterKey) };
}
