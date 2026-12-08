import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function read(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

function loadTree(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name === "react") return { cache: (fn) => fn };
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const offerModule = loadTree("../lib/phone-consult-offer.ts");
const { bookingDates, calculateSlots } = loadTree("../lib/booking-time.ts");
const guard = loadTree("../lib/reservations/abuse-guard.ts");
const {
  phoneConsultCounselorIds,
  phoneConsultOffer,
  phoneConsultPriceView,
  phoneConsultTimeNote,
  tarotOpeningLabel,
  won,
} = offerModule;

const cheongnam = phoneConsultCounselorIds.cheongnam;
const gayeon = phoneConsultCounselorIds.gayeon;
const otherCounselor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const products = [
  {
    id: "b2092d04-01e2-417a-b784-95c384d1f0db",
    counselorId: cheongnam,
    name: "1인사주",
    minutes: 30,
    salePrice: 24000,
    currentPrice: 30000,
  },
  {
    id: "7e95f203-d01f-4346-8707-d54552a4dcf7",
    counselorId: cheongnam,
    name: "사주궁합",
    minutes: 30,
    salePrice: 56000,
    currentPrice: 70000,
  },
  {
    id: "855369dc-9261-4a3e-9808-936c10ea5a53",
    counselorId: cheongnam,
    name: "타로 1셔플",
    minutes: 30,
    salePrice: 8000,
    currentPrice: 5000,
  },
  {
    id: "bb00ac96-dca3-42d7-9704-e4809ed80851",
    counselorId: gayeon,
    name: "1인사주",
    minutes: 30,
    salePrice: 24000,
    currentPrice: 30000,
  },
  {
    id: "1a888aa3-d15b-4f99-903f-359a66816832",
    counselorId: gayeon,
    name: "사주궁합",
    minutes: 30,
    salePrice: 56000,
    currentPrice: 70000,
  },
  {
    id: "291180c0-973a-499b-9cc8-a27bc1eaf6b7",
    counselorId: gayeon,
    name: "타로 1셔플",
    minutes: 30,
    salePrice: 8000,
    currentPrice: 5000,
  },
];

test("할인 안내는 저장된 판매가와 같을 때만 20%로 붙는다", () => {
  for (const counselorId of [cheongnam, gayeon]) {
    const personal = phoneConsultOffer(counselorId, {
      name: "1인사주",
      price: 24000,
    });
    assert.equal(personal?.kind, "percent");
    assert.equal(personal.listPrice, 30000);
    assert.equal(personal.salePrice, 24000);
    assert.equal(personal.percent, 20);
    assert.equal((personal.listPrice * (100 - personal.percent)) / 100, 24000);
    const match = phoneConsultOffer(counselorId, {
      name: "사주궁합",
      price: 56000,
    });
    assert.equal(match?.kind, "percent");
    assert.equal(match.listPrice, 70000);
    assert.equal(match.salePrice, 56000);
    assert.equal(match.percent, 20);
    assert.equal((match.listPrice * (100 - match.percent)) / 100, 56000);
    assert.equal(
      phoneConsultOffer(counselorId, { name: "1인사주", price: 30000 }),
      null,
    );
    assert.equal(
      phoneConsultOffer(counselorId, { name: "사주궁합", price: 70000 }),
      null,
    );
  }
  assert.equal(
    phoneConsultOffer(otherCounselor, { name: "1인사주", price: 24000 }),
    null,
  );
  assert.equal(
    phoneConsultOffer(cheongnam, { name: "1인 사주", price: 24000 }),
    null,
  );
});

test("타로 1셔플은 오픈가 문구만 보여주고 기존 5,000원 인하로 보이지 않는다", () => {
  for (const counselorId of [cheongnam, gayeon]) {
    const opening = phoneConsultOffer(counselorId, {
      name: "타로 1셔플",
      price: 8000,
    });
    assert.equal(opening?.kind, "opening");
    assert.equal(opening.label, "예정 정상가 10,000원 · 오픈가 8,000원");
    assert.equal(opening.label, tarotOpeningLabel);
    assert.equal(opening.plannedPrice, 10000);
    assert.equal(opening.openingPrice, 8000);
    assert.equal(JSON.stringify(opening).includes("5000"), false);
    assert.equal(JSON.stringify(opening).includes("5,000"), false);
    const current = phoneConsultPriceView(counselorId, {
      name: "타로 1셔플",
      price: 5000,
    });
    assert.equal(current.offer, null);
    assert.equal(current.payable, 5000);
    assert.equal(current.payableLabel, "5,000원");
    assert.equal(JSON.stringify(current).includes(tarotOpeningLabel), false);
  }
  assert.equal(read("../lib/phone-consult-offer.ts").includes("5000"), false);
  assert.equal(read("../lib/phone-consult-offer.ts").includes("5,000"), false);
});

test("예약 요약 금액은 저장된 판매가와 같다", () => {
  const sale = phoneConsultPriceView(cheongnam, {
    name: "1인사주",
    price: 24000,
  });
  assert.equal(sale.payable, 24000);
  assert.equal(sale.payableLabel, "24,000원");
  assert.equal(sale.offer.salePrice, sale.payable);
  const opening = phoneConsultPriceView(gayeon, {
    name: "타로 1셔플",
    price: 8000,
  });
  assert.equal(opening.payable, 8000);
  assert.equal(opening.payableLabel, "8,000원");
  assert.equal(opening.offer.openingPrice, opening.payable);
  assert.equal(opening.offer.label, tarotOpeningLabel);
  const unchanged = phoneConsultPriceView(cheongnam, {
    name: "1인사주",
    price: 30000,
  });
  assert.equal(unchanged.offer, null);
  assert.equal(unchanged.payableLabel, won(30000));
});

const catalog = new Map(
  products.map((product) => [
    product.id,
    { ...product, price: product.salePrice },
  ]),
);
const inserts = [];

function eqValue(query, column) {
  return query.filters.find(
    (filter) => filter.op === "eq" && filter.column === column,
  )?.value;
}

function answer(query) {
  if (query.table === "counselors") {
    const slug = eqValue(query, "slug");
    const row = [...catalog.values()].find(
      (product) => product.counselorId === slug,
    );
    return {
      data: row ? { id: row.counselorId, name: "상담사" } : null,
      error: null,
    };
  }
  if (query.table === "consult_products") {
    const row = catalog.get(eqValue(query, "id"));
    const counselorId = eqValue(query, "counselor_id");
    if (!row || row.counselorId !== counselorId)
      return { data: null, error: null };
    return {
      data: {
        id: row.id,
        name: row.name,
        minutes: row.minutes,
        price: row.price,
      },
      error: null,
    };
  }
  if (query.table === "reservations" && query.insert) {
    inserts.push(structuredClone(query.insert));
    return {
      data: {
        reservation_no: "R-LOCAL-0001",
        product_name: query.insert.product_name,
        starts_at: query.insert.starts_at,
        ends_at: query.insert.ends_at,
        price: query.insert.price,
      },
      error: null,
    };
  }
  if (query.table === "reservations") return { data: [], error: null };
  return { data: null, error: { code: "XX000", message: query.table } };
}

function createAdminClient() {
  return {
    from(table) {
      const query = { table, filters: [], insert: null };
      const api = {
        select() {
          return api;
        },
        insert(payload) {
          query.insert = payload;
          return api;
        },
        update() {
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        in() {
          return api;
        },
        lt() {
          return api;
        },
        gt() {
          return api;
        },
        gte() {
          return api;
        },
        maybeSingle() {
          return Promise.resolve(answer(query));
        },
        single() {
          return Promise.resolve(answer(query));
        },
        then(resolve, reject) {
          return Promise.resolve(answer(query)).then(resolve, reject);
        },
      };
      return api;
    },
  };
}

const { createReservation } = loadTree("../lib/reservations/actions.ts", {
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/server": {
    async createClient() {
      return {
        auth: {
          async getClaims() {
            return {
              data: null,
              error: { name: "AuthSessionMissingError" },
            };
          },
        },
      };
    },
  },
});

const start = bookingDates(new Date())
  .slice(1)
  .flatMap((date) => calculateSlots(date, 30, []))
  .find((slot) => slot.available)?.startsAt;
assert.ok(start, "예약 모형에 쓸 빈 시간이 있어야 한다");

function form(product, displayedPrice) {
  const shown =
    displayedPrice === undefined
      ? catalog.get(product.id).price
      : displayedPrice;
  const values = {
    counselorSlug: product.counselorId,
    productId: product.id,
    displayedPrice: String(shown),
    startsAt: start,
    paymentMethod: "bank_transfer",
    name: "테스트",
    phone: "010-1234-5678",
    email: "guest@example.invalid",
    depositor: "테스트",
    refundConsent: "on",
    privacyConsent: "on",
    [guard.openedAtField]: String(Date.now() - 10_000),
    [guard.honeypotField]: "",
  };
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function reserve(product, displayedPrice) {
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args);
  try {
    const result = await createReservation({}, form(product, displayedPrice));
    assert.deepEqual(logged, []);
    return result;
  } finally {
    console.error = original;
  }
}

test("로컬 모형은 요약 금액과 같은 금액을 예약으로 제출한다", async () => {
  inserts.length = 0;
  for (const product of products) {
    catalog.set(product.id, { ...product, price: product.salePrice });
    const view = phoneConsultPriceView(product.counselorId, {
      name: product.name,
      price: product.salePrice,
    });
    const result = await reserve(product, view.payable);
    const saved = inserts.at(-1);
    assert.equal(result.success?.price, view.payable);
    assert.equal(saved.price, view.payable);
    assert.equal(saved.product_name, product.name);
    assert.equal(saved.minutes, 30);
    assert.equal(
      Date.parse(saved.ends_at) - Date.parse(saved.starts_at),
      30 * 60 * 1000,
    );
    if (product.name === "타로 1셔플") {
      assert.equal(view.offer.label, tarotOpeningLabel);
      assert.equal(saved.price, 8000);
    } else {
      assert.equal(view.offer.salePrice, saved.price);
    }
  }
});

test("저장된 금액이 할인 금액과 다르면 안내 없이 그 금액을 제출한다", async () => {
  inserts.length = 0;
  for (const product of products) {
    catalog.set(product.id, { ...product, price: product.currentPrice });
    const view = phoneConsultPriceView(product.counselorId, {
      name: product.name,
      price: product.currentPrice,
    });
    assert.equal(view.offer, null);
    const result = await reserve(product, view.payable);
    assert.equal(result.success?.price, product.currentPrice);
    assert.equal(inserts.at(-1).price, product.currentPrice);
    assert.notEqual(inserts.at(-1).price, product.salePrice);
  }
});

test("할인 가격은 일반 span의 aria-label 대신 읽히는 문구로 알린다", () => {
  const source = read("../components/counselor/product-price.tsx");
  assert.equal(source.includes("aria-label="), false);
  assert.equal(source.includes("aria-label={"), false);
  assert.match(source, /className="sr-only"/);
  assert.match(
    source,
    /할인율 \$\{offer\.percent\}%, 할인가 \$\{won\(offer\.salePrice\)\}, 정가 \$\{won\(offer\.listPrice\)\}/,
  );
  assert.match(source, /aria-hidden="true"/);
  assert.match(source, /line-through/);
  assert.match(source, /text-price font-extrabold text-pink/);
  assert.match(source, /\{offer\.percent\}%/);
});

test("열어 둔 5,000원이 판매가 8,000원과 다르면 저장하지 않고 확인 뒤 한 번 저장한다", async () => {
  inserts.length = 0;
  const product = products.find(
    (item) => item.counselorId === cheongnam && item.name === "타로 1셔플",
  );
  catalog.set(product.id, { ...product, price: 5000 });
  const opened = phoneConsultPriceView(product.counselorId, {
    name: product.name,
    price: 5000,
  });
  assert.equal(opened.payable, 5000);
  assert.equal(opened.payableLabel, "5,000원");
  assert.equal(opened.offer, null);
  catalog.set(product.id, { ...product, price: 8000 });
  const first = await reserve(product, opened.payable);
  assert.equal(inserts.length, 0);
  assert.equal(first.success, undefined);
  assert.equal(first.priceReview.productId, product.id);
  assert.equal(first.priceReview.price, 8000);
  assert.match(first.message, /8,000원/);
  const confirmed = phoneConsultPriceView(product.counselorId, {
    name: product.name,
    price: first.priceReview.price,
  });
  assert.equal(confirmed.payable, 8000);
  assert.equal(confirmed.payableLabel, "8,000원");
  const second = await reserve(product, confirmed.payable);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].price, 8000);
  assert.notEqual(inserts[0].price, opened.payable);
  assert.equal(second.success.price, 8000);
  assert.equal(second.priceReview, undefined);
  assert.equal(inserts[0].minutes, 30);
  assert.equal(
    Date.parse(inserts[0].ends_at) - Date.parse(inserts[0].starts_at),
    30 * 60 * 1000,
  );
  assert.equal(Object.hasOwn(second.success, "bank"), true);

  inserts.length = 0;
  const missing = form(product, opened.payable);
  missing.delete("displayedPrice");
  const unverified = await createReservation({}, missing);
  assert.equal(inserts.length, 0);
  assert.equal(unverified.success, undefined);
  assert.equal(unverified.priceReview.price, 8000);
  const messy = form(product, opened.payable);
  messy.set("displayedPrice", "5,000");
  const textPrice = await createReservation({}, messy);
  assert.equal(inserts.length, 0);
  assert.equal(textPrice.success, undefined);
  assert.equal(textPrice.priceReview.price, 8000);
});

