import { counselorHeading } from "@/lib/counselors/rules";
import { siteConfig } from "@/lib/site-config";

// 공개 상세 주소(/consult/아이디)에 승인된 직통 번호만 둔다.
const approvedCounselorPhones: Record<string, string> = {
  "25d711a6-c911-463a-ae71-fb9e389fd471": "010-2285-5475",
  "75f08ddd-e1dc-4c6b-a162-81b8c6774557": "010-5520-3969",
  "e3a86418-a1eb-4e17-a0ec-8624e8770916": "010-9667-7689",
  "db5580e4-cffb-4b0e-8bec-5d012c06f9f7": "010-5553-0120",
  "339746a5-3059-41fa-ad3b-205fe08d858d": "010-2652-6751",
  "844985b4-cae5-4f06-84b1-0cf200698ab4": "010-3370-3388",
  "17ef0e63-60b6-4762-a48f-96e4c59a1643": "010-5918-6808",
  "0e05a4a0-1743-4c32-8965-d44a265ef2a8": "010-2834-4984",
  "beee22f7-f07e-47f5-90a3-0445bd1001ff": "010-9489-5335",
  "bce1881e-9854-469e-b83f-294097e3bdc4": "010-5446-0036",
};

const temporaryRepresentativeDigits = "01000000000";

export type CounselorDirectPhone =
  | { status: "approved"; phone: string; telHref: string }
  | { status: "unconfirmed" };

export function directPhoneFromApproved(
  phone: string | undefined,
): CounselorDirectPhone {
  const trimmed = phone?.trim() ?? "";
  const digits = trimmed.replace(/\D/g, "");
  const representative = siteConfig.phone.replace(/\D/g, "");
  if (
    !/^\d{8,15}$/.test(digits) ||
    digits === representative ||
    digits === temporaryRepresentativeDigits
  ) {
    return { status: "unconfirmed" };
  }
  return { status: "approved", phone: trimmed, telHref: `tel:${digits}` };
}

export function counselorDirectPhone(
  counselorId: string,
): CounselorDirectPhone {
  return directPhoneFromApproved(approvedCounselorPhones[counselorId]);
}

export function counselorDirectCallCopy(
  name: string,
  call: CounselorDirectPhone,
) {
  const person = name.trim();
  const heading = counselorHeading(person) || "선생님";
  if (call.status === "approved") {
    return {
      status: "approved" as const,
      title: `${heading}에게 전화하기`,
      guidance: person
        ? `${person}에게 연결되는 번호입니다.`
        : "이 선생님에게 연결되는 번호입니다.",
      phone: call.phone,
      telHref: call.telHref,
    };
  }
  return {
    status: "unconfirmed" as const,
    title: `${heading} 전화`,
    guidance:
      "이 선생님에게 연결되는 승인 번호는 아직 없어요. 대표 문의와는 다른 안내입니다.",
    phone: null,
    telHref: null,
  };
}
