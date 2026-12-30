import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  formatStorePriceAmounts,
  storeVisitFor,
} from "../components/store/present.ts";
import {
  store5PriceConfig,
  storePriceConfig,
  storePriceConfigById,
} from "../lib/store-price-config.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function selected(name) {
  const visit = storeVisitFor(name);
  return { visit, prices: storePriceConfigById(visit.priceId) };
}

test("5호점 이름일 때만 5호점 가격판과 내부 사진을 고른다", () => {
  const store5 = selected("쪽집게 사주타로 천사5호점");
  assert.equal(store5.visit.priceId, "store5");
  assert.equal(store5.prices, store5PriceConfig);
  assert.equal(store5.visit.note, "5호점(반월당점) 내부 사진입니다.");
  assert.deepEqual(
    store5.visit.photos.map((photo) => [photo.src, photo.alt]),
    [
      ["/images/brand/store5-interior.jpg", "5호점 상담 공간"],
      ["/images/brand/store5-entrance.jpg", "5호점 입구"],
      ["/images/brand/store5-boards.jpg", "5호점 가격판과 안내판"],
    ],
  );
  assert.equal(selected("동성로 5호점").visit.priceId, "store5");
  assert.equal(selected("천사 5호점").visit.priceId, "store5");

  assert.equal(store5.prices.status, "unconfirmed-reference");
  assert.equal(store5.prices.basisLabel, "5호점 가격판 기준");
  assert.equal(
    store5.prices.source,
    "12/2 촬영한 5호점(반월당점) 가격판 판독 값",
  );
  assert.equal(store5.prices.notice, storePriceConfig.notice);
  assert.equal(store5.prices.excludedUse, storePriceConfig.excludedUse);
  assert.deepEqual(
    store5.prices.items.map((item) => [item.group, item.key, item.name]),
    [
      ["saju", "saju", "사주"],
      ["saju", "compatibility-two", "궁합"],
      ["saju", "saju-compatibility-two", "사주+궁합"],
      ["saju", "saju-name-reading", "사주+이름풀이"],
      ["saju", "premium-saju", "고급사주"],
      ["saju", "physiognomy", "관상"],
      ["saju", "palmistry", "손금"],
      ["saju", "wedding-date", "결혼택일"],
      ["saju", "newborn-date", "신생아택일"],
      ["saju", "naming", "작명"],
      ["tarot", "tarot-one-shuffle", "타로(질문 1개)"],
      ["tarot", "couple-fortune", "커플운"],
      ["tarot", "compatibility-fortune", "타로 궁합운세"],
      ["tarot", "yearly-fortune", "1년 운세"],
      ["tarot", "handmade-charm", "수제부적"],
    ],
  );
  const byKey = Object.fromEntries(
    store5.prices.items.map((item) => [item.key, item]),
  );
  assert.deepEqual(
    byKey.saju.amounts.map((item) => [item.label, item.amount]),
    [
      ["일반", 30000],
      ["중고등", 20000],
    ],
  );
  assert.deepEqual(byKey["compatibility-two"].amounts, [
    { label: "기본", amount: 40000 },
  ]);
  assert.equal(byKey["saju-compatibility-two"].amounts[0].amount, 70000);
  assert.equal(byKey["saju-name-reading"].amounts[0].amount, 40000);
  assert.equal(byKey["premium-saju"].amounts[0].amount, 50000);
  assert.equal(byKey.physiognomy.amounts[0].amount, 10000);
  assert.equal(byKey.palmistry.amounts[0].amount, 10000);
  assert.equal(byKey["wedding-date"].amounts[0].amount, 100000);
  assert.equal(byKey["newborn-date"].amounts[0].amount, 300000);
  assert.equal(byKey.naming.amounts[0].amount, 300000);
  assert.equal(
    formatStorePriceAmounts(byKey["tarot-one-shuffle"].amounts),
    "5,000원",
  );
  assert.equal(
    formatStorePriceAmounts(byKey["couple-fortune"].amounts),
    "10,000원",
  );
  assert.equal(
    formatStorePriceAmounts(byKey["compatibility-fortune"].amounts),
    "각 10,000원 · 2인 20,000원",
  );
  assert.equal(byKey["yearly-fortune"].amounts[0].amount, 20000);
  assert.equal(byKey["handmade-charm"].amounts[0].amount, 100000);
  assert.equal(
    store5.prices.items.some(
      (item) =>
        item.key === "angel-charm" ||
        item.key === "premium-consult" ||
        item.key === "premium-palmistry" ||
        item.key === "saju-tarot-one-shuffle" ||
        "minutes" in item ||
        "productId" in item,
    ),
    false,
  );

  for (const name of [
    "쪽집게천사 사주타로1,2호점",
    "1·2호점",
    "쪽집게 사주타로 천사3호점",
    "동성로 1호점",
    "동성로 2호점",
    "1호점 5호점",
    "5호점 5호점",
    "15호점",
    "51호점",
    "매장 A",
    "",
  ]) {
    const shared = selected(name);
    assert.equal(shared.visit.priceId, "shared", name);
    assert.equal(shared.prices, storePriceConfig, name);
    assert.equal(shared.prices.basisLabel, "1호점 가격판 기준", name);
    assert.match(shared.prices.source, /1호점 가격판/, name);
    assert.equal(
      shared.visit.note,
      "공통 소개 사진입니다. 선택한 매장의 실제 모습과 다를 수 있습니다.",
      name,
    );
    assert.deepEqual(
      shared.visit.photos.map((photo) => photo.src),
      [
        "/images/brand/interior.jpg",
        "/images/brand/tarotmat.jpg",
        "/images/brand/signs.jpg",
      ],
      name,
    );
  }

  const board = read("../components/store/store-board.tsx");
  const price = read("../components/store/price-table.tsx");
  assert.match(board, /storeVisitFor\(entry\.store\.name\)/);
  assert.match(board, /photos=\{visit\.photos\}/);
  assert.match(board, /\{visit\.note\}/);
  assert.match(board, /storePriceConfigById\(visit\.priceId\)/);
  assert.match(price, /config\.basisLabel/);
  assert.equal(price.includes("{config.source}"), false);
  assert.match(price, /config\.items/);
  assert.match(
    price,
    /매장과 상담 내용에 따라 달라질 수 있으니 방문 전 매장에 확인해 주세요/,
  );
  assert.match(price, /선택한 매장의 확정 요금이 아닙니다/);
});
