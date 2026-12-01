"use server";

import "server-only";

import { getConfirmedUser } from "@/lib/member-auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeLectureProgress } from "./progress-write";
import { uuid } from "./rules";
import { normalizeProgressSeconds } from "./resume";

export async function saveLectureProgress(
  lessonId: unknown,
  positionSeconds: unknown,
) {
  const position = normalizeProgressSeconds(positionSeconds);
  if (!uuid(lessonId) || position == null) return { ok: false as const };
  const confirmed = await getConfirmedUser();
  if (confirmed.status !== "ok") return { ok: false as const };
  const db = await createClient();
  return writeLectureProgress(
    {
      async insert(row) {
        const saved = await db.from("lecture_progress").insert(row);
        return { error: saved.error };
      },
      async update(nextPosition, userId, targetLessonId) {
        const saved = await db
          .from("lecture_progress")
          .update({ position_seconds: nextPosition })
          .eq("user_id", userId)
          .eq("lesson_id", targetLessonId);
        return { error: saved.error };
      },
    },
    confirmed.id,
    lessonId,
    position,
  );
}
