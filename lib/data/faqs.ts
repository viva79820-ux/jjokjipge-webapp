import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import type { InquiryCategory } from "@/lib/inquiries/types";

export const FAQS_TAG = "faqs";

export type Faq = {
  id: string;
  category: Exclude<InquiryCategory, "other">;
  question: string;
  answer: string;
};

async function loadPublicFaqs() {
  "use cache";
  cacheLife("hours");
  cacheTag(FAQS_TAG);
  const { data, error } = await createPublicClient()
    .from("faqs")
    .select("id,category,question,answer")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true })
    .returns<Faq[]>();
  if (error || !data) throw Error("FAQ를 불러오지 못했습니다.");
  return data;
}

export async function getFaqs(): Promise<{ faqs: Faq[]; error: boolean }> {
  try {
    return { faqs: await loadPublicFaqs(), error: false };
  } catch {
    return { faqs: [], error: true };
  }
}
