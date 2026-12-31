import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const userId = "10000000-0000-4000-8000-000000000001";
const productId = "20000000-0000-4000-8000-000000000001";
const requestKey = "30000000-0000-4000-8000-000000000001";
const orderId = "40000000-0000-4000-8000-000000000001";
const receivedAt = "2026-12-30T15:05:00.000Z";
const startsAt = "2026-12-31T06:00:00.000Z";
const personal = {
  name: "가상손님이름",
  phone: "010-1111-7878",
  email: "customer@example.com",
  depositor: "가상입금자",
  postalCode: "99887",
  addressLine1: "가상배송주소",
  addressLine2: "가상상세주소",
  birthDate: "1998-07-26",
  title: "유출되면 안 되는 문의 제목",
  content: "유출되면 안 되는 문의 내용",
  question: "유출되면 안 되는 상담 질문",
  reservationNo: "R-20261221-9999",
};

const compiled = new Map();
function load(file, adapters = {}, env = {}, logger = {}) {
  if (!compiled.has(file)) {
    const source = readFileSync(
      new URL(`../${file}.ts`, import.meta.url),
      "utf8",
    );
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    });
    compiled.set(
      file,
      new Function("require", "exports", "process", "console", outputText),
    );
  }
  const exports = {};
  compiled.get(file)(
    (name) => {
      assert.ok(Object.hasOwn(adapters, name), `${file}: ${name}`);
      return adapters[name];
    },
    exports,
    { env },
    logger,
  );
  return exports;
}

