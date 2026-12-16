"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  updateSajuProduct,
  type SajuProductActionState,
} from "@/lib/admin/saju-product-actions";
import type {
  SajuProduct,
  SajuProductErrors,
} from "@/lib/admin/saju-product-rules";

const control =
  "mt-1 w-full min-w-0 min-h-11 rounded-input border border-border bg-surface p-3 text-body";

const initialState: SajuProductActionState = {
  success: false,
  message: "",
};

export function SajuProductEditor({
  product,
  characterName,
}: {
  product: SajuProduct;
  characterName: string;
}) {
  const [name, setName] = useState(product.name);
  const [summary, setSummary] = useState(product.summary);
  const [listPrice, setListPrice] = useState(
    product.list_price == null ? "" : String(product.list_price),
  );
  const [price, setPrice] = useState(String(product.price));
  const [toc, setToc] = useState(product.toc.join("\n"));
  const [visible, setVisible] = useState(product.is_visible);
  const [sortOrder, setSortOrder] = useState(String(product.sort_order));
  const [updatedAt, setUpdatedAt] = useState(product.updated_at);
  const [errors, setErrors] = useState<SajuProductErrors>({});
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const [state, formAction, pending] = useActionState(
    async (previous: SajuProductActionState, formData: FormData) => {
      const result = await updateSajuProduct(previous, formData);
      setErrors(result.errors ?? {});
      if (result.success && result.updatedAt) setUpdatedAt(result.updatedAt);
      if (result.saved) {
        setName(result.saved.name);
        setSummary(result.saved.summary);
        setListPrice(
          result.saved.list_price == null
            ? ""
            : String(result.saved.list_price),
        );
        setPrice(String(result.saved.price));
        setToc(result.saved.toc.join("\n"));
        setVisible(result.saved.is_visible);
        setSortOrder(String(result.saved.sort_order));
      }
      return result;
    },
    initialState,
  );

  useEffect(() => {
    if (!state.message) return;
    noticeRef.current?.focus();
  }, [state]);

  return (
    <form
      action={formAction}
      onReset={(event) => {
        // The native reset restores the checkbox's initial defaultChecked.
        event.preventDefault();
      }}
      className="space-y-4 wrap-anywhere"
    >
      <Link
        href="/admin/saju-products"
        className="inline-flex min-h-11 cursor-pointer items-center text-brand"
      >
        상품 목록으로
      </Link>
      <h1 className="text-display font-extrabold">상품 편집</h1>
      <p className="text-caption text-muted">
        상품명, 소개, 가격, 목차, 노출, 순서를 저장합니다. 상품 코드와 캐릭터는
        바꿀 수 없습니다.
      </p>
      <dl className="space-y-2 rounded-card border border-border bg-surface p-3">
        <div>
          <dt className="text-caption text-muted">상품 코드</dt>
          <dd className="text-body">{product.slug}</dd>
        </div>
        <div>
          <dt className="text-caption text-muted">캐릭터</dt>
          <dd className="text-body">
            {characterName} ({product.character_key})
          </dd>
        </div>
      </dl>
      {state.message ? (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role={state.success ? "status" : "alert"}
          className={state.success ? "text-brand" : "text-error"}
        >
          {state.message}
        </p>
      ) : null}
      <input type="hidden" name="id" value={product.id} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <input
        type="hidden"
        name="is_visible"
        value={visible ? "true" : "false"}
      />
      <div className="space-y-4 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!">
        <div
          data-editor-body
          className="space-y-4 desk:col-span-8 desk:flex desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0!"
        >
          <div>
            <label htmlFor="saju-name" className="text-label font-semibold">
              상품명
            </label>
            <input
              id="saju-name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={control}
              aria-invalid={Boolean(errors.name)}
              aria-describedby="saju-name-hint saju-name-error"
            />
            <p id="saju-name-hint" className="text-caption text-muted">
              1~60자입니다. 앞뒤 공백은 저장할 때 뺍니다.
            </p>
            <p
              id="saju-name-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.name}
            </p>
          </div>
          <div>
            <label htmlFor="saju-summary" className="text-label font-semibold">
              소개 문구
            </label>
            <textarea
              id="saju-summary"
              name="summary"
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              className={`${control} min-h-32 resize-y whitespace-pre-wrap`}
              aria-invalid={Boolean(errors.summary)}
              aria-describedby="saju-summary-hint saju-summary-error"
            />
            <p id="saju-summary-hint" className="text-caption text-muted">
              비워 둘 수 있습니다. 500자 이하이며 여러 줄로 쓸 수 있습니다.
            </p>
            <p
              id="saju-summary-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.summary}
            </p>
          </div>
          <div>
            <label
              htmlFor="saju-list-price"
              className="text-label font-semibold"
            >
              정가
            </label>
            <input
              id="saju-list-price"
              name="list_price"
              inputMode="numeric"
              value={listPrice}
              onChange={(event) => setListPrice(event.target.value)}
              className={control}
              aria-invalid={Boolean(errors.list_price)}
              aria-describedby="saju-list-price-hint saju-list-price-error"
            />
            <p id="saju-list-price-hint" className="text-caption text-muted">
              비워 둘 수 있습니다. 있으면 1원 이상의 정수입니다.
            </p>
            <p
              id="saju-list-price-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.list_price}
            </p>
          </div>
          <div>
            <label htmlFor="saju-price" className="text-label font-semibold">
              판매가
            </label>
            <input
              id="saju-price"
              name="price"
              inputMode="numeric"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className={control}
              aria-invalid={Boolean(errors.price)}
              aria-describedby="saju-price-hint saju-price-error"
            />
            <p id="saju-price-hint" className="text-caption text-muted">
              1원 이상 10,000,000원 이하의 정수입니다.
            </p>
            <p
              id="saju-price-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.price}
            </p>
          </div>
          <div>
            <label htmlFor="saju-toc" className="text-label font-semibold">
              목차
            </label>
            <textarea
              id="saju-toc"
              name="toc"
              value={toc}
              onChange={(event) => setToc(event.target.value)}
              className={`${control} min-h-32 resize-y whitespace-pre-wrap`}
              aria-invalid={Boolean(errors.toc)}
              aria-describedby="saju-toc-hint saju-toc-error"
            />
            <p id="saju-toc-hint" className="text-caption text-muted">
              한 줄에 하나, 빈 줄은 뺍니다. 1~10개, 각 줄 1~60자입니다.
            </p>
            <p
              id="saju-toc-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.toc}
            </p>
          </div>
        </div>
        <aside
          data-editor-settings
          className="space-y-4 desk:sticky desk:top-6 desk:col-span-4 desk:flex desk:h-fit desk:min-w-0 desk:flex-col desk:gap-3.5 desk:space-y-0! desk:self-start desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-5"
        >
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-label font-semibold">
            <input
              type="checkbox"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
              className="size-5 cursor-pointer"
            />
            노출
          </label>
          <div>
            <label
              htmlFor="saju-sort-order"
              className="text-label font-semibold"
            >
              순서
            </label>
            <input
              id="saju-sort-order"
              name="sort_order"
              inputMode="numeric"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              className={control}
              aria-invalid={Boolean(errors.sort_order)}
              aria-describedby="saju-sort-order-hint saju-sort-order-error"
            />
            <p id="saju-sort-order-hint" className="text-caption text-muted">
              정수입니다. 작은 수가 앞에 표시됩니다.
            </p>
            <p
              id="saju-sort-order-error"
              role="alert"
              className="text-caption text-error"
            >
              {errors.sort_order}
            </p>
          </div>
          <Button type="submit" disabled={pending} className="desk:w-full">
            저장
          </Button>
        </aside>
      </div>
    </form>
  );
}
