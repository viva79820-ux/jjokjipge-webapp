import { siteConfig } from "@/lib/site-config";
import { Suspense } from "react";
import Link from "next/link";
import { gateAdminPage } from "@/components/admin/admin-skeleton";
import { AdminMenuFallback, AdminMenuTabs } from "@/components/admin/menu-tabs";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/admin/actions";

// 머리말과 메뉴는 바로 그린다. 계정 칸은 페이지와 형제라 권한 확인이 뼈대를 붙잡지 않는다.
export default function PanelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="flex flex-col gap-3 border-b border-border p-4 @3xl/app:flex-row @3xl/app:items-center @3xl/app:justify-between @3xl/app:p-6">
        <p className="shrink-0 text-xl font-extrabold text-brand">
          {siteConfig.name} 관리자
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 @3xl/app:justify-end">
          <Suspense fallback={null}>
            <AdminAccount />
          </Suspense>
          <Link
            href="/"
            className="inline-flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold text-brand"
          >
            사이트 보기
          </Link>
        </div>
      </header>
      <Suspense fallback={<AdminMenuFallback />}>
        <AdminMenuTabs />
      </Suspense>
      <main className="p-4 @3xl/app:p-6">{children}</main>
    </>
  );
}

async function AdminAccount() {
  const admin = await gateAdminPage();
  if (!admin) return null;
  return (
    <>
      <p className="w-full min-w-0 text-caption break-all text-muted @3xl/app:text-right">
        {admin.email}
      </p>
      <form action={logout}>
        <Button type="submit" variant="secondary">
          로그아웃
        </Button>
      </form>
    </>
  );
}