function harness({
  recipients = "admin@example.com",
  failSave = false,
  failSchedule = false,
  sendStatus = () => 200,
  consult = false,
  reportRace = false,
} = {}) {
  const env = {
    ADMIN_NOTICE_EMAILS: recipients,
    RESEND_API_KEY: "fixture",
    KCP_ENV: "test",
  };
  const callbacks = [];
  const mail = [];
  const logs = [];
  const writes = [];
  const rpcNames = [];
  const generatedReports = [];
  const reportCallbacks = [];
  let detailReads = 0;
  let reportRow = null;
  let chatRow = null;
  let reservationSaved = false;
  let pointReservationRow = null;
  let chargeSaved = false;
  const logger = { error: (...args) => logs.push(args) };
  const { sendResendMail } = load("lib/email/send-resend", {
    "server-only": {},
  });
  const notice = load(
    "lib/email/notify-admin",
    {
      "server-only": {},
      "next/server": {
        after(callback) {
          if (failSchedule) throw Error(personal.email);
          callbacks.push(callback);
        },
      },
      "@/lib/site-origin": load("lib/site-origin"),
      "@/lib/supabase/admin": {
        createAdminClient() {
          assert.fail("기존 알림은 카드 결제 정보를 조회하지 않아야 해요.");
        },
      },
      "./admin-notice-message": load("lib/email/admin-notice-message"),
      "./send-resend": {
        sendResendMail: (outbound) =>
          sendResendMail(outbound, {
            env,
            async fetchImpl(url, request) {
              assert.equal(url, "https://api.resend.com/emails");
              const body = JSON.parse(request.body);
              const key = new Headers(request.headers).get("Idempotency-Key");
              mail.push({ ...body, key });
              return new Response(personal.content, {
                status: sendStatus(body.to[0]),
              });
            },
          }),
      },
    },
    env,
    logger,
  );

  const ok = (data) => ({ data, error: null });
  const error = (code = "42501") => ({
    data: null,
    error: { code, message: personal.content },
  });
  const db = {
    rpc(name, payload) {
      rpcNames.push(name);
      writes.push(payload);
      if (
        name === "create_point_reservation" ||
        name === "create_point_charge_order"
      ) {
        return {
          async single() {
            if (failSave) return error();
            if (name === "create_point_reservation") {
              const replayed = pointReservationRow !== null;
              pointReservationRow ??= {
                counselor_id: userId,
                counselors: { name: "가상 상담사", slug: "sample" },
                product_name: "전화 사주 30분",
                starts_at: startsAt,
                ends_at: "2026-12-31T06:30:00.000Z",
                price: 8000,
                status: "confirmed",
              };
              return ok({
                reservation_id: orderId,
                reservation_no: "R-20261231-0002",
                confirmed_at: receivedAt,
                replayed,
              });
            }
            const replayed = chargeSaved;
            chargeSaved = true;
            return ok({
              order_no: "P-20261231-0001",
              amount: 30000,
              bonus_points: 900,
              deposit_due_at: "2026-12-31T15:05:00.000Z",
              replayed,
            });
          },
        };
      }
      if (failSave) return error();
      if (name === "create_point_saju_order") {
        return ok([{ order_id: orderId, replayed: false }]);
      }
      if (name === "create_point_saju_chat_pass") {
        return ok([{ expires_at: "2027-01-30T15:05:00.000Z" }]);
      }
      return ok([
        {
          order_id: orderId,
          kcp_order_no: `s${orderId.replaceAll("-", "")}`,
          order_number: "O-20261231-0001",
          subtotal_amount: 61000,
          shipping_fee_amount: 0,
          total_amount: 61000,
          order_status: "pending_payment",
          replayed: rpcNames.length > 1,
        },
      ]);
    },
    from(table) {
      let payload;
      let columns;
      const filters = {};
      function result() {
        if (!payload) {
          if (table === "reservations" && filters.payment_method === "points")
            return ok(pointReservationRow);
          if (table === "reservations") return ok([]);
          if (table === "saju_products") {
            return ok({
              id: productId,
              slug: "love-marriage",
              name: "연애·결혼 사주",
              price: 39800,
            });
          }
          if (table === "saju_orders") return ok(reportRow);
          if (table === "saju_chat_orders") return ok(chatRow);
          if (table === "order_items") return ok({ product_name: "가상 부적" });
          if (table === "orders" && columns === "requires_shipping")
            return ok(null);
          assert.equal(table, "orders");
          assert.equal(
            columns,
            "created_at,order_items(product_name,quantity)",
          );
          assert.deepEqual(filters, { order_no: "O-20261231-0001" });
          detailReads++;
          return ok({
            ...personal,
            created_at: receivedAt,
            order_items: [
              {
                product_name: consult ? "타로 상담" : "가상 부적 <세트>",
                quantity: 2,
              },
            ],
          });
        }
        writes.push(payload);
        if (failSave) return error();
        if (table === "inquiries") {
          return ok({
            ...payload,
            inquiry_no: "I-20261231-0001",
            created_at: receivedAt,
          });
        }
        if (table === "reservations") {
          if (reservationSaved) return error("23P01");
          reservationSaved = true;
          return ok({
            ...payload,
            reservation_no: "R-20261231-0001",
            created_at: receivedAt,
          });
        }
        if (table === "saju_orders") {
          reportRow = {
            ...payload,
            id: payload.id ?? orderId,
            order_no: "A-20261231-0001",
            payment_status: "pending",
          };
          return reportRace ? error("23505") : ok(reportRow);
        }
        assert.equal(table, "saju_chat_orders");
        if (chatRow) return ok(null);
        chatRow = {
          ...payload,
          id: payload.id ?? orderId,
          deposit_due_at: receivedAt,
        };
        return ok(chatRow);
      }
      const query = {
        insert(row) {
          payload = row;
          return this;
        },
        upsert(row) {
          payload = row;
          return this;
        },
        select(value) {
          columns = value;
          return this;
        },
        eq(column, value) {
          filters[column] = value;
          return this;
        },
        gte() {
          return this;
        },
        order() {
          return this;
        },
        async maybeSingle() {
          const response = result();
          payload = undefined;
          return response;
        },
        async single() {
          return result();
        },
        then(resolve) {
          return Promise.resolve(result()).then(resolve);
        },
      };
      return query;
    },
  };
  const common = {
    "server-only": {},
    "node:crypto": { randomUUID },
    "@/lib/email/notify-admin": notice,
    "@/lib/payments/kcp-checkout-access": {
      setKcpCheckoutCookie: async () => {},
    },
    "@/lib/payments/bank-account": {
      readBankTransferAccount: () => ({ status: "confirmed" }),
    },
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: userId } },
            error: null,
          }),
          getClaims: async () => ({
            data: { claims: { sub: userId } },
            error: null,
          }),
        },
      }),
    },
  };
  const pointAdapters = {
    ...common,
    "@/lib/points/feature": { isPointsEnabled: () => true },
    "@/lib/points/member": {},
    "@/lib/member-auth/session": {
      getConfirmedUser: async () => ({ status: "ok", id: userId }),
    },
  };
  const bookingAdapters = {
    ...common,
    "@/lib/booking-config": { bookingConfig: { maxPendingPerContact: 3 } },
    "@/lib/phone-consult-offer": {},
    "@/lib/booking-time": {
      koreanDate: () => "2026-12-31",
      calculateSlots: () => [{ startsAt, available: true }],
    },
    "./abuse-guard": {
      isHoneypotTripped: () => false,
      isSubmitTooFast: () => false,
      pendingWindowStart: () => receivedAt,
    },
    "./availability": {
      getBookingProduct: async () => ({
        counselor: { id: userId, name: "가상 상담사" },
        product: {
          id: productId,
          name: "전화 사주 30분",
          minutes: 30,
          price: 30000,
        },
      }),
      getAvailableSlots: async () => [{ startsAt, available: true }],
    },
    "./expire-reservations": { releaseExpiredDepositHolds: async () => {} },
    "./validation": {
      validateReservation: () => ({
        errors: {},
        values: { ...personal, productId, startsAt, counselorSlug: "sample" },
      }),
    },
    "./rules": { duplicateMessage: "예약이 이미 있어요." },
    "./deposit-expiry": { pendingWindowStart: () => receivedAt },
  };
  const booking = load(
    "lib/reservations/actions",
    bookingAdapters,
    env,
    logger,
  );
  const cardBooking = load(
    "lib/reservations/kcp-reservation",
    bookingAdapters,
    env,
    logger,
  );
  const pointBooking = load("lib/reservations/point-reservation", {
    ...bookingAdapters,
    ...pointAdapters,
    "./availability": {
      ...bookingAdapters["./availability"],
      uuidPattern: /^[0-9a-f-]{36}$/,
      async getBookingProduct() {
        const context =
          await bookingAdapters["./availability"].getBookingProduct();
        return { ...context, product: { ...context.product, price: 8000 } };
      },
    },
    "@/lib/email/notify-reservation": {
      async notifyReservationConfirmed() {
        return "sent";
      },
    },
  });
  const charge = load("lib/points/charge-actions", {
    ...pointAdapters,
    "@/lib/points/charge": load("lib/points/charge", pointAdapters, {
      POINT_CHARGE_ENABLED: "1",
    }),
    "@/lib/ai-saju/order-rules": {
      parseSajuDepositorName: () => ({ ok: true, value: personal.depositor }),
    },
  });
  const shopAdapters = {
    ...common,
    "@/lib/order-config": { orderConfig: { shippingFee: 0 } },
    "@/lib/products/rules": {
      uuid: (value) => [orderId, userId].includes(value),
      productShippingMode: () => (consult ? "no-shipping" : "shipping"),
    },
    "@/lib/supabase/public": {
      createPublicClient: () => ({
        from: () => ({
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async in() {
            return ok([{ requires_shipping: !consult, is_sold_out: false }]);
          },
        }),
      }),
    },
    "./rules": {
      isOrderNumber: (value) => /^O-\d{8}-\d{4}$/.test(value),
      parseOrderForm: () => ({
        values: {
          ...personal,
          requestKey,
          lines: [{ productId, quantity: 2 }],
        },
      }),
      parseOrderAddress: () => personal,
      parseOrderConsult: async () => ({
        values: {
          ...personal,
          calendar: "solar",
          birthTime: null,
          gender: "female",
        },
      }),
    },
  };
  const shop = load("lib/orders/actions", shopAdapters, env, logger);
  const cardShop = load("lib/orders/kcp-order", shopAdapters, env, logger);
  const reportAdapters = {
    ...common,
    "next/dist/server/app-render/action-async-storage.external": {},
    "./order-data": {
      PAYMENT_METHOD_DEFAULT: "bank_transfer",
      targetYearFor: () => null,
      depositDueAtFrom: () => receivedAt,
    },
    "./order-rules": {
      parseSajuDepositorName: () => ({ ok: true, value: personal.depositor }),
      parseSajuOrderForm: () => ({
        ok: true,
        value: {
          productSlug: "love-marriage",
          customerName: personal.name,
          customerPhone: personal.phone,
          birthInput: { date: personal.birthDate },
          chart: { version: "fixture" },
        },
      }),
    },
    "./start-products": {
      isSajuStartProductSlug: () => true,
      SAJU_START_CHARACTERS: { "love-marriage": "test" },
    },
  };
  const report = load("lib/ai-saju/order-actions", reportAdapters, env, logger);
  const pointReport = load("lib/ai-saju/point-order-actions", {
    ...reportAdapters,
    ...pointAdapters,
    "next/server": { after: (callback) => reportCallbacks.push(callback) },
    "./feature": { isAiSajuEnabled: () => true },
    "./report": { generateSajuReport: async (id) => generatedReports.push(id) },
    "./report-view": { getSajuSessionUserId: async () => userId },
  });
  const chat = load(
    "lib/ai-saju/chat/pass-order-actions",
    {
      ...common,
      "@/lib/ai-saju/feature": { isAiSajuChatEnabled: () => true },
      "./character-key": { isSajuChatCharacterKey: () => true },
    },
    env,
    logger,
  );
  const pointChat = load("lib/ai-saju/chat/point-pass-actions", {
    ...pointAdapters,
    "next/cache": { revalidatePath() {} },
    "@/lib/ai-saju/feature": { isAiSajuChatEnabled: () => true },
    "./pass-history": {},
  });
  const inquiry = load("lib/inquiries/actions", {
    ...common,
    "@/lib/lookup-limit": {},
    "./validation": {
      createFailure: "문의 접수 실패",
      validateInquiry: () => ({
        errors: {},
        values: { category: "reservation_payment", ...personal },
      }),
    },
  });
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...personal,
    requestKey,
    displayedPrice: "30000",
    expectedAmount: "39800",
    shippingMode: consult ? "no-shipping" : "shipping",
  }))
    form.set(key, value);
  const pointForm = new FormData();
  pointForm.set("reservationId", orderId);
  pointForm.set("displayedPrice", "8000");

  return {
    callbacks,
    mail,
    logs,
    writes,
    rpcNames,
    generatedReports,
    get detailReads() {
      return detailReads;
    },
    reserve: () => booking.createReservation({}, form),
    pointReserve: () => pointBooking.createPointReservation(pointForm),
    charge: () =>
      charge.createPointChargeOrder({
        requestKey,
        amount: 30000,
        expectedBonusPoints: 900,
        depositorName: personal.depositor,
      }),
    order: () => shop.createOrder({}, form),
    cardReserve: () => cardBooking.createKcpReservation(form),
    cardOrder: () => cardShop.createShopKcpOrder(form),
    report: (method) => report.createSajuOrder(null, form, method),
    pointReport: () => pointReport.createSajuPointOrder(form),
    chat: () =>
      chat.createSajuChatBankPassOrder(requestKey, personal.depositor, "test"),
    cardChat: () => chat.createSajuChatKcpPassOrder(requestKey),
    pointChat: () => pointChat.createSajuChatPointPass(requestKey),
    inquiry: () => inquiry.createInquiry(form),
    drain: () => Promise.all(callbacks.splice(0).map((callback) => callback())),
    drainReports: () =>
      Promise.all(reportCallbacks.splice(0).map((callback) => callback())),
  };
}

