(() => {
  "use strict";

  const money = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0
  });
  const signedMoney = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0, signDisplay: "exceptZero"
  });
  const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 2 });
  const points = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const costLabels = {
    cost: "Себестоимость по прибытию на WB",
    commission: "Комиссия",
    logistics: "Логистика WB",
    tax: "Налог",
    ads: "Реклама",
    acquiring: "Эквайринг",
    storage: "Хранение",
    total: "Всего расходов"
  };
  let costPanel;

  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  }

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function setHidden(node, hidden) {
    if (node.hidden !== hidden) node.hidden = hidden;
  }

  function createMetrics(titles = [["profitability", "Рентабельность"], ["profit", "Прибыль/шт."]]) {
    const list = element("dl", "wbu-metrics");
    const result = { list };
    for (const [key, title] of titles) {
      const row = element("div", "wbu-metric");
      const values = element("dd", "wbu-metric-values");
      const comparison = element("span", "wbu-comparison");
      const value = element("span", "wbu-metric-value");
      const delta = element("span", "wbu-delta");
      values.append(comparison, value, delta);
      row.append(element("dt", "", title), values);
      list.append(row);
      result[key] = { comparison, value, delta };
    }
    return result;
  }

  function updateMetric(metric, value, previous, difference, compact) {
    setText(metric.value, value);
    setText(metric.comparison, previous ? previous + " → " : "");
    setHidden(metric.comparison, compact || !previous);
    setText(metric.delta, difference);
    setHidden(metric.delta, !difference);
    const trend = difference.startsWith("+") ? "up" : /^[-−]/u.test(difference) ? "down" : "flat";
    if (metric.delta.dataset.trend !== trend) metric.delta.dataset.trend = trend;
  }

  function updateMetrics(metrics, baseline, forecast, compact) {
    const shown = forecast ?? baseline;
    setHidden(metrics.list, !shown);
    if (!shown) return;

    const compare = Boolean(baseline && forecast);
    updateMetric(metrics.profitability,
      percent.format(shown.profitability),
      compare ? percent.format(baseline.profitability) : "",
      compare ? points.format((forecast.profitability - baseline.profitability) * 100) + " п. п." : "",
      compact);
    updateMetric(metrics.profit,
      money.format(shown.profit),
      compare ? money.format(baseline.profit) : "",
      compare ? signedMoney.format(forecast.profit - baseline.profit) : "",
      compact);
  }

  function createCostPanel() {
    const dialog = element("dialog", "wbu-cost-panel");
    dialog.setAttribute("data-wb-unit-economics", "");
    dialog.setAttribute("aria-labelledby", "wbu-cost-title");
    dialog.setAttribute("aria-describedby", "wbu-cost-article");
    const content = element("div", "wbu-cost-content");
    const header = element("header", "wbu-cost-header");
    const heading = element("div");
    const title = element("h2", "", "Расходы на единицу");
    title.id = "wbu-cost-title";
    const article = element("p", "wbu-cost-article");
    article.id = "wbu-cost-article";
    const close = element("button", "wbu-close", "×");
    close.type = "button";
    close.autofocus = true;
    close.setAttribute("aria-label", "Закрыть расходы");
    close.addEventListener("click", () => dialog.close());
    heading.append(title, article);
    header.append(heading, close);

    const price = element("dl", "wbu-cost-price");
    const priceLabel = element("dt");
    const priceValue = element("dd");
    price.append(priceLabel, priceValue);
    const list = element("dl", "wbu-cost-list");
    const amounts = {};
    for (const [key, value] of Object.entries(costLabels)) {
      const line = element("div", "wbu-cost-line");
      const amount = element("dd");
      amounts[key] = amount;
      line.append(element("dt", "", value), amount);
      list.append(line);
    }
    content.append(header, price, list);
    dialog.append(content);
    dialog.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
    return { dialog, article, priceLabel, priceValue, amounts, row: null };
  }

  function renderCostPanel(panel, view) {
    setText(panel.article, "Артикул WB " + view.article);
    setText(panel.priceLabel, view.forecast ? "Новая цена со скидкой" : "Цена со скидкой");
    setText(panel.priceValue, money.format(view.displayed.price));
    for (const [key, amount] of Object.entries(panel.amounts)) {
      setText(amount, money.format(key === "total" ? view.displayed.total : view.displayed.costs[key]));
    }
  }

  function createRowView(host, article) {
    const root = element("div", "wbu-price");
    root.setAttribute("data-wb-unit-economics", "");
    root.setAttribute("role", "group");
    root.setAttribute("aria-label", "Юнит-экономика");
    const note = element("p", "wbu-note");
    note.setAttribute("role", "status");
    const metrics = createMetrics([["profit", "Прибыль/шт."], ["profitability", "Рентабельность"]]);
    metrics.list.setAttribute("aria-live", "polite");
    const costs = element("button", "wbu-cost-trigger", "Расходы");
    costs.type = "button";
    costs.setAttribute("aria-haspopup", "dialog");
    const view = { root, note, metrics, costs, article };
    costs.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!view.displayed) return;
      if (!costPanel?.dialog.isConnected) costPanel = createCostPanel();
      costPanel.row = view;
      renderCostPanel(costPanel, view);
      if (!costPanel.dialog.open) costPanel.dialog.showModal();
    });
    root.append(note, metrics.list, costs);
    host.append(root);
    return view;
  }

  function updateRowView(view, baseline, forecast, message) {
    const displayed = forecast ?? baseline;
    updateMetrics(view.metrics, baseline, forecast, false);
    setText(view.note, message);
    setHidden(view.note, !message);
    setHidden(view.costs, !displayed);
    view.displayed = displayed;
    view.forecast = forecast;
    if (costPanel?.dialog.open && costPanel.row === view) {
      if (displayed) renderCostPanel(costPanel, view);
      else costPanel.dialog.close();
    }
  }

  function closeDetachedCostPanel() {
    if (costPanel?.dialog.open && !costPanel.row.root.isConnected) costPanel.dialog.close();
  }

  function createPromotionView(card, choose) {
    const root = element("div", "wbu-promotion");
    root.setAttribute("data-wb-unit-economics", "");
    const note = element("p", "wbu-note");
    const metrics = createMetrics();
    const button = element("button", "wbu-choose", "Подставить цену");
    button.type = "button";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      choose();
    });
    root.append(note, metrics.list, button);
    card.append(root);
    return { root, note, metrics, button };
  }

  function updatePromotionView(view, target, baseline, forecast, message, promotionName) {
    const name = promotionName ? " для акции «" + promotionName + "»" : "";
    const action = target ? "Подставить цену" + name + " · " + money.format(target.sellerPrice) + " до скидки" :
      "Подставить цену" + name;
    if (view.button.getAttribute("aria-label") !== action) {
      view.button.setAttribute("aria-label", action);
      view.button.title = action;
    }
    if (view.button.disabled !== !target) view.button.disabled = !target;
    updateMetrics(view.metrics, baseline && forecast ? baseline : null, forecast, true);
    const details = [target ? "Цена со скидкой " + money.format(target.actual) : "", message].filter(Boolean).join(" · ");
    setText(view.note, details);
    setHidden(view.note, !details);
  }

  globalThis.WbUnitEconomicsView = Object.freeze({
    createRowView, updateRowView, closeDetachedCostPanel, createPromotionView, updatePromotionView
  });
})();
