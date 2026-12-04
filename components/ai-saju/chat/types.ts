export type ChatMessageView = {
  id: string;
  role: "user" | "assistant";
  text?: string;
  conclusion?: string;
  reason?: string;
  timing?: string;
  advice?: string;
  suggestedQuestions?: string[];
  locked: boolean;
  createdAt: string;
};

export type ChatRoomState =
  "need_birth" | "ready" | "free_used" | "pass_active" | "pass_empty";