const cases = [
  [
    "reserve",
    "새 예약 · 12월 31일 15:00 · R-20261231-0001",
    "/admin/reservations",
    "예약번호: R-20261231-0001",
    "전화 사주 30분",
    "30,000원",
    "12월 31일 (목) 15:00",
    "통장에서 30,000원 입금을 확인한 뒤 ‘입금 확인 후 예약 확정’을 눌러 주세요.",
    "예약 확인하기",
    "12월 31일 (목) 15:00 · 30,000원 입금 확인이 필요해요",
  ],
  [
    "pointReserve",
    "새 예약 · 12월 31일 15:00 · R-20261231-0002",
    "/admin/reservations",
    "예약번호: R-20261231-0002",
    "전화 사주 30분",
    "8,000포인트",
    "12월 31일 (목) 15:00",
    "포인트로 결제해 입금 확인이 필요 없어요. 상담 시간에 손님께 전화해 주세요.",
    "예약 확인하기",
    "12월 31일 (목) 15:00 · 8,000포인트 예약이 확정됐어요",
  ],
  [
    "charge",
    "새 포인트 충전 · 30,000원 · P-20261231-0001",
    "/admin/point-charges",
    "주문번호: P-20261231-0001",
    null,
    "30,000원",
    "입금 확인할 금액",
    "통장에서 30,000원 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요. 포인트가 지급돼요.",
    "충전 확인하기",
    "30,000원 입금 확인이 필요해요",
  ],
  [
    "order",
    "새 천사샵 주문 · 61,000원 · O-20261231-0001",
    "/admin/orders",
    "주문번호: O-20261231-0001",
    "가상 부적 <세트> × 2",
    "61,000원",
    "61,000원",
    "통장에서 61,000원 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요.",
    "주문 확인하기",
    "61,000원 입금 확인이 필요해요",
  ],
  [
    "report",
    "새 AI 사주 결과지 주문 · 39,800원 · A-20261231-0001",
    "/admin/saju-orders",
    "주문번호: A-20261231-0001",
    "연애·결혼 사주",
    "39,800원",
    "39,800원",
    "통장에서 39,800원 입금을 확인한 뒤 ‘입금 확인’을 눌러 주세요. 결과지는 자동으로 만들어져요.",
    "주문 확인하기",
    "39,800원 입금 확인이 필요해요",
  ],
  [
    "chat",
    "새 AI 대화 상담권 주문 · 9,900원",
    "/admin/saju-chat",
    null,
    "AI 사주 대화 상담권",
    "9,900원",
    "9,900원",
    "통장에서 9,900원 입금을 확인한 뒤 ‘입금 확인하고 발급’을 눌러 주세요.",
    "주문 확인하기",
    "9,900원 입금 확인이 필요해요",
  ],
  [
    "inquiry",
    "새 문의 · I-20261231-0001",
    "/admin/support/inquiries",
    "문의번호: I-20261231-0001",
    null,
    null,
    "새 문의가 들어왔어요",
    "관리자 화면에서 문의 내용을 보고 답변해 주세요. 답변을 저장하면 손님에게 알림 메일이 가요.",
    "문의 답변하기",
    "손님이 답변을 기다리고 있어요",
  ],
];

