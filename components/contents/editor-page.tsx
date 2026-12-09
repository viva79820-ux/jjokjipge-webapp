import "server-only";

import { connection } from "next/server";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { requireAdmin } from "@/lib/admin/auth";
import { cleanupAction } from "@/lib/contents/cleanup";
import { adminContent } from "@/lib/contents/data";
import { returnUrl, type Query } from "@/lib/contents/rules";
import { ContentDeletedCleanup, ContentEditor } from "./editor";
import { ContentRetry } from "./retry";

export async function AdminContentEditorPage({
  params,
  searchParams,
  creating = false,
}: {
  params?: Promise<{ id: string }>;
  searchParams: Promise<Query>;
  creating?: boolean;
}) {
  await connection();
  const admin = await requireAdmin();
  if (!admin) return <AdminAccessDenied />;
  const query = await searchParams;
  const back = returnUrl(query.returnTo);
  if (creating)
    return <ContentEditor initial={null} returnTo={back} saved={false} />;
  const contentId = (await params)!.id;
  const loaded = await adminContent(contentId);
  if (!loaded) return <AdminAccessDenied />;
  if ("missing" in loaded)
    return <ContentDeletedCleanup id={contentId} returnTo={back} />;
  if ("error" in loaded)
    return (
      <div role="alert" className="space-y-3">
        <p>콘텐츠를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        <ContentRetry />
      </div>
    );
  return (
    <ContentEditor
      key={loaded.row.id}
      initial={loaded.row}
      returnTo={back}
      saved={query.saved === "1"}
      initialCleanup={
        loaded.row.thumbnail_path
          ? cleanupAction(
              loaded.row.thumbnail_path,
              admin.userId,
              undefined,
              loaded.row,
            )
          : undefined
      }
    />
  );
}
