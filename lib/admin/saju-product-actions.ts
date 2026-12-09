"use server";

import { revalidatePath, updateTag } from "next/cache";
import {
  AI_SAJU_PRODUCTS_TAG,
  aiSajuProductCacheTag,
} from "@/lib/ai-saju/product-detail";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isSajuProductId,
  parseSajuProductForm,
  type SajuProductErrors,
  type SajuProductInput,
} from "./saju-product-rules";

export type SajuProductActionState = {
  success: boolean;
  message: string;
  errors?: SajuProductErrors;
  saved?: SajuProductInput;
  conflict?: true;
  updatedAt?: string;
};

const slugPattern = /^[a-z0-9-]{1,50}$/;

function productId(form: FormData) {
  const values = form.getAll("id");
  return values.length === 1 && typeof values[0] === "string" ? values[0] : "";
}

function savedSlug(row: unknown) {
  if (!row || typeof row !== "object") return null;
  const slug = (row as { slug?: unknown }).slug;
  if (typeof slug !== "string" || !slugPattern.test(slug)) return null;
  return slug;
}

export async function updateSajuProduct(
  _previous: SajuProductActionState,
  form: FormData,
): Promise<SajuProductActionState> {
  const admin = await requireAdmin();
  if (!admin) return { success: false, message: "관리자 권한이 필요합니다." };
  if (!(form instanceof FormData))
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  const id = productId(form);
  const timestamps = form.getAll("updated_at");
  const [expectedUpdatedAt] = timestamps;
  if (
    !isSajuProductId(id) ||
    timestamps.length !== 1 ||
    typeof expectedUpdatedAt !== "string" ||
    expectedUpdatedAt.trim().length === 0 ||
    expectedUpdatedAt.length > 64
  )
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  const parsed = parseSajuProductForm(form);
  if (!parsed.value)
    return {
      success: false,
      message: "입력값을 확인해 주세요.",
      errors: parsed.errors,
    };

  const saved = parsed.value;
  let slug: string | null;
  let updatedAt: string;
  try {
    const db = await createClient();
    const { data, error } = await db
      .from("saju_products")
      .update({
        name: saved.name,
        summary: saved.summary,
        list_price: saved.list_price,
        price: saved.price,
        toc: saved.toc,
        is_visible: saved.is_visible,
        sort_order: saved.sort_order,
      })
      .eq("id", id)
      .eq("updated_at", expectedUpdatedAt)
      .select("id, slug, updated_at");
    if (error) {
      if (error.code === "42501")
        return { success: false, message: "관리자 권한이 필요합니다." };
      return {
        success: false,
        message: "상품을 저장하지 못했습니다. 다시 시도해 주세요.",
      };
    }
    if (!data?.length) {
      const { data: existing, error: lookupError } = await db
        .from("saju_products")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!existing)
        return { success: false, message: "상품을 찾을 수 없습니다." };
      return {
        success: false,
        conflict: true,
        message:
          "다른 관리자 화면에서 먼저 저장한 내용이 있어요. 새로고침해서 최신 내용을 확인한 뒤 다시 저장해 주세요.",
      };
    }
    slug = savedSlug(data[0]);
    const savedUpdatedAt = data[0].updated_at;
    if (!slug || typeof savedUpdatedAt !== "string" || !savedUpdatedAt)
      return {
        success: false,
        message: "상품을 저장하지 못했습니다. 다시 시도해 주세요.",
      };
    updatedAt = savedUpdatedAt;
  } catch {
    return {
      success: false,
      message:
        "처리 중 연결 오류가 발생했습니다. 새로고침 후 다시 시도해 주세요.",
    };
  }

  revalidatePath("/admin/saju-products");
  revalidatePath(`/admin/saju-products/${id}`);
  updateTag(AI_SAJU_PRODUCTS_TAG);
  updateTag(aiSajuProductCacheTag(slug));
  return { success: true, message: "상품을 저장했습니다.", saved, updatedAt };
}
