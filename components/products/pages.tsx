import Link from "next/link";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductAdminFilter } from "@/components/products/admin-filter";
import { ProductCartActions } from "@/components/products/add-to-cart";
import { ShopCartLink } from "@/components/products/cart-link";
import { CharmBand } from "@/components/products/charm-band";
import { ProductPhoto } from "@/components/products/photo";
import { ShopPolicyNotice } from "@/components/products/policy-notice";
import { cartMessages } from "@/lib/products/cart";
import {
  adminProductList,
  publicProductDetail,
  publicProductList,
} from "@/lib/products/data";
import { appContentSizes, productGridSizes } from "@/lib/images";
import {
  formatWon,
  noShippingProductLabel,
  pageSize,
  visibleCompareAtPrice,
  productEditUrl,
  productFilters,
  productListUrl,
  productNewUrl,
  publicImageUrl,
  shopCategoryFilters,
  shopCategoryLabel,
  type ProductQuery,
  type PublicProductSummary,
} from "@/lib/products/rules";

const filterFocus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const productListPhotoSizes = `(max-width: 767px) and (min-resolution: 3dppx) calc((50vw - 24px) * 2 / 3), ${productGridSizes}`;

// Match the shop gutters and use about 2x density on 3x phones.
const productDetailPhotoSizes = [
  "(hover: hover) and (pointer: fine) min(calc(100vw - 32px), 528px)",
  "(min-width: 768px) min(calc(100vw - 48px), 976px)",
  "(min-resolution: 3dppx) calc((100vw - 32px) * 2 / 3)",
  "calc(100vw - 32px)",
].join(", ");

export function ShopListHeading() {
  return (
    <div className="space-y-2 desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:items-end desk:gap-x-6 desk:gap-y-2 desk:space-y-0!">
      <div className="flex items-center justify-between gap-3 desk:contents">
        <h1 className="text-display font-extrabold desk:col-start-1 desk:row-start-1 desk:text-[32px] desk:leading-10">
          천사샵
        </h1>
        <ShopCartLink wide />
      </div>
      <p className="text-body text-muted desk:col-start-1 desk:row-start-2 desk:text-base desk:leading-6">
        매장에서 쓰는 카드와 천사부적을 집에서 받아 보세요.
      </p>
    </div>
  );
}

