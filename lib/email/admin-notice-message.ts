const fontFamily = "'Apple SD Gothic Neo','Malgun Gothic',Arial,sans-serif";
const logoUrl = "https://angelsaju.com/images/brand/logo-angel-mark.png";

const notices = {
  reservation: {
    subjectHeading: "새 예약",
    chip: "전화상담 예약",
    heading: "새 전화상담 예약이 들어왔어요",
    path: "/admin/reservations",
    numberLabel: "예약번호",
    button: "예약 확인하기",
    todoTitle: "입금 확인이 필요해요",
  },
  shop: {
    subjectHeading: "새 천사샵 주문",
    chip: "천사샵 주문",
    heading: "새 천사샵 주문이 들어왔어요",
    path: "/admin/orders",
    numberLabel: "주문번호",
    button: "주문 확인하기",
    todoTitle: "입금 확인이 필요해요",
  },
  "saju-report": {
    subjectHeading: "새 AI 사주 결과지 주문",
    chip: "AI 사주 결과지",
    heading: "새 결과지 주문이 들어왔어요",
    path: "/admin/saju-orders",
    numberLabel: "주문번호",
    button: "주문 확인하기",
    todoTitle: "입금 확인이 필요해요",
  },
  "saju-chat": {
    subjectHeading: "새 AI 대화 상담권 주문",
    chip: "AI 대화 상담권",
    heading: "새 상담권 주문이 들어왔어요",
    path: "/admin/saju-chat",
    numberLabel: "주문번호",
    button: "주문 확인하기",
    todoTitle: "입금 확인이 필요해요",
  },
  "point-charge": {
    subjectHeading: "새 포인트 충전",
    chip: "포인트 충전",
    heading: "새 포인트 충전 신청이 들어왔어요",
    path: "/admin/point-charges",
    numberLabel: "주문번호",
    button: "충전 확인하기",
    todoTitle: "입금 확인이 필요해요",
  },
  inquiry: {
    subjectHeading: "새 문의",
    chip: "1:1 문의",
    heading: "새 문의가 들어왔어요",
    path: "/admin/support/inquiries",
    numberLabel: "문의번호",
    button: "문의 답변하기",
    todoTitle: "답변이 필요해요",
  },
} as const;

const textLabels = {
  reservation: "전화상담 예약",
  shop: "천사샵 주문",
  "saju-report": "AI 사주 결과지 주문",
  "saju-chat": "AI 대화 상담권 주문",
  "point-charge": "포인트 충전",
  inquiry: "1:1 문의",
} as const;

const dateOptions = {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
} as const;
const shortDate = new Intl.DateTimeFormat("ko-KR", dateOptions);
const fullDate = new Intl.DateTimeFormat("ko-KR", {
  ...dateOptions,
  year: "numeric",
});
const weekdayDate = new Intl.DateTimeFormat("ko-KR", {
  ...dateOptions,
  weekday: "short",
});
const time = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const amountFormat = new Intl.NumberFormat("ko-KR");

export type CardAdminNoticeMessage = {
  paymentMethod: "card";
  number: string;
  productName: string;
  amount: number;
  receivedAt: string;
} & (
  | { kind: "reservation"; counselorName: string; startsAt: string }
  | { kind: "shop" | "saju-report" }
  | { kind: "saju-chat"; issueFailed: boolean }
);

export type AdminNoticeMessage =
  | CardAdminNoticeMessage
  | {
      kind: "reservation";
      number: string;
      counselorName: string;
      startsAt: string;
      productName: string;
      amount: number;
      paymentMethod?: "points";
      receivedAt: string;
    }
  | {
      kind: "shop" | "saju-report";
      number: string;
      productName: string;
      amount: number;
      receivedAt: string;
    }
  | {
      kind: "saju-chat";
      productName: string;
      amount: number;
      receivedAt: string;
    }
  | { kind: "point-charge"; number: string; amount: number; receivedAt: string }
  | { kind: "inquiry"; number: string; receivedAt: string };

