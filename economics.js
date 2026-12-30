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

  function readTargetProfitability(text) {
    const value = text.trim();
    if (!/^\d+(?:[.,]\d+)?(?:\s*%)?$/u.test(value)) return null;
    const percent = readNumber(value);
    return percent === null ? null : percent / 100;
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

  function priceForProfitability(row, target, discount, { min = 1, max = Infinity } = {}) {
    if (!(row?.cost > 0) || !Number.isFinite(target) || target < 0 ||
        !Number.isFinite(discount) || discount < 0 || discount >= 100) return null;

    const discountFactor = 10000 - Math.round(discount * 100);
    // At least half a kopeck before rounding is required for a valid checkout price.
    let first = Math.max(1, Math.ceil(min), Math.ceil(50 / discountFactor));
    // checkoutPrice multiplies each whole ruble by 100 kopecks and then by 10000.
    let last = Math.min(Math.floor(max), Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000));
    if (!(first <= last)) return null;

    function meetsTarget(price) {
      const actual = checkoutPrice(price, discount);
      const profitability = calculate(row, actual)?.profitability;
      return Number.isFinite(profitability) && profitability >= target;
    }

    // If even the first price qualifies, it is also valid when raising the price reduces profit.
    if (!meetsTarget(first)) {
      if (!meetsTarget(last)) return null;
      // Profit is linear in the checkout price, so the qualifying prices form an interval.
      while (first < last) {
        const middle = Math.floor((first + last) / 2);
        if (meetsTarget(middle)) last = middle;
        else first = middle + 1;
      }
    }

    return { sellerPrice: first, actual: checkoutPrice(first, discount) };
  }

  globalThis.WbUnitEconomics = Object.freeze({
    workbookKey: "wbUnitEconomicsWorkbook",
    rowLayoutKey: "wbUnitEconomicsRowLayout",
    normalizeRowLayout,
    readNumber,
    readTargetProfitability,
    checkoutPrice,
    priceForPromotion,
    priceForProfitability,
    calculate
  });
})();
