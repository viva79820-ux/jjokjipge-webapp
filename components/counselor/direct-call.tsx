"use client";

import { useState } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  counselorDirectCallCopy,
  counselorDirectPhone,
} from "@/lib/counselors/direct-phone";

const callButtonId = "counselor-direct-call";

export function CounselorDirectCall({
  counselorId,
  name,
}: {
  counselorId: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const call = counselorDirectPhone(counselorId);
  const copy = counselorDirectCallCopy(name, call);
  if (copy.status === "unconfirmed") {
    return (
      <p
        data-counselor-call="unconfirmed"
        className="text-label text-muted desk:basis-full"
      >
        {copy.guidance}
      </p>
    );
  }
  return (
    <div
      data-counselor-call="approved"
      className="min-w-0 desk:w-auto desk:shrink-0"
    >
      <button
        type="button"
        id={callButtonId}
        className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-brand bg-surface px-4 text-label font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:h-8 desk:min-h-8 desk:w-auto desk:px-3.5"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Phone size={18} aria-hidden="true" />
        전화하기
      </button>
      {open ? (
        <div className="contents desk:[&_dialog]:w-[400px]! desk:[&_dialog]:max-w-[400px]!">
          <Modal
            title={copy.title}
            busy={false}
            onClose={() => setOpen(false)}
            restoreFocusId={callButtonId}
            footer={
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setOpen(false)}
                >
                  닫기
                </Button>
                <a
                  href={copy.telHref}
                  data-counselor-call-link
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-brand px-4.5 text-label font-bold text-on-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pc:hidden"
                >
                  전화 연결
                </a>
              </>
            }
          >
            <p className="text-body">{copy.guidance}</p>
            <p className="text-title font-bold">{copy.phone}</p>
            <p className="hidden text-label text-muted pc:block">
              PC에서는 휴대폰으로 위 번호에 전화해 주세요.
            </p>
          </Modal>
        </div>
      ) : null}
    </div>
  );
}
