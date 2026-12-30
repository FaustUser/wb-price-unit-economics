(() => {
  "use strict";

  const labels = Object.freeze({
    businessDiscount: "Оптовая скидка для бизнеса",
    clubDiscount: "Скидка WB Клуба",
    wbDiscount: "Скидка WB",
    priceIndex: "Индекс цены",
    autoPromotionLimit: "Минимальная цена и блокировка в автоакциях",
    tags: "Ярлыки",
    color: "Цвет"
  });

  function normalizeVisibleColumns(value) {
    return Array.isArray(value) ? Object.keys(labels).filter((key) => value.includes(key)) : [];
  }

  globalThis.WbPriceColumns = Object.freeze({
    storageKey: "wbUnitEconomicsVisiblePriceColumns",
    labels,
    normalizeVisibleColumns
  });
})();