function accepted(result) {
  return Boolean(result.ok ?? result.success ?? result.status === "created");
}

function assertNoPersonalData(mail, logs) {
  const contents = JSON.stringify([
    mail.map(({ subject, text, html, key }) => ({ subject, text, html, key })),
    logs,
  ]);
  for (const value of [
    ...Object.values(personal),
    "admin@example.com",
    orderId,
    userId,
    requestKey,
  ]) {
    assert.ok(
      !contents.includes(value),
      `알림에 들어가면 안 되는 값: ${value}`,
    );
  }
}

for (const [
  action,
  title,
  path,
  number,
  product,
  amount,
  hero,
  todo,
  button,
  preview,
] of cases) {
  test(`${title}: 저장 성공 응답 후 허용된 필드만 한 번 발송`, async () => {
    const fixture = harness();
    assert.ok(accepted(await fixture[action]()));
    assert.equal(fixture.callbacks.length, 1);
    assert.equal(fixture.mail.length, 0);
    assert.equal(fixture.detailReads, 0);
    await fixture.drain();
    assert.equal(fixture.mail.length, 1);
    const [sent] = fixture.mail;
    assert.deepEqual(sent.to, ["admin@example.com"]);
    assert.equal(sent.subject, `[쪽집게천사] ${title}`);
    assert.ok(sent.text.includes(`관리자 목록: https://angelsaju.com${path}`));
    assert.ok(sent.html.includes(`href="https://angelsaju.com${path}"`));
    assert.ok(sent.html.includes(`>${button}</a>`));
    assert.ok(sent.html.includes(hero));
    assert.ok(sent.html.includes(todo));
    assert.ok(sent.html.includes(preview));
    assert.ok(sent.text.includes(`지금 할 일: ${todo}`));
    assert.ok(sent.text.includes("종류: "));
    assert.match(sent.text, /접수 시각: .* \(한국 시간\)/);
    if (number) assert.ok(sent.text.includes(number));
    else assert.doesNotMatch(sent.text, /주문번호:/);
    if (product) assert.ok(sent.text.includes(`상품: ${product}`));
    else assert.doesNotMatch(sent.text, /상품: /);
    if (amount) {
      assert.ok(sent.text.includes(`금액: ${amount}`));
      assert.ok(sent.html.includes(amount));
      if (action === "pointReserve") {
        assert.match(sent.text, /예약이 확정됐어요/);
        assert.match(
          sent.html,
          /bgcolor="#FFF6CF"[\s\S]*>예약이 확정됐어요<\/p>/,
        );
        assert.doesNotMatch(sent.text, /입금 확인이 필요해요/);
      } else {
        assert.ok(sent.text.includes("입금 확인이 필요해요"));
      }
    } else assert.doesNotMatch(sent.text, /금액:|입금 확인이 필요해요/);
    if (action === "reserve" || action === "pointReserve") {
      assert.ok(sent.text.startsWith("상담 일시: 2026년 12월 31일 15:00"));
      assert.ok(sent.text.includes("상담사: 가상 상담사"));
      assert.ok(sent.html.includes("가상 상담사 · 전화 사주 30분"));
    }
    if (action === "charge") assert.match(sent.text, /종류: 포인트 충전/);
    if (action === "order") {
      assert.equal(sent.key, "admin-notice/shop/O-20261231-0001/1");
      assert.ok(sent.html.includes("가상 부적 &lt;세트&gt;"));
    } else assert.equal(sent.key, null);
    if (
      ["reserve", "pointReserve", "charge", "order", "inquiry"].includes(action)
    ) {
      assert.ok(sent.text.includes("접수 시각: 2026년 12월 31일 00:05"));
    }
    assert.equal(sent.html.includes("<style"), false);
    assert.equal(sent.html.includes("display:flex"), false);
    assert.equal(sent.html.includes("position:"), false);
    assert.deepEqual(fixture.logs, []);
    assertNoPersonalData(fixture.mail, fixture.logs);
  });

  test(`${title}: 저장 실패에는 발송 예약 없음`, async () => {
    const fixture = harness({ failSave: true });
    assert.equal(accepted(await fixture[action]()), false);
    assert.equal(fixture.callbacks.length, 0);
    assertNoPersonalData(fixture.mail, fixture.logs);
  });
}

