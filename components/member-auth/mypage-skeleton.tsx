import "server-only";

import { navigation } from "next/cache";
import { connection } from "next/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { MyPageDeskNav } from "@/components/member-auth/logout-form";
import {
  linkClass,
  noteClass,
  pcMemberFrame,
} from "@/components/member-auth/styles";
import { getMember } from "@/lib/member-auth/session";

const profileLineKeys = ["1", "2", "3", "4"];
const listRowKeys = ["1", "2", "3"];

// 미리 받는 껍질은 제목과 빈 줄이다. 회원 확인은 실제로 열 때 한다.
export async function gateMemberPage() {
  await navigation();
  await connection();
  return getMember();
}

export function MyPageFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-pc-wide
      className={`min-w-0 px-4 py-6 @3xl/app:px-6 ${pcMemberFrame} desk:pt-10 desk:pb-16`}
    >
      <div className="desk:flex desk:items-start desk:gap-10">
        <MyPageDeskNav />
        <section className="mx-auto w-full max-w-md min-w-0 desk:mx-0 desk:max-w-none desk:min-w-0 desk:flex-1">
          <h1 className="text-display font-extrabold wrap-anywhere desk:text-[32px] desk:leading-10">
            마이페이지
          </h1>
          <p className={`mt-3 ${noteClass}`}>
            회원 계정으로 예약한 내역만 보여요. 로그인 전에 남긴 비회원 예약은
            예약 조회에서 확인해 주세요. 회원 계정으로 주문한 내역만 보여요.
            로그인 전에 남긴 비회원 주문은 비회원 주문 조회에서 확인해 주세요.
          </p>
          {children}
          <div className="mt-4 flex flex-col desk:hidden">
            <Link href="/booking/lookup" className={linkClass}>
              비회원 예약 조회
            </Link>
            <Link href="/shop/order/lookup" className={linkClass}>
              비회원 주문 조회
            </Link>
            <Link href="/support/lookup" className={linkClass}>
              문의 조회
            </Link>
            <Link href="/mypage/withdraw" className={linkClass}>
              회원 탈퇴
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

export function MyPageSkeleton() {
  return (
    <div role="status" className="mt-5 space-y-5" data-mypage-skeleton="">
      <p className="sr-only">계정 정보를 확인하고 있어요.</p>
      <div
        aria-hidden="true"
        className="space-y-4 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <div className="h-4 w-16 rounded-full bg-surface-muted" />
        <div className="h-6 w-2/3 rounded-full bg-surface-muted" />
        <div className="h-4 w-20 rounded-full bg-surface-muted" />
        <div className="h-6 w-4/5 rounded-full bg-surface-muted" />
      </div>
      <ul aria-hidden="true" className="space-y-3">
        {profileLineKeys.map((key) => (
          <li
            key={key}
            className="h-16 rounded-card border border-border bg-surface-muted"
          />
        ))}
      </ul>
    </div>
  );
}

export function LectureManageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-6 @3xl/app:px-6">
      <section className="mx-auto w-full min-w-0 max-w-md">
        <h1 className="text-display font-extrabold">강의 관리</h1>
        <p className="mt-3 text-caption text-muted">내가 만든 강의만 보여요.</p>
        {children}
      </section>
    </div>
  );
}

export function LectureListSkeleton() {
  return (
    <div role="status" className="mt-5" data-lecture-list-skeleton="">
      <p className="sr-only">강의 목록을 확인하고 있어요.</p>
      <ul aria-hidden="true" className="space-y-3">
        {listRowKeys.map((key) => (
          <li
            key={key}
            className="h-24 rounded-card border border-border bg-surface-muted"
          />
        ))}
      </ul>
    </div>
  );
}

export function LectureCreateFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-6 @3xl/app:px-6">
      <section className="mx-auto w-full min-w-0 max-w-md">
        <h1 className="text-display font-extrabold">강의 만들기</h1>
        {children}
      </section>
    </div>
  );
}

export function LectureFormSkeleton() {
  return (
    <div role="status" className="mt-5 space-y-3" data-lecture-form-skeleton="">
      <p className="sr-only">강의 작성 화면을 준비하고 있어요.</p>
      <div aria-hidden="true" className="h-24 rounded-card bg-surface-muted" />
      <div aria-hidden="true" className="h-11 rounded-input bg-surface-muted" />
      <div aria-hidden="true" className="h-28 rounded-input bg-surface-muted" />
      <div
        aria-hidden="true"
        className="h-11 w-2/5 rounded-full bg-surface-muted"
      />
    </div>
  );
}

export function LectureEditSkeleton() {
  return (
    <section
      className="mx-auto w-full min-w-0 max-w-md"
      data-lecture-edit-skeleton=""
    >
      <h1 className="text-display font-extrabold">강의 수정</h1>
      <LectureFormSkeleton />
      <div role="status" className="mt-7" data-lecture-lesson-skeleton="">
        <p className="sr-only">차시 목록을 확인하고 있어요.</p>
        <ul aria-hidden="true" className="space-y-3">
          {listRowKeys.map((key) => (
            <li
              key={key}
              className="h-16 rounded-card border border-border bg-surface-muted"
            />
          ))}
        </ul>
      </div>
    </section>
  );
}
