import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { Button } from "@/components/ui/button";
import {
  grantTeacher,
  listTeachers,
  lookupMember,
  revokeTeacher,
} from "@/lib/lectures/admin";

const results: Record<string, string> = {
  granted: "선생님 권한을 줬어요.",
  revoked:
    "선생님 권한을 회수했어요. 이미 만든 강의는 남아 있고, 필요하면 비공개로 바꿔 주세요.",
  already: "이미 선생님 권한이 있어요.",
  missing: "회수할 선생님 권한이 없어요.",
  unavailable: "권한을 바꾸지 못했어요. 다시 시도해 주세요.",
  denied: "관리자 권한이 필요해요.",
};

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; result?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="선생님 권한"
          description="이메일로 회원을 찾아 선생님 권한을 주거나 회수해요."
          filter
        />
      }
    >
      <TeachersPage searchParams={searchParams} />
    </Suspense>
  );
}

async function TeachersPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; result?: string }>;
}) {
  const admin = await gateAdminPage();
  if (!admin) return <AdminAccessDenied />;
  const query = await searchParams;
  const email = typeof query.email === "string" ? query.email : "";
  const result = typeof query.result === "string" ? query.result : "";
  const found = email ? await lookupMember(email) : null;
  const teachers = await listTeachers();
  return (
    <div className="min-w-0">
      <h1 className="text-title font-bold">선생님 권한</h1>
      <p className="mt-2 text-caption text-muted">
        이메일로 회원을 찾아 선생님 권한을 주거나 회수해요. 관리자 역할은 바뀌지
        않아요.
      </p>
      {results[result] ? (
        <p role="status" className="mt-3 text-body text-foreground">
          {results[result]}
        </p>
      ) : null}
      <form
        method="get"
        data-admin-filter-bar
        className="mt-5 min-w-0 desk:grid desk:grid-cols-[minmax(0,1fr)_auto] desk:items-end desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4"
      >
        <label
          htmlFor="teacher-email"
          className="text-label font-bold desk:col-start-1 desk:row-start-1 desk:text-caption"
        >
          회원 이메일
        </label>
        <input
          id="teacher-email"
          name="email"
          type="email"
          defaultValue={email}
          autoComplete="off"
          className="mt-1 w-full min-h-11 min-w-0 rounded-input border border-border bg-surface px-3 text-body desk:col-start-1 desk:row-start-2"
        />
        <div className="mt-3 desk:col-start-2 desk:row-start-2 desk:mt-0 desk:shrink-0">
          <Button type="submit">찾기</Button>
        </div>
      </form>
      {found?.state === "invalid" ? (
        <p role="alert" className="mt-4 text-body text-error">
          이메일을 확인해 주세요.
        </p>
      ) : null}
      {found?.state === "missing" ? (
        <p role="status" className="mt-4 text-body">
          회원을 찾지 못했어요.
        </p>
      ) : null}
      {found?.state === "unavailable" ? (
        <p role="alert" className="mt-4 text-body text-error">
          회원 조회를 잠시 후 다시 시도해 주세요.
        </p>
      ) : null}
      {found?.state === "found" ? (
        <article className="mt-4 min-w-0 rounded-card border border-border bg-surface p-3">
          <p className="text-subtitle font-bold wrap-anywhere">
            {found.name || "등록된 이름이 없어요."}
          </p>
          <p className="mt-1 text-caption break-all text-muted">
            {found.email}
          </p>
          <p className="mt-2 text-body">
            {found.isTeacher
              ? "선생님 권한이 있어요."
              : "선생님 권한이 없어요."}
          </p>
          {!found.confirmed ? (
            <p className="mt-2 text-caption text-error">
              이메일 인증을 마친 회원만 선생님으로 지정할 수 있어요.
            </p>
          ) : (
            <form
              action={found.isTeacher ? revokeTeacher : grantTeacher}
              className="mt-3"
            >
              <input type="hidden" name="user_id" value={found.userId} />
              <input type="hidden" name="email" value={found.email} />
              <Button
                type="submit"
                variant={found.isTeacher ? "secondary" : "primary"}
              >
                {found.isTeacher ? "권한 회수" : "선생님 권한 주기"}
              </Button>
            </form>
          )}
        </article>
      ) : null}
      <h2 className="mt-8 text-subtitle font-bold">선생님 목록</h2>
      {teachers === null ? (
        <p role="alert" className="mt-3 text-body text-error">
          선생님 목록을 불러오지 못했어요.
        </p>
      ) : teachers.length === 0 ? (
        <p className="mt-3 text-body text-muted">아직 선생님이 없어요.</p>
      ) : (
        <>
          <div
            data-admin-table
            className="mt-3 hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block"
          >
            <table className="w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed">
              <thead>
                <tr className="bg-background text-caption font-bold text-muted">
                  <th scope="col" className="px-5 py-3 font-bold">
                    이름
                  </th>
                  <th scope="col" className="px-5 py-3 font-bold">
                    이메일
                  </th>
                  <th scope="col" className="w-44 px-5 py-3 font-bold">
                    권한 부여
                  </th>
                  <th scope="col" className="w-32 px-5 py-3 font-bold">
                    회수
                  </th>
                </tr>
              </thead>
              <tbody>
                {teachers.map((teacher) => (
                  <tr
                    key={teacher.userId}
                    className="border-t border-border text-label"
                  >
                    <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                      {teacher.name || "등록된 이름이 없어요."}
                    </td>
                    <td className="px-5 py-3.5 align-middle break-all">
                      {teacher.email}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      권한 부여 {formatGranted(teacher.grantedAt)}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      <form action={revokeTeacher}>
                        <input
                          type="hidden"
                          name="user_id"
                          value={teacher.userId}
                        />
                        <input
                          type="hidden"
                          name="email"
                          value={teacher.email}
                        />
                        <Button type="submit" variant="secondary">
                          권한 회수
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-3 space-y-3 desk:hidden">
          {teachers.map((teacher) => (
            <li
              key={teacher.userId}
              className="min-w-0 rounded-card border border-border bg-surface p-3"
            >
              <p className="text-subtitle font-bold wrap-anywhere">
                {teacher.name || "등록된 이름이 없어요."}
              </p>
              <p className="mt-1 text-caption break-all text-muted">
                {teacher.email}
              </p>
              <p className="mt-1 text-caption text-muted">
                권한 부여 {formatGranted(teacher.grantedAt)}
              </p>
              <form action={revokeTeacher} className="mt-3">
                <input type="hidden" name="user_id" value={teacher.userId} />
                <input type="hidden" name="email" value={teacher.email} />
                <Button type="submit" variant="secondary">
                  권한 회수
                </Button>
              </form>
            </li>
          ))}
          </ul>
        </>
      )}
    </div>
  );
}

function formatGranted(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
