(() => {
  "use strict";

  if (globalThis.wbUnitEconomicsPricesReady) return false;

  const { workbookKey, readNumber, checkoutPrice, priceForPromotion, calculate } = globalThis.WbUnitEconomics;
  const ui = globalThis.WbUnitEconomicsView;
  const route = /^\/discount-and-prices\/main-table\/?$/u;
  const productRow = '[data-testid="goods-table-row-test-id"][data-row-key]';
  const discountPrice = '[data-testid="discounted-price-cell-test-id"]';
  const discountCell = '[data-testid="seller-discount-cell-test-id-table-price-cell"]';
  const triggerSelector = '[data-testid="action-tooltip-trigger-test-id"][aria-describedby]';
  const tooltipSelector = '[data-testid="action-tooltip-tooltip-test-id"]';
  const promotionCard = '[data-testid="action-tooltip-action-card-test-id"]';
  const promotionLink = '[data-testid="action-tooltip-action-link-test-id"]';
  const editButton = '[data-testid="editing-test-id"]';
  const owned = "[data-wb-unit-economics]";

  const currentPrices = new Map();
  const messages = new Map();
  const tableViews = new WeakMap();
  const promotionViews = new WeakMap();

  let workbook;
  let frame = 0;
  let choosing = false;

  function articleOf(row) {
    const id = row.getAttribute("data-row-key");
    return /^\d+$/u.test(id ?? "") ? id : null;
  }

  function articleRow(article) {
    return document.querySelector(productRow + '[data-row-key="' + article + '"]');
  }

  function editFields(row) {
    return {
      price: row.querySelector('input[name="editable-price"]'),
      discount: row.querySelector('input[name="editable-discount"]')
    };
  }

  function numericField(input) {
    return readNumber(input?.value);
  }

  function readThreshold(card) {
    // The title, status and deadline sit next to this element. Read only the WB price.
    const node = card.querySelector('[class*="action-tooltip__price-"]');
    const text = node?.textContent.match(/^\s*до\s+([^₽]+)₽\s*$/iu)?.[1];
    return readNumber(text);
  }

  function rowState(row, article) {
    const liveCell = row.querySelector(discountPrice);
    const fields = editFields(row);
    const isEditing = Boolean(fields.price || fields.discount);
    if (!isEditing || !currentPrices.has(article)) {
      // The WB cell is distinct from the supplemental values shown by other extensions.
      const current = readNumber(liveCell?.textContent);
      if (current > 0) currentPrices.set(article, current);
      else currentPrices.delete(article);
    }

    const discount = fields.discount ? numericField(fields.discount) : readNumber(row.querySelector(discountCell)?.textContent);
    const livePrice = currentPrices.get(article);
    const draftPrice = fields.price && fields.discount ? checkoutPrice(numericField(fields.price), discount) : null;
    const model = Object.hasOwn(workbook?.products ?? {}, article) ? workbook.products[article] : null;
    return { liveCell, discount, livePrice, draftPrice, model, isEditing, baseline: calculate(model, livePrice) };
  }

  function noteFor(state) {
    if (workbook === undefined) return "";
    if (!workbook) return "Загрузите XLSX через расширение.";
    if (!state.model) return "Нет данных в выгрузке";
    if (!state.baseline) return "Действующая цена недоступна";
    return "";
  }

  function showRow(row, article, state) {
    const cell = state.liveCell?.closest("td");
    if (!cell) return;
    const host = cell.querySelector(".dp-table-v2__cell-content") ?? cell;
    let view = tableViews.get(row);
    if (!view?.root.isConnected || view.root.parentNode !== host || view.article !== article) {
      view?.root.remove();
      view = ui.createRowView(host, article);
      tableViews.set(row, view);
    }

    const projected = state.draftPrice !== state.livePrice ? calculate(state.model, state.draftPrice) : null;
    const invalidDraft = state.isEditing && state.draftPrice === null ? "Введите цену и скидку" : "";
    ui.updateRowView(view, state.baseline, projected, messages.get(article) || noteFor(state) || invalidDraft);
  }

  function findRowForTooltip(tooltip) {
    if (!tooltip.id) return null;
    for (const trigger of document.querySelectorAll(triggerSelector)) {
      if (trigger.getAttribute("aria-describedby").split(/\s+/u).includes(tooltip.id)) {
        return trigger.closest(productRow);
      }
    }
    return null;
  }

  function showPromotions(tooltip, article, state) {
    if (!tooltip.hasAttribute("data-wb-unit-promo-tooltip")) tooltip.setAttribute("data-wb-unit-promo-tooltip", "");
    for (const card of tooltip.querySelectorAll(promotionCard)) {
      const threshold = readThreshold(card);
      const target = priceForPromotion(threshold, state.discount);
      const projected = calculate(state.model, target?.actual);
      const nameNode = card.querySelector(promotionLink);
      const name = nameNode?.getAttribute("aria-label") || nameNode?.textContent.trim();
      let view = promotionViews.get(card);
      if (!view?.root.isConnected || view.article !== article) {
        view?.root.remove();
        view = ui.createPromotionView(card, () => {
          if (findRowForTooltip(tooltip) === articleRow(article)) void choosePromotion(article, card);
        });
        view.article = article;
        promotionViews.set(card, view);
      }
      const invalid = threshold === null ? "Порог цены недоступен" : !target ? "Проверьте скидку продавца" : "";
      ui.updatePromotionView(view, target, state.baseline, projected, invalid || noteFor(state), name);
    }
  }

  function refresh() {
    if (!route.test(location.pathname)) {
      document.querySelectorAll(owned).forEach((node) => node.remove());
      currentPrices.clear();
      messages.clear();
      return;
    }

    const states = new Map();
    for (const row of document.querySelectorAll(productRow)) {
      const article = articleOf(row);
      if (!article) continue;
      const state = rowState(row, article);
      states.set(row, { article, state });
      showRow(row, article, state);
    }
    ui.closeDetachedCostPanel();
    for (const tooltip of document.querySelectorAll(tooltipSelector)) {
      const data = states.get(findRowForTooltip(tooltip));
      if (data) showPromotions(tooltip, data.article, data.state);
      else tooltip.querySelectorAll(owned).forEach((node) => node.remove());
    }
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!chrome.runtime?.id) {
        watch.disconnect();
        return;
      }
      refresh();
    });
  }

  function waitForEditor(article) {
    return new Promise((resolve) => {
      function finish(edit) {
        clearTimeout(timer);
        observer.disconnect();
        resolve(edit);
      }
      function check() {
        const row = articleRow(article);
        const edit = row && editFields(row);
        if (edit?.price && edit.discount) finish(edit);
      }

      const observer = new MutationObserver(check);
      const timer = setTimeout(() => finish(null), 1500);
      observer.observe(document.body, { childList: true, subtree: true });
      check();
    });
  }

  async function choosePromotion(article, card) {
    if (choosing) return;
    const threshold = readThreshold(card);
    const row = articleRow(article);
    if (threshold === null || !row) return;

    choosing = true;
    messages.delete(article);
    try {
      let edit = editFields(row);
      if (!edit.price || !edit.discount) {
        const button = document.querySelector(editButton);
        if (button instanceof HTMLButtonElement && !button.disabled) button.click();
        edit = await waitForEditor(article);
      }
      if (!edit || !edit.price.isConnected || !route.test(location.pathname)) {
        messages.set(article, "Откройте редактирование цен и повторите подстановку.");
        return;
      }

      const target = priceForPromotion(threshold, numericField(edit.discount));
      if (!target) {
        messages.set(article, "Проверьте скидку продавца и повторите подстановку.");
        return;
      }

      edit.price.focus({ preventScroll: true });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(edit.price, String(target.sellerPrice));
      edit.price.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const updated = articleRow(article)?.querySelector('input[name="editable-price"]');
      if (numericField(updated) !== target.sellerPrice) messages.set(article, "ВБ не принял цену. Проверьте поле редактора.");
    } finally {
      choosing = false;
      schedule();
    }
  }

  function forNativeInput(event) {
    if (!event.target.matches?.('input[name="editable-price"], input[name="editable-discount"]')) return;
    const row = event.target.closest(productRow);
    if (row && event.isTrusted) messages.delete(articleOf(row));
    schedule();
  }

  const watch = new MutationObserver((mutations) => {
    if (mutations.some(({ target, addedNodes, removedNodes, type }) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      if (element?.closest(owned)) return false;
      if (type !== "childList") return true;
      return [...addedNodes, ...removedNodes].some((node) => !node.matches?.(owned));
    })) schedule();
  });

  watch.observe(document.body, {
    childList: true, characterData: true, attributes: true,
    attributeFilter: ["aria-describedby", "data-row-key", "value"], subtree: true
  });
  document.addEventListener("input", forNativeInput, true);
  document.addEventListener("change", forNativeInput, true);
  window.addEventListener("popstate", schedule);
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message === "wb-unit-economics-ready") sendResponse(true);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.hasOwn(changes, workbookKey)) {
      workbook = changes[workbookKey].newValue ?? null;
      schedule();
    }
  });
  chrome.storage.local.get(workbookKey).then((values) => {
    if (workbook === undefined) workbook = values[workbookKey] ?? null;
  }).catch(() => {
    if (workbook === undefined) workbook = null;
  }).finally(schedule);
  document.querySelectorAll(owned).forEach((node) => node.remove());
  globalThis.wbUnitEconomicsPricesReady = true;
  return true;
})();
