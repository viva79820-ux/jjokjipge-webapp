import type { Metadata } from "next";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import {
  StoreBoard,
  StorePriceHash,
  type StoreEntry,
} from "@/components/store/store-board";
import {
  StoreListSkeleton,
  StorePageFrame,
} from "@/components/store/list-skeleton";
import { getCounselors, type Counselor } from "@/lib/data/counselors";
import { getStores } from "@/lib/data/stores";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = { title: `매장상담 | ${siteConfig.name}` };

export default function StoresPage() {
  return (
    <StorePageFrame>
      <Suspense fallback={<StoreListSkeleton />}>
        <StoresContent />
      </Suspense>
    </StorePageFrame>
  );
}

async function StoresContent() {
  const [storesResult, counselorsResult] = await Promise.all([
    getStores().then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
    getCounselors().then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
  ]);
  const storeError = !storesResult.ok;
  const stores = storesResult.ok ? storesResult.value : null;
  let counselors: Counselor[] | null = null;
  let counselorError = false;
  if (!storeError) {
    if (counselorsResult.ok) counselors = counselorsResult.value;
    else counselorError = true;
  }
  const entries: StoreEntry[] =
    stores?.map((store) => ({
      store,
      staff: counselorError
        ? []
        : (counselors || [])
            .filter((counselor) => counselor.storeSlug === store.id)
            .map((counselor) => ({
              id: counselor.id,
              name: counselor.name,
            })),
    })) ?? [];
  return (
    <>
      <StorePriceHash />
      {storeError && (
        <div
          role="alert"
          className="space-y-3 rounded-card border border-border bg-surface p-4"
        >
          <p>매장 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
          <Button href="/stores" className="cursor-pointer">
            다시 불러오기
          </Button>
        </div>
      )}
      {!storeError && stores && stores.length === 0 && (
        <p
          id="store-prices"
          role="status"
          className="rounded-card border border-border bg-surface p-4"
        >
          공개된 매장이 없습니다.
        </p>
      )}
      {counselorError && <p role="alert">상담사 연결을 불러오지 못했습니다.</p>}
      {!storeError && entries.length > 0 && <StoreBoard entries={entries} />}
    </>
  );
}