export function ShopCategoryLinks({ category }: { category: string }) {
  return (
    <nav
      aria-label="상품 분류"
      className="flex max-w-full min-w-0 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {shopCategoryFilters.map((item) => {
        const selected = category === item.value;
        return (
          <Link
            key={item.label}
            href={productListUrl(false, 1, "", "", item.value)}
            aria-current={selected ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full border px-4.5 text-label font-bold whitespace-nowrap desk:h-10 desk:min-h-10 desk:px-5 desk:text-[15px] desk:font-semibold ${filterFocus} ${selected ? "border-brand bg-brand text-on-brand" : "border-border bg-surface text-foreground"}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export async function ShopCategoryFromQuery({
  searchParams,
}: {
  searchParams: Promise<ProductQuery>;
}) {
  const filters = productFilters(await searchParams, false);
  return <ShopCategoryLinks category={filters?.category ?? ""} />;
}

function SalePrice({
  price,
  compareAt,
  deskLarge = false,
  className = "",
}: {
  price: number;
  compareAt: number | null;
  deskLarge?: boolean;
  className?: string;
}) {
  const previous = visibleCompareAtPrice(compareAt, price);
  return (
    <p
      className={`flex flex-wrap items-baseline gap-2${className ? ` ${className}` : ""}`}
    >
      {previous !== null ? (
        <s className="text-caption font-semibold text-muted">
          <span className="sr-only">할인 전 가격 </span>
          {formatWon(previous)}
        </s>
      ) : null}
      <span
        className={`text-price font-extrabold text-pink ${deskLarge ? "desk:text-[20px] desk:leading-6" : ""}`}
      >
        {formatWon(price)}
      </span>
    </p>
  );
}

function ProductCard({
  row,
  href,
  admin = false,
  eagerPhoto = false,
}: {
  row: PublicProductSummary & {
    is_published?: boolean;
    description?: string;
  };
  href: string;
  admin?: boolean;
  eagerPhoto?: boolean;
}) {
  const isConsultation = !admin && row.requires_shipping === false;
  return (
    <article
      className={
        admin
          ? "min-w-0 overflow-hidden rounded-card border border-border bg-surface desk:hidden"
          : "min-w-0 overflow-hidden rounded-card border border-border bg-surface"
      }
    >
      <Link href={href} className="block min-h-11 cursor-pointer">
        <ProductPhoto
          src={publicImageUrl(row.image_path)}
          alt={row.image_alt || `${row.name} 사진`}
          missing={!row.image_path}
          variant={admin ? "square" : "strip"}
          sizes={admin ? appContentSizes : productListPhotoSizes}
          eager={eagerPhoto}
        />
        <div className="space-y-2 p-3 @3xl/app:p-4">
          <h2
            className={`font-bold wrap-anywhere text-foreground ${admin ? "text-subtitle" : "text-body desk:text-[17px] desk:leading-6"}`}
          >
            {row.name}
          </h2>
          {admin ? (
            <p className="text-price font-extrabold text-pink">
              {formatWon(row.price)}
            </p>
          ) : (
            <SalePrice
              price={row.price}
              compareAt={row.compare_at_price}
              deskLarge
            />
          )}
          {!admin && (
            <p className="text-caption font-semibold text-muted">
              {row.requires_shipping
                ? `배송비 ${formatWon(row.shipping_fee)}`
                : noShippingProductLabel}
            </p>
          )}
          {(isConsultation || row.is_sold_out || row.is_limited || admin) && (
            <div className="flex flex-wrap gap-2">
              {isConsultation && <Badge>사람 상담</Badge>}
              {row.is_sold_out ? <Badge>품절</Badge> : null}
              {!row.is_sold_out && admin ? <Badge>판매 가능</Badge> : null}
              {row.is_limited ? <Badge>한정판매</Badge> : null}
              {admin && <Badge>{row.is_published ? "공개" : "비공개"}</Badge>}
              {admin && "sort_order" in row && (
                <Badge>정렬 {row.sort_order}</Badge>
              )}
            </div>
          )}
        </div>
      </Link>
    </article>
  );
}

export async function ProductListPage({
  searchParams,
  admin = false,
}: {
  searchParams: Promise<ProductQuery>;
  admin?: boolean;
}) {
  await connection();
  if (admin && !(await requireAdmin())) return <AdminAccessDenied />;
  const filters = productFilters(await searchParams, admin);
  if (!filters)
    return (
      <div role="alert" className="space-y-3">
        <p>목록 조건이 올바르지 않습니다.</p>
        <Button href={productListUrl(admin)} variant="secondary">
          조건 초기화
        </Button>
      </div>
    );
  const result = admin
    ? await adminProductList(filters.page, filters.status)
    : await publicProductList(filters.page, filters.category);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / pageSize));
  if (filters.page > pages)
    redirect(
      productListUrl(admin, pages, filters.status, "", filters.category),
    );
  const charms = admin ? null : await publicProductList(1, "charm");
  const firstPhotoId = admin
    ? undefined
    : result.data.find((row) => row.image_path)?.id;
  return (
    <div className="space-y-7 wrap-anywhere">
      {admin && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-display font-extrabold desk:text-[28px] desk:leading-9">
              천사샵
            </h1>
          </div>
          <p className="text-body text-muted">
            타로카드 상품의 공개와 품절을 관리합니다. 상담 상품과는 따로
            저장됩니다.
          </p>
        </div>
      )}
      {admin && filters.result === "deleted" && (
        <p role="status" className="text-body text-brand">
          상품을 삭제했습니다.
        </p>
      )}
      {!admin && charms && (
        <CharmBand rows={charms.data} count={charms.count} />
      )}
      {admin && (
        <>
          <Button href={productNewUrl(filters.page, filters.status)}>
            상품 등록
          </Button>
          <ProductAdminFilter
            status={filters.status}
            page={filters.page}
            result={filters.result}
          />
        </>
      )}
      <p className="text-caption font-semibold text-muted">
        {admin ? `총 ${result.count}건` : `상품 ${result.count}개`}
      </p>
      {!result.data.length && <p role="status">등록된 상품이 없습니다.</p>}
      {admin && result.data.length > 0 && (
        <div
          data-admin-table
          className="hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block"
        >
          <table className="w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed">
            <thead>
              <tr className="bg-background text-caption font-bold text-muted">
                <th scope="col" className="px-5 py-3 font-bold">
                  이름
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  가격
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  판매
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  한정
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  공개
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  정렬
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((row) => {
                const href = productEditUrl(row.id, filters.page, filters.status);
                return (
                  <tr
                    key={row.id}
                    className="relative border-t border-border text-label"
                  >
                    <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                      <Link
                        href={href}
                        aria-label={`${row.name} 편집`}
                        className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                      />
                      {row.name}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      <span className="text-price font-extrabold text-pink">
                        {formatWon(row.price)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {row.is_sold_out ? "품절" : "판매 가능"}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {row.is_limited ? "한정판매" : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {"is_published" in row
                        ? row.is_published
                          ? "공개"
                          : "비공개"
                        : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {"sort_order" in row ? `정렬 ${row.sort_order}` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div
        className={
          admin
            ? "grid gap-3"
            : "grid grid-cols-2 gap-3 desk:grid-cols-3 desk:gap-6 desk:min-[1280px]:grid-cols-4"
        }
      >
        {result.data.map((row) => (
          <ProductCard
            key={row.id}
            row={row}
            admin={admin}
            eagerPhoto={row.id === firstPhotoId}
            href={
              admin
                ? productEditUrl(row.id, filters.page, filters.status)
                : `/shop/${row.id}`
            }
          />
        ))}
      </div>
      {!admin && <ShopPolicyNotice icon />}
      <nav
        aria-label="상품 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button
            href={productListUrl(
              admin,
              filters.page - 1,
              filters.status,
              "",
              filters.category,
            )}
            variant="secondary"
          >
            이전
          </Button>
        )}
        <span className="text-body">
          {filters.page} / {pages}
        </span>
        {filters.page < pages && (
          <Button
            href={productListUrl(
              admin,
              filters.page + 1,
              filters.status,
              "",
              filters.category,
            )}
            variant="secondary"
          >
            다음
          </Button>
        )}
      </nav>
    </div>
  );
}

export async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const row = await publicProductDetail((await params).id);
  if (!row) notFound();
  const category = shopCategoryLabel(row.name);
  return (
    <article className="space-y-7 wrap-anywhere desk:grid desk:grid-cols-12 desk:items-start desk:gap-x-10 desk:gap-y-5 desk:space-y-0!">
      <Button href="/shop" variant="secondary" className="desk:hidden">
        상품 목록
      </Button>
      <nav
        aria-label="현재 위치"
        className="hidden text-label text-muted desk:col-span-12 desk:flex! desk:min-w-0 desk:items-center desk:gap-2"
      >
        <Link
          href="/shop"
          className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          천사샵
        </Link>
        <span aria-hidden="true">›</span>
        <span className="min-w-0 font-semibold wrap-anywhere text-foreground">
          {row.name}
        </span>
      </nav>
      <div className="desk:sticky desk:top-24 desk:col-span-5 desk:self-start desk:overflow-hidden desk:rounded-card desk:border desk:border-border">
        <ProductPhoto
          src={publicImageUrl(row.image_path)}
          alt={row.image_alt || `${row.name} 사진`}
          missing={!row.image_path}
          sizes={productDetailPhotoSizes}
          eager
          className="desk:rounded-none"
        />
      </div>
      <div className="space-y-7 desk:col-span-7 desk:flex desk:min-w-0 desk:flex-col desk:gap-6 desk:space-y-0!">
        <header className="space-y-3 desk:contents desk:space-y-0!">
          <div className="space-y-3 desk:order-1 desk:flex desk:flex-col desk:gap-2.5 desk:space-y-0!">
            {category ? <Badge>{category}</Badge> : null}
            <h1 className="text-display font-extrabold wrap-anywhere desk:text-[32px] desk:leading-10">
              {row.name}
            </h1>
          </div>
          <p className="text-body wrap-anywhere whitespace-pre-wrap break-all text-muted desk:order-5 desk:text-[17px] desk:leading-[26px]">
            {row.description}
          </p>
          <SalePrice
            price={row.price}
            compareAt={row.compare_at_price}
            deskLarge
            className="desk:order-2"
          />
          {row.requires_shipping === false && (
            <p className="text-body text-muted desk:order-3">
              상담사가 직접 봐 드리는 상품이에요. AI 사주와는 달라요.
            </p>
          )}
          <p className="text-caption font-semibold text-muted desk:order-3">
            {row.requires_shipping
              ? `배송비 ${formatWon(row.shipping_fee)}`
              : noShippingProductLabel}
          </p>
          <div className="flex flex-wrap gap-2 desk:order-4">
            <Badge>{row.is_sold_out ? "품절" : "판매 가능"}</Badge>
            {row.is_limited ? <Badge>한정판매</Badge> : null}
          </div>
          {!row.requires_shipping && (
            <div className="desk:order-7">
              <ShopPolicyNotice requiresShipping={false} />
            </div>
          )}
        </header>
        {row.is_sold_out && (
          <p className="text-body text-muted desk:order-6">
            {cartMessages.soldOutNote}
          </p>
        )}
        <div className="desk:order-6">
          <ProductCartActions productId={row.id} soldOut={row.is_sold_out} />
        </div>
        {row.requires_shipping && (
          <div className="desk:order-7">
            <ShopPolicyNotice />
          </div>
        )}
        <p className="text-body text-muted desk:order-8">
          {row.requires_shipping
            ? cartMessages.checkout
            : "장바구니에서 상담 정보를 입력하고 주문할 수 있습니다."}
        </p>
      </div>
    </article>
  );
}
