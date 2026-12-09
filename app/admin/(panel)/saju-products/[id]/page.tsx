import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { sajuCharacterLabel } from "@/lib/admin/saju-product-rules";
import { getSajuProduct } from "@/lib/admin/saju-products";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { SajuProductEditor } from "../editor";

type Props = { params: Promise<{ id: string }> };

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton title="상품 편집" heading="display" rows={5} />
      }
    >
      <Body params={props.params} />
    </Suspense>
  );
}

async function Body({ params }: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { id } = await params;
  const [row, names] = await Promise.all([
    getSajuProduct(id),
    getSajuCharacterNames(),
  ]);
  if (!row) notFound();
  return (
    <SajuProductEditor
      product={row}
      characterName={sajuCharacterLabel(row.character_key, names)}
    />
  );
}
