import { Suspense } from "react";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { Badge } from "@/components/ui/badge";
import { listSajuProducts } from "@/lib/admin/saju-products";
import { sajuCharacterLabel } from "@/lib/admin/saju-product-rules";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { formatWon } from "@/lib/products/rules";

const description = "결과지 상품의 이름, 가격, 소개, 노출을 관리합니다.";

export default function Page() {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="AI 사주 상품"
          heading="display"
          description={description}
        />
      }
    >
      <Body />
    </Suspense>
  );
}

async function Body() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const [rows, names] = await Promise.all([
    listSajuProducts(),
    getSajuCharacterNames(),
  ]);
  if (!rows) return <AdminAccessDenied />;
  return (
    <div className="space-y-4 wrap-anywhere">
      <div className="space-y-2">
        <h1 className="text-display font-extrabold">AI 사주 상품</h1>
        <p className="text-body text-muted">{description}</p>
      </div>
      {!rows.length && <p role="status">등록된 상품이 없습니다.</p>}
      {rows.length > 0 && (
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
                <th scope="col" className="px-5 py-3 font-bold">
                  상담사
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  키
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  판매가
                </th>
                <th scope="col" className="w-28 px-5 py-3 font-bold">
                  정가
                </th>
                <th scope="col" className="w-20 px-5 py-3 font-bold">
                  노출
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="relative border-t border-border text-label"
                >
                  <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                    <Link
                      href={`/admin/saju-products/${row.id}`}
                      aria-label={`${row.name} 편집`}
                      className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                    />
                    {row.name}
                  </td>
                  <td className="px-5 py-3.5 align-middle wrap-anywhere">
                    {sajuCharacterLabel(row.character_key, names)}
                  </td>
                  <td className="px-5 py-3.5 align-middle wrap-anywhere">
                    {row.character_key}
                  </td>
                  <td className="px-5 py-3.5 align-middle">
                    <span className="text-price font-extrabold text-pink">
                      {formatWon(row.price)}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 align-middle">
                    {row.list_price == null ? "없음" : formatWon(row.list_price)}
                  </td>
                  <td className="px-5 py-3.5 align-middle">
                    <Badge>{row.is_visible ? "노출" : "숨김"}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="grid gap-3 desk:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={`/admin/saju-products/${row.id}`}
              className="block min-h-11 cursor-pointer space-y-2 rounded-card border border-border bg-surface p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-subtitle font-bold">{row.name}</h2>
                <Badge>{row.is_visible ? "노출" : "숨김"}</Badge>
              </div>
              <p className="text-caption text-muted">
                {sajuCharacterLabel(row.character_key, names)} ·{" "}
                {row.character_key}
              </p>
              <p>
                <span className="text-caption text-muted">판매가 </span>
                <span className="text-price font-extrabold text-pink">
                  {formatWon(row.price)}
                </span>
              </p>
              <p className="text-caption text-muted">
                정가{" "}
                {row.list_price == null ? "없음" : formatWon(row.list_price)}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