test("재요청과 예약 충돌은 관리자 알림을 추가하지 않는다", async () => {
  for (const action of [
    "order",
    "report",
    "chat",
    "reserve",
    "pointReserve",
    "charge",
  ]) {
    const fixture = harness();
    assert.ok(accepted(await fixture[action]()));
    assert.equal(
      accepted(await fixture[action]()),
      action !== "reserve",
      action,
    );
    assert.equal(fixture.callbacks.length, 1);
    await fixture.drain();
    assert.equal(fixture.mail.length, 1);
  }
  const race = harness({ reportRace: true });
  assert.ok(accepted(await race.report()));
  assert.equal(race.callbacks.length, 0);
});

test("포인트 결과지와 상담권은 결제가 성공해도 관리자 알림을 보내지 않는다", async () => {
  const fixture = harness();
  assert.ok(accepted(await fixture.pointReport()));
  assert.ok(accepted(await fixture.pointChat()));
  await fixture.drainReports();
  assert.deepEqual(fixture.generatedReports, [orderId]);
  assert.equal(fixture.callbacks.length, 0);
  assert.equal(fixture.mail.length, 0);
});

test("포인트 예약과 충전은 응답 뒤 메일 실패에도 저장 결과를 유지한다", async () => {
  for (const [action, kind] of [
    ["pointReserve", "reservation"],
    ["charge", "point-charge"],
  ]) {
    const fixture = harness({ sendStatus: () => 500 });
    const created = await fixture[action]();
    assert.ok(accepted(created));
    assert.equal(fixture.mail.length, 0);
    await fixture.drain();
    assert.deepEqual(fixture.logs, [
      [`admin-notice:${kind}`, "request_failed"],
    ]);
    assert.deepEqual(await fixture[action](), created);
    assert.equal(fixture.callbacks.length, 0);
    assertNoPersonalData(fixture.mail, fixture.logs);
  }
});

