import "server-only";

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { ClassEditor } from "@/components/classes/editor";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { adminClassDetail } from "@/lib/classes/data";
import { classFilters, type ClassQuery } from "@/lib/classes/rules";

export async function ClassEditorPage({
  params,
  searchParams,
}: {
  params?: Promise<{ id: string }>;
  searchParams: Promise<ClassQuery>;
}) {
  await connection();
  if (!(await requireAdmin())) return <AdminAccessDenied />;
  const filters = classFilters(await searchParams, true);
  if (!filters)
    return (
      <div role="alert" className="space-y-3">
        <p>목록 조건이 올바르지 않습니다.</p>
        <Button href="/admin/classes" variant="secondary">
          클래스 목록
        </Button>
      </div>
    );
  if (!params)
    return (
      <ClassEditor
        initial={null}
        page={filters.page}
        status={filters.status}
        initialMessage=""
      />
    );
  const loaded = await adminClassDetail((await params).id);
  if (!loaded) return <AdminAccessDenied />;
  if ("missing" in loaded) notFound();
  if ("error" in loaded) throw Error("클래스를 불러오지 못했습니다.");
  return (
    <ClassEditor
      key={loaded.row.id}
      initial={loaded.row}
      page={filters.page}
      status={filters.status}
      initialMessage={
        filters.result === "saved" ? "클래스를 저장했습니다." : ""
      }
    />
  );
}
