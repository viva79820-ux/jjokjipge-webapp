"use client";

import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import { Button } from "@/components/ui/button";

export function ProductAdminFilter({
  status,
  page,
  result,
}: {
  status: string;
  page: number;
  result: string;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const lock = useRef(false);
  const signature = `${page}|${status}|${result}`;
  const pending = target !== null && target !== signature;
  useEffect(() => {
    lock.current = false;
    const timeout = window.setTimeout(() => setTarget(null), 0);
    return () => window.clearTimeout(timeout);
  }, [signature]);
  return (
    <Form
      action="/admin/shop-products"
      data-admin-filter-bar
      className="flex flex-wrap gap-2 desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:items-end desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4"
      onSubmit={(event) => {
        if (lock.current) {
          event.preventDefault();
          return;
        }
        const nextStatus = String(
          new FormData(event.currentTarget).get("status") ?? "",
        );
        const nextSignature = `1|${nextStatus}|`;
        if (nextSignature === signature) return;
        lock.current = true;
        setTarget(nextSignature);
      }}
    >
      <label className="text-label font-semibold desk:min-w-0 desk:text-caption desk:font-bold">
        공개 상태
        <select
          key={status}
          name="status"
          defaultValue={status}
          disabled={pending}
          className="mt-1 block min-h-11 w-full cursor-pointer rounded-input border border-border bg-surface p-3 desk:mt-0 desk:text-label desk:font-normal"
        >
          <option value="">전체</option>
          <option value="public">공개</option>
          <option value="private">비공개</option>
        </select>
      </label>
      <div className="flex items-end gap-2 desk:shrink-0">
        <Button type="submit" disabled={pending}>
          {pending ? "필터 적용 중…" : "필터 적용"}
        </Button>
        <Button href="/admin/shop-products" variant="secondary">
          초기화
        </Button>
      </div>
      {pending && (
        <p role="status" className="w-full text-caption text-muted desk:col-span-2">
          필터를 적용하는 중입니다.
        </p>
      )}
    </Form>
  );
}