test("배송 없는 타로 상담 상품도 저장된 상품명만 보내고 질문과 생년월일은 제외한다", async () => {
  const fixture = harness({ consult: true });
  assert.ok(accepted(await fixture.order()));
  assert.deepEqual(fixture.rpcNames, ["create_shop_consult_order"]);
  assert.equal(fixture.writes[0].p_question, personal.question);
  assert.equal(fixture.writes[0].p_birth_date, personal.birthDate);
  await fixture.drain();
  assert.equal(fixture.mail.length, 1);
  assert.ok(fixture.mail[0].text.includes("타로 상담 × 2"));
  assertNoPersonalData(fixture.mail, fixture.logs);
});

test("전화 예약·천사샵·결과지·상담권 KCP 대기 건은 발송하지 않는다", async () => {
  const fixture = harness();
  assert.ok(accepted(await fixture.cardReserve()));
  assert.ok(accepted(await fixture.cardOrder()));
  assert.ok(accepted(await fixture.report("kcp_test")));
  assert.ok(accepted(await fixture.cardChat()));
  assert.deepEqual(
    fixture.writes.map((row) => row.payment_method ?? row.p_payment_method),
    Array(4).fill("kcp_test"),
  );
  assert.deepEqual(fixture.rpcNames, ["create_shop_kcp_order"]);
  assert.equal(fixture.callbacks.length, 0);
});

