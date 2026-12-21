export const siteConfig = {
  name: "쪽집게천사 운세통",
  phone: "0507-1498-0232",
  business: {
    name: "쪽집게천사",
    representative: "구정미",
    registrationNumber: "272-30-01498",
    mailOrderNumber: "제2026-대구중구-0850호",
    address: "대구광역시 중구 공평로4길 23-10",
    returnAddress: "대구광역시 중구 동성로3길 39 (쪽집게천사 1호점)",
    privacyOfficer: "구정미",
    privacyEmail: "viva79820@gmail.com",
  },
  representativeCounselorId: "db5580e4-cffb-4b0e-8bec-5d012c06f9f7",
  social: {
    blog: "https://blog.naver.com/taro93",
    instagram: "https://www.instagram.com/kjm_chnam/",
    youtube: "https://www.youtube.com/channel/UCQW1dFMrN1ndpsT77BK-9KA",
  },
} as const;

export function ftcBusinessInfoUrl(registrationNumber: string) {
  const workerNo = registrationNumber.replaceAll("-", "");
  return `https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${workerNo}`;
}

// 고객 확정 전의 임시 대표번호. 이 번호이거나 쓸 수 있는 번호가 없으면 전화로 연결하지 않는다.
const temporaryRepresentativeDigits = "01000000000";

export function representativeContact(phone: string) {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  const compact = `${trimmed.startsWith("+") ? "+" : ""}${digits}`;
  const callable =
    /^\+?(?:\(\d+\)|\d)[\d\s()-]*$/.test(trimmed) &&
    digits !== temporaryRepresentativeDigits &&
    /^\+?\d{8,15}$/.test(compact);
  if (!callable) return { href: "/stores", label: "매장 정보 보기" } as const;
  return { href: `tel:${compact}`, label: "매장 문의" } as const;
}
