"use client";

import { Button } from "@/components/ui/button";
import type { SajuPreview } from "@/lib/ai-saju/preview-actions";
import type { AiSajuBirthForm, StartProduct } from "./start-flow";

export type PayStepProps = {
  product: StartProduct;
  birthForm: AiSajuBirthForm;
  preview: SajuPreview;
  onBack: () => void;
};

export function PayStepPlaceholder({
  product,
  birthForm,
  preview,
  onBack,
}: PayStepProps) {
  void product.id;
  void birthForm.productSlug;
  void preview.productSlug;
  return (
    <section className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4">
      <p className="text-body">결제 화면은 다음 작업에서 붙어요.</p>
      <Button
        type="button"
        variant="secondary"
        onClick={onBack}
        className="h-12 w-full"
      >
        이전
      </Button>
    </section>
  );
}
