const assert = require("node:assert/strict");
const test = require("node:test");
require("../economics.js");

const { normalizeRowLayout, readNumber, checkoutPrice, priceForPromotion, calculate } = globalThis.WbUnitEconomics;

test("falls back to the product layout when an existing profile has no supported setting", () => {
  assert.equal(normalizeRowLayout(undefined), "product");
  assert.equal(normalizeRowLayout("obsolete"), "product");
  for (const layout of ["product", "column", "panel"]) {
    assert.equal(normalizeRowLayout(layout), layout);
  }
});

test("reads the value from a single localized WB cell", () => {
  assert.equal(readNumber(" 1 993 ₽ "), 1993);
  assert.equal(readNumber("597.9 ₽"), 597.9);
  assert.equal(readNumber("70 %"), 70);
  assert.equal(readNumber("597,90 ₽"), 597.9);
  assert.equal(readNumber("597.9 ₽ 710.64 ₽"), null);
  assert.equal(readNumber(""), null);
});

test("promo suggestion retains the seller discount and stays at or below the threshold", () => {
  assert.deepEqual(priceForPromotion(557, 70), { sellerPrice: 1856, actual: 556.8 });
  assert.deepEqual(priceForPromotion(598, 70), { sellerPrice: 1993, actual: 597.9 });
  assert.deepEqual(priceForPromotion(710, 64), { sellerPrice: 1972, actual: 709.92 });
  assert.deepEqual(priceForPromotion(557, 0), { sellerPrice: 557, actual: 557 });
  assert.equal(priceForPromotion(557, 100), null);
  assert.equal(priceForPromotion(557, null), null);
  assert.equal(checkoutPrice(1993, null), null);
  assert.equal(checkoutPrice(null, 70), null);
  assert.equal(checkoutPrice(1993, -1), null);
  assert.equal(checkoutPrice(1993, 70), 597.9);
});

test("profitability uses unit cost and percentages follow the workbook bases", () => {
  const product = {
    cost: 100, commissionRate: 0.4, logistics: 50, spp: 0.25,
    acquiringRate: 0.02, taxRate: 0.08, ads: 12, storage: 2
  };
  const result = calculate(product, 600);
  assert.deepEqual(result.costs, {
    cost: 100, commission: 240, logistics: 50, tax: 36, ads: 12, acquiring: 9, storage: 2
  });
  assert.equal(result.profit, 151);
  assert.equal(result.profitability, 1.51);
  assert.equal(calculate({...product, storage: 0}, 600).profit, 153);
  assert.equal(calculate({...product, cost: 0}, 600).profitability, 0);
  assert.equal(calculate(product, 0), null);
});
