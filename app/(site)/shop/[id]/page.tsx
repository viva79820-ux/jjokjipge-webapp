import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SiteHeaderSpace } from "@/components/home/site-header-space";
import { ProductDetailPage } from "@/components/products/pages";
import { ShopDetailSkeleton } from "@/components/products/shop-skeleton";
import { publicProductDetail } from "@/lib/products/data";
import { publicImageUrl } from "@/lib/products/rules";
import { siteConfig } from "@/lib/site-config";
import type { Metadata, ResolvingMetadata } from "next";

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
  parent: ResolvingMetadata,
): Promise<Metadata> {
  await connection();
  const row = await publicProductDetail((await params).id);
  if (!row) notFound();
  const shortName =
    row.name.length > 36 ? `${row.name.slice(0, 35)}…` : row.name;
  const imageUrl = publicImageUrl(row.image_path);
  const metadata: Metadata = {
    title: `${row.name} | ${siteConfig.name}`,
    description: `쪽집게천사 운세통의 천사샵에서 판매하는 ‘${shortName}’ 상품입니다. 상세 설명과 가격을 살펴보고, 주문 전에 구매 가능 여부와 배송 안내를 확인하세요.`,
    alternates: { canonical: `/shop/${row.id}` },
  };
  if (imageUrl) {
    const defaults = (await parent).openGraph;
    metadata.openGraph = {
      siteName: defaults?.siteName,
      locale: defaults?.locale,
      type: "website",
      images: [{ url: imageUrl, alt: row.image_alt || row.name }],
    };
  }
  return metadata;
}

export default function Page(props: { params: Promise<{ id: string }> }) {
  return (
    <>
      <SiteHeaderSpace />
      <div
        data-pc-wide
        className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
      >
        <div className="desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-6 desk:pb-16">
          <Suspense fallback={<ShopDetailSkeleton />}>
            <ProductDetailPage {...props} />
          </Suspense>
        </div>
      </div>
    </>
  );
}
