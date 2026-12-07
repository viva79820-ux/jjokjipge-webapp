// 청남·가연 전화상담 상품의 가격 안내. 저장된 예약 금액과 같을 때만 보여 준다.

export const phoneConsultCounselorIds = {
  cheongnam: "db5580e4-cffb-4b0e-8bec-5d012c06f9f7",
  gayeon: "25d711a6-c911-463a-ae71-fb9e389fd471",
} as const;

export const phoneConsultTimeNote =
  "※ 상담 시간은 선생님과 상담 내용에 따라 달라집니다.";

export const tarotOpeningLabel = "예정 정상가 10,000원 · 오픈가 8,000원";

const counselorIds = new Set<string>(Object.values(phoneConsultCounselorIds));

const percentOffers = [
  {
    name: "1인사주",
    listPrice: 30000,
    salePrice: 24000,
    percent: 20,
  },
  {
    name: "사주궁합",
    listPrice: 70000,
    salePrice: 56000,
    percent: 20,
  },
] as const;

const openingOffer = {
  name: "타로 1셔플",
  plannedPrice: 10000,
  openingPrice: 8000,
  label: tarotOpeningLabel,
} as const;

export type PhoneConsultOffer =
  | {
      kind: "percent";
      name: (typeof percentOffers)[number]["name"];
      listPrice: number;
      salePrice: number;
      percent: 20;
    }
  | {
      kind: "opening";
      name: typeof openingOffer.name;
      plannedPrice: typeof openingOffer.plannedPrice;
      openingPrice: typeof openingOffer.openingPrice;
      label: typeof openingOffer.label;
    };

export function won(price: number) {
  return `${price.toLocaleString("ko-KR")}원`;
}

export function phoneConsultOffer(
  counselorId: string,
  product: { name: string; price: number },
): PhoneConsultOffer | null {
  if (!counselorIds.has(counselorId)) return null;
  const percent = percentOffers.find((item) => item.name === product.name);
  if (percent) {
    if (product.price !== percent.salePrice) return null;
    return { kind: "percent", ...percent };
  }
  if (product.name !== openingOffer.name) return null;
  if (product.price !== openingOffer.openingPrice) return null;
  return { kind: "opening", ...openingOffer };
}

export function phoneConsultPriceView(
  counselorId: string,
  product: { name: string; price: number },
) {
  const offer = phoneConsultOffer(counselorId, product);
  return {
    payable: product.price,
    payableLabel: won(product.price),
    offer,
  };
}
