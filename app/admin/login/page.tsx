import { siteConfig } from "@/lib/site-config";
import { Suspense } from "react";
import { connection } from "next/server";
import { navigation } from "next/cache";
import { redirect } from "next/navigation";
import { AdminLoginSkeleton } from "@/components/admin/admin-skeleton";
import { LoginForm } from "@/components/admin/login-form";
import { getAdmin } from "@/lib/admin/auth";
import { getAdminNext } from "@/lib/admin/rules";

type Props = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export default function AdminLoginPage(props: Props) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-7 @3xl/app:px-6 @3xl/app:py-9">
      <div className="w-full max-w-md rounded-card border border-border bg-surface p-4 @3xl/app:p-6">
        <h1 className="mb-7 text-2xl font-extrabold text-brand">
          {siteConfig.name} 관리자
        </h1>
        <Suspense fallback={<AdminLoginSkeleton />}>
          <LoginContent {...props} />
        </Suspense>
      </div>
    </main>
  );
}

async function LoginContent({ searchParams }: Props) {
  await navigation();
  await connection();
  if (await getAdmin()) redirect("/admin");
  const { next } = await searchParams;
  return <LoginForm next={getAdminNext(next)} />;
}
