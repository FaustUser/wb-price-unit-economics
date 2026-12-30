(() => {
  "use strict";

  if (globalThis.wbUnitEconomicsPricesReady) return false;

  const {
    workbookKey, rowLayoutKey, normalizeRowLayout, readNumber, checkoutPrice,
    priceForPromotion, priceForProfitability, calculate
  } = globalThis.WbUnitEconomics;
  const { storageKey: visibleColumnsKey, labels: columnLabels, normalizeVisibleColumns } = globalThis.WbPriceColumns;
  const ui = globalThis.WbUnitEconomicsView;
  const route = /^\/discount-and-prices\/main-table\/?$/u;
  const goodsTable = '[data-testid="common-table-result-view-test-id"] table.dp-table-v2__table';
  const productRow = '[data-testid="goods-table-row-test-id"][data-row-key]';
  const productCell = '[data-testid="goods-table-row-goods-test-id-table-product-cell"]';
  const discountPrice = '[data-testid="discounted-price-cell-test-id"]';
  const discountCell = '[data-testid="seller-discount-cell-test-id-table-price-cell"]';
  const triggerSelector = '[data-testid="action-tooltip-trigger-test-id"][aria-describedby]';
  const tooltipSelector = '[data-testid="action-tooltip-tooltip-test-id"]';
  const promotionCard = '[data-testid="action-tooltip-action-card-test-id"]';
  const promotionLink = '[data-testid="action-tooltip-action-link-test-id"]';
  const editButton = '[data-testid="editing-test-id"]';
  const owned = "[data-wb-unit-economics]";
  const columnCell = "[data-wbu-price-column]";
  const hiddenColumnAttribute = "data-wbu-hidden-price-column";
  const localSettingsKeys = [workbookKey, rowLayoutKey, visibleColumnsKey];

  const currentPrices = new Map();
  const messages = new Map();
  const tableViews = new WeakMap();
  const promotionViews = new WeakMap();

  let workbook;
  let rowLayout;
  let visibleColumns;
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

  function modelFor(article) {
    return Object.hasOwn(workbook?.products ?? {}, article) ? workbook.products[article] : null;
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
    const model = modelFor(article);
    return { liveCell, discount, livePrice, draftPrice, model, isEditing, baseline: calculate(model, livePrice) };
  }

  function noteFor(state) {
    if (workbook === undefined) return "";
    if (!workbook) return "Загрузите XLSX через расширение.";
    if (!state.model) return "Нет данных в выгрузке";
    if (!state.baseline) return "Действующая цена недоступна";
    return "";
  }

  function insertColumnAfter(anchor, tag) {
    if (anchor.nextElementSibling?.matches(columnCell)) return anchor.nextElementSibling;
    anchor.parentElement.querySelector(":scope > " + columnCell)?.remove();
    const cell = document.createElement(tag);
    cell.setAttribute("data-wb-unit-economics", "");
    cell.setAttribute("data-wbu-price-column", "");
    if (tag === "th") {
      cell.scope = "col";
      cell.textContent = "Юнит-экономика";
    }
    anchor.after(cell);
    return cell;
  }

  function nativeCells(row) {
    return [...(row.cells ?? [])].filter((cell) => !cell.matches(columnCell));
  }

  function spansColumns(cell) {
    return cell.colSpan !== 1 || cell.rowSpan !== 1;
  }

  function refreshHiddenColumns(tables) {
    const hide = new Set();
    const hiddenLabels = new Set(Object.entries(columnLabels)
      .filter(([key]) => !visibleColumns?.includes(key)).map(([, label]) => label));

    for (const table of tables) {
      if (hiddenLabels.size === 0 || table.tHead?.rows.length !== 1) continue;
      const headers = nativeCells(table.tHead.rows[0]);
      if (headers.some(spansColumns)) continue;

      const hiddenIndexes = [];
      for (const [index, header] of headers.entries()) {
        if (hiddenLabels.has(header.textContent.replace(/\s+/gu, " ").trim())) hiddenIndexes.push(index);
      }
      if (hiddenIndexes.length === 0) continue;

      const groups = table.querySelectorAll(":scope > colgroup");
      const cols = [...table.querySelectorAll(":scope > colgroup > col")].filter((col) => !col.matches(columnCell));
      if (groups.length && (cols.length !== headers.length || cols.some((col) => col.span !== 1))) continue;

      for (const index of hiddenIndexes) {
        hide.add(headers[index]);
        if (cols[index]) hide.add(cols[index]);
      }
      for (const body of table.tBodies) {
        for (const row of body.rows) {
          const cells = nativeCells(row);
          if (cells.length !== headers.length || cells.some(spansColumns)) continue;
          for (const index of hiddenIndexes) hide.add(cells[index]);
        }
      }
    }

    for (const cell of document.querySelectorAll(`[${hiddenColumnAttribute}]`)) {
      if (!hide.delete(cell)) cell.removeAttribute(hiddenColumnAttribute);
    }
    for (const cell of hide) cell.setAttribute(hiddenColumnAttribute, "");
  }

  function columnForPrice(priceCell) {
    const table = priceCell.closest("table");
    const header = table?.tHead?.rows[table.tHead.rows.length - 1];
    if (!header) return null;

    const index = nativeCells(priceCell.parentElement).indexOf(priceCell);
    const nativeHeaders = nativeCells(header);
    const headerCell = nativeHeaders[index];
    // Keep spans in unrelated WB columns intact. Attach only to a one-to-one header.
    if (!headerCell || nativeHeaders.slice(0, index + 1).some(spansColumns)) return null;

    const cols = [...table.querySelectorAll(":scope > colgroup > col:not(" + columnCell + ")")];
    let widthColumn;
    let remaining = index;
    for (const col of cols) {
      if (remaining === 0 && col.span === 1) widthColumn = insertColumnAfter(col, "col");
      remaining -= col.span;
      if (remaining < 0) break;
    }
    return { header: insertColumnAfter(headerCell, "th"), widthColumn, index };
  }

  function showRow(row, article, state, column) {
    const cells = nativeCells(row);
    const priceCell = column && cells[column.index];
    const layout = column && priceCell ? "column" : rowLayout === "panel" ? "panel" : "product";
    const product = row.querySelector(productCell);
    const productHost = product?.closest(".dp-table-v2__cell-content") ?? product?.closest("td") ?? cells[0];
    const discountedCell = state.liveCell?.closest("td");
    const panelHost = discountedCell?.querySelector(".dp-table-v2__cell-content") ?? discountedCell ?? productHost;
    const host = layout === "column" ? insertColumnAfter(priceCell, "td") : layout === "panel" ? panelHost : productHost;
    let view = tableViews.get(row);
    if (!host) {
      view?.root.remove();
      return;
    }
    if (!view?.root.isConnected || view.root.parentNode !== host || view.article !== article || view.layout !== layout) {
      view?.root.remove();
      view = ui.createRowView(host, article, layout, (target) => chooseProfitability(article, target));
      if (host === productHost && product) view.root.setAttribute("data-wbu-product-cell", "");
      tableViews.set(row, view);
    }

    const projected = state.draftPrice !== state.livePrice ? calculate(state.model, state.draftPrice) : null;
    const invalidDraft = state.isEditing && state.draftPrice === null ? "Введите цену и скидку" : "";
    ui.updateRowView(view, state.baseline, projected, messages.get(article) || noteFor(state) || invalidDraft, Boolean(state.model));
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
      refreshHiddenColumns([]);
      currentPrices.clear();
      messages.clear();
      return;
    }

    const states = new Map();
    const columns = new Map();
    for (const row of document.querySelectorAll(productRow)) {
      const article = articleOf(row);
      if (!article) continue;
      const state = rowState(row, article);
      states.set(row, { article, state });
      if (rowLayout === "column") {
        const priceCell = state.liveCell?.closest("td");
        const table = row.closest("table");
        if (priceCell && table && !columns.has(table)) {
          const column = columnForPrice(priceCell);
          if (column) columns.set(table, column);
        }
      }
    }
    for (const cell of document.querySelectorAll(columnCell)) {
      const column = columns.get(cell.closest("table"));
      if (!column || (cell.tagName === "TH" && cell !== column.header) ||
          (cell.tagName === "COL" && cell !== column.widthColumn) ||
          (cell.tagName === "TD" && !states.has(cell.parentElement))) cell.remove();
    }
    for (const [row, { article, state }] of states) {
      showRow(row, article, state, columns.get(row.closest("table")));
    }
    if (visibleColumns !== undefined) refreshHiddenColumns(document.querySelectorAll(goodsTable));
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

  function choosePromotion(article, card) {
    const threshold = readThreshold(card);
    if (threshold === null) return;
    return applySellerPrice(article, (edit) => priceForPromotion(threshold, numericField(edit.discount))?.sellerPrice ??
      "Проверьте скидку продавца и повторите подстановку.");
  }

  function chooseProfitability(article, target) {
    return applySellerPrice(article, (edit) => {
      const model = modelFor(article);
      if (!model) return "Нет данных в выгрузке";
      if (!(model.cost > 0)) return "Для подбора цены нужна себестоимость больше нуля.";

      const discount = numericField(edit.discount);
      if (discount === null || discount < 0 || Math.round(discount * 100) >= 10000) {
        return "Для подбора цены укажите скидку от 0 до 99,99%.";
      }

      const bounds = { min: readNumber(edit.price.min) ?? undefined, max: readNumber(edit.price.max) ?? undefined };
      return priceForProfitability(model, target, discount, bounds)?.sellerPrice ??
        "При текущих расходах и ограничениях цены целевая рентабельность недостижима.";
    });
  }

  async function applySellerPrice(article, resolvePrice) {
    const row = articleRow(article);
    if (choosing || !row) return false;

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
        return false;
      }

      const sellerPrice = resolvePrice(edit);
      if (typeof sellerPrice === "string") {
        messages.set(article, sellerPrice);
        return false;
      }

      edit.price.focus({ preventScroll: true });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(edit.price, String(sellerPrice));
      edit.price.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const updated = articleRow(article)?.querySelector('input[name="editable-price"]');
      if (numericField(updated) !== sellerPrice) {
        messages.set(article, "ВБ не принял цену. Проверьте поле редактора.");
        return false;
      }
      return true;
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
    if (area !== "local") return;
    if (Object.hasOwn(changes, workbookKey)) workbook = changes[workbookKey].newValue ?? null;
    if (Object.hasOwn(changes, rowLayoutKey)) rowLayout = normalizeRowLayout(changes[rowLayoutKey].newValue);
    if (Object.hasOwn(changes, visibleColumnsKey)) visibleColumns = normalizeVisibleColumns(changes[visibleColumnsKey].newValue);
    if (localSettingsKeys.some((key) => Object.hasOwn(changes, key))) schedule();
  });
  chrome.storage.local.get(localSettingsKeys).then((values) => {
    if (workbook === undefined) workbook = values[workbookKey] ?? null;
    if (rowLayout === undefined) rowLayout = normalizeRowLayout(values[rowLayoutKey]);
    if (visibleColumns === undefined) visibleColumns = normalizeVisibleColumns(values[visibleColumnsKey]);
  }).catch(() => {
    if (workbook === undefined) workbook = null;
    if (rowLayout === undefined) rowLayout = normalizeRowLayout();
    if (visibleColumns === undefined) visibleColumns = normalizeVisibleColumns();
  }).finally(schedule);
  document.querySelectorAll(owned).forEach((node) => node.remove());
  globalThis.wbUnitEconomicsPricesReady = true;
  return true;
})();