test("수신자가 비었거나 모두 잘못되면 저장만 한다", async () => {
  for (const recipients of [
    "",
    " , 잘못된주소, dot..gap@example.com, a@-example.com",
  ]) {
    const fixture = harness({ recipients });
    assert.ok(accepted(await fixture.order()));
    assert.equal(fixture.callbacks.length, 0);
    assert.equal(fixture.detailReads, 0);
  }
});

test("수신자별 헤더는 안정적으로 다르고 한 명의 응답 실패나 예외가 나머지 발송을 막지 않는다", async () => {
  const recipients = [
    "third@example.com",
    "admin@EXAMPLE.COM",
    "bad",
    "second@example.com",
    "admin@example.com",
  ];
  for (const list of [recipients, [...recipients].reverse()]) {
    const fixture = harness({
      recipients: list.join(", "),
      sendStatus(to) {
        if (to === "admin@example.com") return 500;
        if (to === "second@example.com") throw Error(personal.email);
        return 200;
      },
    });
    assert.ok(accepted(await fixture.order()));
    await fixture.drain();
    assert.deepEqual(
      fixture.mail.map(({ to, key }) => [to, key]),
      [
        [["admin@example.com"], "admin-notice/shop/O-20261231-0001/1"],
        [["second@example.com"], "admin-notice/shop/O-20261231-0001/2"],
        [["third@example.com"], "admin-notice/shop/O-20261231-0001/3"],
      ],
    );
    assert.deepEqual(fixture.logs, [
      ["admin-notice:shop", "request_failed"],
      ["admin-notice:shop", "request_failed"],
    ]);
    assertNoPersonalData(fixture.mail, fixture.logs);
  }
});

