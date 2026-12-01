import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LectureEditor } from "@/components/lectures/editor";
import {
  gateMemberPage,
  LectureCreateFrame,
  LectureFormSkeleton,
} from "@/components/member-auth/mypage-skeleton";
import { Button } from "@/components/ui/button";
import { hasLectureConsent, isTeacher } from "@/lib/lectures/data";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `강의 만들기 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <LectureCreateFrame>
      <Suspense fallback={<LectureFormSkeleton />}>
        <NewLecture />
      </Suspense>
    </LectureCreateFrame>
  );
}

async function NewLecture() {
  const member = await gateMemberPage();
  if (!member) redirect("/login");
  if (!(await isTeacher(member.id))) {
    return (
      <>
        <p className="mt-5 text-body text-muted">선생님 권한이 필요해요.</p>
        <div className="mt-5">
          <Button href="/mypage" variant="secondary">
            마이페이지
          </Button>
        </div>
      </>
    );
  }
  const consented = await hasLectureConsent(member.id);
  return (
    <LectureEditor
      mode="create"
      initial={null}
      userId={member.id}
      needsConsent={!consented}
      thumbnailUrl={null}
    />
  );
}
