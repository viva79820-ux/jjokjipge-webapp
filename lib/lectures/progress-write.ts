type ProgressWriteError = { code?: string } | null;

export type LectureProgressStore = {
  insert(row: {
    user_id: string;
    lesson_id: string;
    position_seconds: number;
  }): Promise<{ error: ProgressWriteError }>;
  update(
    positionSeconds: number,
    userId: string,
    lessonId: string,
  ): Promise<{ error: ProgressWriteError }>;
};

// 같은 회원·차시가 있으면 위치만 고친다. upsert는 회원·차시 열까지
// 고치려 해서, 위치만 고칠 수 있는 권한으로는 첫 저장도 거절된다.
export async function writeLectureProgress(
  store: LectureProgressStore,
  userId: string,
  lessonId: string,
  positionSeconds: number,
) {
  const inserted = await store.insert({
    user_id: userId,
    lesson_id: lessonId,
    position_seconds: positionSeconds,
  });
  if (!inserted.error) return { ok: true as const };
  if (inserted.error.code !== "23505") return { ok: false as const };
  const updated = await store.update(positionSeconds, userId, lessonId);
  if (updated.error) return { ok: false as const };
  return { ok: true as const };
}