test("카드 알림 5종에 결제 금액과 상품별 할 일을 표시한다", () => {
  const { formatAdminNotice } = load("lib/email/admin-notice-message");
  const messages = [
    {
      kind: "reservation",
      number: "R-20261231-0001",
      counselorName: "가상 상담사",
      startsAt,
      title: "예약이 확정됐어요",
      sentence:
        "카드로 결제해 입금 확인이 필요 없어요. 상담 시간에 손님께 전화해 주세요.",
    },
    {
      kind: "shop",
      number: "O-20261231-0001",
      title: "카드 결제가 끝났어요",
      sentence:
        "카드로 결제해 입금 확인이 필요 없어요. 관리자 화면에서 주문을 보고 발송을 준비해 주세요.",
    },
    {
      kind: "saju-report",
      number: "A-20261231-0001",
      title: "카드 결제가 끝났어요",
      sentence:
        "카드로 결제해 입금 확인이 필요 없어요. 결과지는 자동으로 만들어져요.",
    },
    {
      kind: "saju-chat",
      number: orderId,
      issueFailed: false,
      title: "카드 결제가 끝났어요",
      sentence:
        "카드로 결제해 입금 확인이 필요 없어요. 상담권은 자동으로 발급돼요.",
    },
    {
      kind: "saju-chat",
      number: orderId,
      issueFailed: true,
      title: "상담권 확인이 필요해요",
      sentence:
        "카드 결제는 끝났지만 상담권이 발급되지 않았어요. 관리자 화면에서 확인해 주세요.",
    },
  ];
  for (const { title, sentence, ...notice } of messages) {
    const mail = formatAdminNotice(
      {
        ...notice,
        paymentMethod: "card",
        productName: "가상 상품",
        amount: 24000,
        receivedAt,
      },
      "https://example.test",
    );
    assert.ok(mail.subject.endsWith(` · ${notice.number} · 카드 결제 완료`));
    if (notice.kind === "reservation") {
      assert.match(mail.html, />금액<\/td>\s*<td[^>]*>24,000원<\/td>/);
      assert.doesNotMatch(mail.html, /카드 결제 금액/);
    } else {
      assert.ok(mail.html.includes("카드 결제 금액"));
    }
    assert.ok(mail.text.includes("카드 결제 금액: 24,000원"));
    assert.ok(!mail.html.includes("입금 확인할 금액"));
    for (const body of [mail.html, mail.text]) {
      assert.ok(body.includes(title));
      assert.ok(body.includes(sentence));
      assert.ok(body.includes(notice.number));
      assert.ok(body.includes("24,000원"));
    }
    if (notice.kind === "saju-chat") {
      assert.ok(mail.text.includes(`주문번호: ${notice.number}`));
    }
  }
});

test("바깥에서 온 값은 HTML에서 큰따옴표까지 이스케이프한다", () => {
  const { formatAdminNotice } = load("lib/email/admin-notice-message");
  const mail = formatAdminNotice(
    {
      kind: "reservation",
      number: 'R-20261231-"0001"',
      counselorName: '가상 "상담사"',
      startsAt,
      productName: '전화 사주 "30분" <세트>',
      amount: 30000,
      receivedAt,
    },
    "https://angelsaju.com",
  );
  assert.ok(mail.html.includes("가상 &quot;상담사&quot;"));
  assert.ok(mail.html.includes("전화 사주 &quot;30분&quot; &lt;세트&gt;"));
  assert.ok(mail.html.includes("R-20261231-&quot;0001&quot;"));
  assert.equal(mail.html.includes('가상 "상담사"'), false);
  assert.equal(mail.html.includes("<세트>"), false);
  assert.ok(mail.text.includes('상담사: 가상 "상담사"'));
  assertNoPersonalData(
    [{ subject: mail.subject, text: mail.text, html: mail.html, key: null }],
    [],
  );
});

test("응답 후 작업 등록에서 예외가 발생해도 저장 성공을 반환한다", async () => {
  const fixture = harness({ failSchedule: true });
  assert.ok(accepted(await fixture.inquiry()));
  assert.equal(fixture.mail.length, 0);
  assert.deepEqual(fixture.logs, [["admin-notice:inquiry", "schedule_failed"]]);
  assertNoPersonalData(fixture.mail, fixture.logs);
});