function koreanTime(value: string, date = fullDate) {
  const parsed = new Date(value);
  return `${date.format(parsed)} ${time.format(parsed)}`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function isPointReservation(notice: AdminNoticeMessage) {
  return notice.kind === "reservation" && notice.paymentMethod === "points";
}

function isCard(notice: AdminNoticeMessage): notice is CardAdminNoticeMessage {
  return "paymentMethod" in notice && notice.paymentMethod === "card";
}

function passIssueFailed(notice: CardAdminNoticeMessage) {
  return notice.kind === "saju-chat" && notice.issueFailed;
}

function amountText(notice: Exclude<AdminNoticeMessage, { kind: "inquiry" }>) {
  const unit = isPointReservation(notice) ? "포인트" : "원";
  return `${amountFormat.format(notice.amount)}${unit}`;
}

function todoTitle(notice: AdminNoticeMessage) {
  if (isCard(notice)) {
    if (passIssueFailed(notice)) return "상담권 확인이 필요해요";
    if (notice.kind !== "reservation") return "카드 결제가 끝났어요";
    return "예약이 확정됐어요";
  }
  if (isPointReservation(notice)) return "예약이 확정됐어요";
  return notices[notice.kind].todoTitle;
}

const cardNextStep = {
  reservation: "상담 시간에 손님께 전화해 주세요.",
  shop: "관리자 화면에서 주문을 보고 발송을 준비해 주세요.",
  "saju-report": "결과지는 자동으로 만들어져요.",
  "saju-chat": "상담권은 자동으로 발급돼요.",
};

function todoSentence(notice: AdminNoticeMessage) {
  if (notice.kind === "inquiry") {
    return "관리자 화면에서 문의 내용을 보고 답변해 주세요. 답변을 저장하면 손님에게 알림 메일이 가요.";
  }
  if (isCard(notice)) {
    if (passIssueFailed(notice)) {
      return "카드 결제는 끝났지만 상담권이 발급되지 않았어요. 관리자 화면에서 확인해 주세요.";
    }
    return `카드로 결제해 입금 확인이 필요 없어요. ${cardNextStep[notice.kind]}`;
  }
  const amount = amountText(notice);
  if (notice.kind === "reservation") {
    if (isPointReservation(notice)) {
      return "포인트로 결제해 입금 확인이 필요 없어요. 상담 시간에 손님께 전화해 주세요.";
    }
    return `통장에서 ${amount} 입금을 확인한 뒤 ‘입금 확인 후 예약 확정’을 눌러 주세요.`;
  }
  if (notice.kind === "point-charge") {
    return `통장에서 ${amount} 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요. 포인트가 지급돼요.`;
  }
  if (notice.kind === "shop") {
    return `통장에서 ${amount} 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요.`;
  }
  if (notice.kind === "saju-report") {
    return `통장에서 ${amount} 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요. 결과지는 자동으로 만들어져요.`;
  }
  return `통장에서 ${amount} 입금을 확인한 뒤 ‘입금 확인하고 발급’을 눌러 주세요.`;
}

function previewText(notice: AdminNoticeMessage) {
  if (notice.kind === "inquiry") return "손님이 답변을 기다리고 있어요";
  const amount = amountText(notice);
  const title = todoTitle(notice);
  if (notice.kind === "reservation") {
    return `${koreanTime(notice.startsAt, weekdayDate)} · ${amount} ${title}`;
  }
  return `${amount} ${title}`;
}

function detailRow(label: string, value: string) {
  return `<tr>
<td style="width:80px;padding:10px 12px 10px 0;border-bottom:1px solid #E7E1EC;font-family:${fontFamily};font-size:14px;line-height:22px;color:#6B6175;vertical-align:top;">${escapeHtml(label)}</td>
<td style="padding:10px 0;border-bottom:1px solid #E7E1EC;font-family:${fontFamily};font-size:15px;line-height:22px;font-weight:700;color:#2A1F33;vertical-align:top;overflow-wrap:anywhere;">${escapeHtml(value)}</td>
</tr>`;
}

function heroBlock(notice: AdminNoticeMessage) {
  if (notice.kind === "inquiry") return "";
  if (notice.kind === "reservation") {
    const when = escapeHtml(koreanTime(notice.startsAt, weekdayDate));
    const line = escapeHtml(`${notice.counselorName} · ${notice.productName}`);
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:20px;">
<tr><td bgcolor="#F3EAF8" style="padding:18px 20px;border-radius:12px;background:#F3EAF8;font-family:${fontFamily};">
<p style="margin:0;font-size:13px;line-height:20px;font-weight:700;color:#6B6175;">상담 일시</p>
<p style="margin:2px 0 0;font-size:26px;line-height:36px;font-weight:800;color:#5E2F78;">${when}</p>
<p style="margin:4px 0 0;font-size:15px;line-height:22px;font-weight:600;color:#2A1F33;overflow-wrap:anywhere;">${line}</p>
</td></tr></table>
`;
  }
  const amount = escapeHtml(amountText(notice));
  const product = "productName" in notice ? escapeHtml(notice.productName) : "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:20px;">
<tr><td bgcolor="#F3EAF8" style="padding:18px 20px;border-radius:12px;background:#F3EAF8;font-family:${fontFamily};">
<p style="margin:0;font-size:13px;line-height:20px;font-weight:700;color:#6B6175;">${isCard(notice) ? "카드 결제 금액" : "입금 확인할 금액"}</p>
<p style="margin:2px 0 0;font-size:26px;line-height:36px;font-weight:800;color:#C2255C;">${amount}</p>${
    "productName" in notice
      ? `\n<p style="margin:4px 0 0;font-size:15px;line-height:22px;font-weight:600;color:#2A1F33;overflow-wrap:anywhere;">${product}</p>`
      : ""
  }
</td></tr></table>
`;
}

function renderHtml(notice: AdminNoticeMessage, url: string) {
  const copy = notices[notice.kind];
  const preview = escapeHtml(previewText(notice));
  const todo = escapeHtml(todoSentence(notice));
  const rows = [];
  if ("number" in notice) rows.push(detailRow(copy.numberLabel, notice.number));
  if (notice.kind === "reservation") {
    rows.push(
      detailRow(isCard(notice) ? "카드 결제 금액" : "금액", amountText(notice)),
    );
  }
  rows.push(detailRow("접수 시각", koreanTime(notice.receivedAt)));
  const inquiryBreak = notice.kind === "inquiry" ? "\n" : "";
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(copy.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#F7F3FA;">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#F7F3FA;">${preview}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;background:#F7F3FA;">
<tr><td align="center" style="padding:24px 12px;background:#F7F3FA;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:540px;background:#FFFFFF;border:1px solid #E7E1EC;border-radius:16px;">
<tr><td style="padding:24px;font-family:${fontFamily};color:#2A1F33;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;"><tr>
<td style="width:50px;padding:0 8px 0 0;vertical-align:middle;"><img src="${logoUrl}" width="42" height="32" alt="" style="display:block;width:42px;height:32px;border:0;"></td>
<td style="vertical-align:middle;font-family:${fontFamily};font-size:17px;line-height:24px;font-weight:800;"><span style="color:#7C429A;">쪽집게천사</span> <span style="color:#2A1F33;">운세통</span></td>
<td align="right" style="vertical-align:middle;font-family:${fontFamily};font-size:13px;line-height:20px;font-weight:600;color:#6B6175;white-space:nowrap;">관리자 알림</td>
</tr></table>
<p style="margin:24px 0 0;"><span style="display:inline-block;padding:4px 12px;border-radius:14px;background:#7C429A;font-family:${fontFamily};font-size:13px;line-height:20px;font-weight:700;color:#FFFFFF;">${escapeHtml(copy.chip)}</span></p>
<h1 style="margin:10px 0 0;font-family:${fontFamily};font-size:22px;line-height:32px;font-weight:800;color:#2A1F33;word-break:keep-all;">${escapeHtml(copy.heading)}</h1>
${inquiryBreak}${heroBlock(notice)}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:12px;">
<tr><td bgcolor="#FFF6CF" style="padding:16px 20px;border-radius:12px;background:#FFF6CF;font-family:${fontFamily};">
<p style="margin:0;font-size:16px;line-height:24px;font-weight:800;color:#2A1F33;">${escapeHtml(todoTitle(notice))}</p>
<p style="margin:4px 0 0;font-size:14px;line-height:22px;color:#2A1F33;word-break:keep-all;">${todo}</p>
</td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:12px;border-collapse:collapse;">
${rows.join("\n")}
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:24px;">
<tr><td align="center" bgcolor="#7C429A" style="border-radius:26px;background:#7C429A;">
<a href="${escapeHtml(url)}" style="display:block;padding:14px 20px;border-radius:26px;background:#7C429A;font-family:${fontFamily};font-size:16px;line-height:24px;font-weight:700;color:#FFFFFF;text-align:center;text-decoration:none;">${escapeHtml(copy.button)}</a>
</td></tr></table>
<p style="margin:20px 0 0;font-family:${fontFamily};font-size:13px;line-height:20px;color:#6B6175;word-break:keep-all;">손님 정보는 관리자 화면에서만 볼 수 있어요. 이 메일은 관리자에게 자동으로 보내는 알림이에요.</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

export function formatAdminNotice(notice: AdminNoticeMessage, origin: string) {
  const copy = notices[notice.kind];
  const amount = "amount" in notice ? amountText(notice) : null;
  const subjectDetail =
    notice.kind === "reservation"
      ? koreanTime(notice.startsAt, shortDate)
      : amount;
  const subject = [
    `[쪽집게천사] ${copy.subjectHeading}`,
    subjectDetail,
    "number" in notice ? notice.number : null,
    isCard(notice) ? "카드 결제 완료" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const lines: string[] = [];
  if (notice.kind === "reservation") {
    lines.push(`상담 일시: ${koreanTime(notice.startsAt)} (한국 시간)`);
  }
  lines.push(`종류: ${textLabels[notice.kind]}`);
  if ("number" in notice) lines.push(`${copy.numberLabel}: ${notice.number}`);
  if ("productName" in notice) lines.push(`상품: ${notice.productName}`);
  if (amount) {
    lines.push(
      `${isCard(notice) ? "카드 결제 금액" : "금액"}: ${amount}`,
      todoTitle(notice),
    );
  }
  if (notice.kind === "reservation") {
    lines.push(`상담사: ${notice.counselorName}`);
  }
  lines.push(`접수 시각: ${koreanTime(notice.receivedAt)} (한국 시간)`);
  lines.push(`지금 할 일: ${todoSentence(notice)}`);

  const url = new URL(copy.path, origin).href;
  return {
    subject,
    text: [...lines, `관리자 목록: ${url}`].join("\n"),
    html: renderHtml(notice, url),
  };
}
