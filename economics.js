(() => {
  "use strict";

  function normalizeRowLayout(layout) {
    return layout === "column" || layout === "panel" ? layout : "product";
  }

  function readNumber(text) {
    const value = typeof text === "number" ? String(text) : text?.trim();
    if (!value || !/^-?\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?(?:\s*[₽%])?$/u.test(value)) return null;
    const parsed = Number(value.replace(/[\s₽%]/gu, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function checkoutPrice(sellerPrice, discount) {
    if (!Number.isFinite(sellerPrice) || !Number.isFinite(discount) || discount < 0 || discount > 100) return null;
    const kopecks = Math.round(sellerPrice * 100);
    const discountHundredths = Math.round(discount * 100);
    if (!Number.isSafeInteger(kopecks * 10000) || kopecks <= 0 ||
        !Number.isInteger(discountHundredths) || discountHundredths < 0 || discountHundredths > 10000) return null;
    return Math.round(kopecks * (10000 - discountHundredths) / 10000) / 100;
  }

  function priceForPromotion(limit, discount) {
    const discountHundredths = Math.round(discount * 100);
    const limitKopecks = Math.round(limit * 100);
    if (limit === null || discount === null || !Number.isSafeInteger(limitKopecks * 100) ||
        limitKopecks <= 0 || !Number.isInteger(discountHundredths) ||
        discountHundredths < 0 || discountHundredths >= 10000) return null;

    // WB's base-price field uses whole rubles. Pick the last ruble within the threshold.
    const sellerPrice = Math.floor(limitKopecks * 100 / (10000 - discountHundredths));
    const actual = checkoutPrice(sellerPrice, discount);
    return actual > 0 && actual <= limit ? { sellerPrice, actual } : null;
  }

  function calculate(row, price) {
    if (!row || !Number.isFinite(price) || price <= 0) return null;

    const afterSpp = price * (1 - row.spp);
    const costs = {
      cost: row.cost,
      commission: price * row.commissionRate,
      logistics: row.logistics,
      tax: afterSpp * row.taxRate,
      ads: row.ads,
      acquiring: afterSpp * row.acquiringRate,
      storage: row.storage
    };
    const total = Object.values(costs).reduce((sum, value) => sum + value, 0);
    const profit = price - total;
    return { price, costs, total, profit, profitability: row.cost === 0 ? 0 : profit / row.cost };
  }

  globalThis.WbUnitEconomics = Object.freeze({
    workbookKey: "wbUnitEconomicsWorkbook",
    rowLayoutKey: "wbUnitEconomicsRowLayout",
    normalizeRowLayout,
    readNumber,
    checkoutPrice,
    priceForPromotion,
    calculate
  });
})();