test("0원 상품은 화면에 보인 0원과 같으면 저장하고 빈 금액은 확인 뒤에만 저장한다", async () => {
  inserts.length = 0;
  const product = products.find(
    (item) => item.counselorId === cheongnam && item.name === "타로 1셔플",
  );
  catalog.set(product.id, { ...product, price: 0 });
  const opened = phoneConsultPriceView(product.counselorId, {
    name: product.name,
    price: 0,
  });
  assert.equal(opened.payable, 0);
  assert.equal(opened.payableLabel, "0원");
  const saved = await reserve(product, opened.payable);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].price, 0);
  assert.equal(saved.success.price, 0);
  assert.equal(saved.priceReview, undefined);

  inserts.length = 0;
  const blank = form(product, 0);
  blank.set("displayedPrice", "");
  const first = await createReservation({}, blank);
  assert.equal(inserts.length, 0);
  assert.equal(first.success, undefined);
  assert.equal(first.priceReview.price, 0);
  assert.match(first.message, /0원/);
  const second = await reserve(product, first.priceReview.price);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].price, 0);
  assert.equal(second.success.price, 0);
});

test("상품 카드의 고정 시간만 빠지고 예약 시간과 입금 안내는 남는다", () => {
  const menu = read("../components/counselor/counselor-menu.tsx");
  const booking = read("../components/booking/booking-form.tsx");
  const actions = read("../lib/reservations/actions.ts");
  const result = read("../components/booking-lookup/reservation-result.tsx");
  const storePrices = read("../lib/store-price-config.ts");
  assert.match(menu, /전화상담 예약하기/);
  assert.match(menu, /<Phone/);
  assert.match(menu, /phoneConsultTimeNote/);
  assert.equal(menu.includes("{product.minutes}분"), false);
  assert.equal(menu.includes("product.minutes"), false);
  assert.match(booking, /phoneConsultTimeNote/);
  assert.equal(booking.includes("item.minutes"), false);
  assert.match(booking, /summary\.payableLabel/);
  assert.match(booking, /name="displayedPrice"/);
  assert.match(booking, /value=\{summary\.payable\}/);
  assert.equal(booking.includes("requestSubmit"), false);
  assert.equal(booking.split("createReservation(").length - 1, 1);
  const effects = booking.slice(booking.indexOf("useEffect(() => {"));
  assert.equal(effects.includes("createReservation"), false);
  assert.equal(effects.includes("priceReview"), false);
  assert.match(booking, /result\.priceReview/);
  assert.match(
    booking,
    /event\.currentTarget\.defaultChecked = event\.currentTarget\.checked/,
  );
  assert.match(booking, /상담 시간을 선택해 주세요/);
  assert.match(
    booking,
    /예약 후 \{bookingConfig\.depositHours\}시간 안에 입금해 주세요\. 입금\n\s+확인 후 확정돼요\./,
  );
  assert.match(actions, /context\.product\.minutes/);
  assert.match(actions, /price: context\.product\.price/);
  assert.match(actions, /formData\.get\("displayedPrice"\)/);
  assert.match(actions, /shownPrice !== currentPrice/);
  assert.equal(actions.includes("price: shownPrice"), false);
  assert.equal(actions.includes("price: displayedPrice"), false);
  assert.match(result, /\{result\.minutes\}분/);
  assert.equal(phoneConsultTimeNote, "※개인상담샘에 따라 시간은 달라집니다");
  assert.equal(storePrices.includes("phoneConsultOffer"), false);
  assert.equal(
    read("../lib/phone-consult-offer.ts").includes("store-price"),
    false,
  );
});
