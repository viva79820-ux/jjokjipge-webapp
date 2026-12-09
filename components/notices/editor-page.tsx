import "server-only";

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { requireAdmin } from "@/lib/admin/auth";
import { cleanupAction } from "@/lib/notices/cleanup";
import { noticeDetail } from "@/lib/notices/data";
import { returnUrl, type Query } from "@/lib/notices/rules";
import { NoticeEditor } from "./editor";

export async function NoticeEditorPage({
  params,
  searchParams,
}: {
  params?: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  await connection();
  const access = await requireAdmin();
  if (!access) return <AdminAccessDenied />;
  const back = returnUrl((await searchParams).returnTo, true);
  if (!params) return <NoticeEditor initial={null} returnTo={back} />;
  const row = await noticeDetail((await params).id, true);
  if (!row) notFound();
  return (
    <NoticeEditor
      key={row.id}
      initial={row}
      returnTo={back}
      initialCleanup={
        row.image_path
          ? cleanupAction(row.image_path, access.userId, undefined, row)
          : undefined
      }
    />
  );
}
