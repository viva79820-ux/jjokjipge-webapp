import { connection } from "next/server";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { cleanupAction } from "@/lib/products/cleanup";
import { adminProductDetail } from "@/lib/products/data";
import { productFilters, type ProductQuery } from "@/lib/products/rules";
import { ProductDeletedCleanup, ProductEditor } from "./editor";

export async function ProductEditorPage({
  params,
  searchParams,
}: {
  params?: Promise<{ id: string }>;
  searchParams: Promise<ProductQuery>;
}) {
  await connection();
  const admin = await requireAdmin();
  if (!admin) return <AdminAccessDenied />;
  const filters = productFilters(await searchParams, true);
  if (!filters)
    return (
      <div role="alert" className="space-y-3">
        <p>목록 조건이 올바르지 않습니다.</p>
        <Button href="/admin/shop-products" variant="secondary">
          상품 목록
        </Button>
      </div>
    );
  if (!params)
    return (
      <ProductEditor
        initial={null}
        page={filters.page}
        status={filters.status}
        initialMessage=""
      />
    );
  const productId = (await params).id;
  const loaded = await adminProductDetail(productId);
  if (!loaded) return <AdminAccessDenied />;
  if ("missing" in loaded)
    return (
      <ProductDeletedCleanup
        id={productId}
        page={filters.page}
        status={filters.status}
      />
    );
  if ("error" in loaded) throw Error("상품을 불러오지 못했습니다.");
  return (
    <ProductEditor
      key={loaded.row.id}
      initial={loaded.row}
      page={filters.page}
      status={filters.status}
      initialMessage={filters.result === "saved" ? "상품을 저장했습니다." : ""}
      initialCleanup={
        loaded.row.image_path
          ? cleanupAction(
              loaded.row.image_path,
              admin.userId,
              undefined,
              loaded.row,
            )
          : undefined
      }
    />
  );
}
