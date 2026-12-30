(() => {
  "use strict";

  const { workbookKey, rowLayoutKey, normalizeRowLayout } = globalThis.WbUnitEconomics;
  const { storageKey: visibleColumnsKey, labels: columnLabels, normalizeVisibleColumns } = globalThis.WbPriceColumns;
  const layoutSelect = document.getElementById("row-layout");
  const layoutStatus = document.getElementById("layout-status");
  const columnSettings = document.getElementById("price-columns");
  const columnStatus = document.getElementById("column-status");
  const fileInput = document.getElementById("file");
  const filePicker = fileInput.closest(".file-picker");
  const status = document.getElementById("status");
  const state = document.getElementById("workbook-state");
  const empty = document.getElementById("workbook-empty");
  const current = document.getElementById("workbook-current");
  const name = document.getElementById("workbook-name");
  const count = document.getElementById("workbook-count");
  const uploaded = document.getElementById("workbook-date");
  const action = document.getElementById("file-action");
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });
  const number = new Intl.NumberFormat("ru-RU");
  const plural = new Intl.PluralRules("ru-RU");
  const articleLabels = { one: "артикул", few: "артикула", many: "артикулов" };
  let savedLayout = normalizeRowLayout();

  chrome.storage.local.get(rowLayoutKey).then((values) => {
    savedLayout = normalizeRowLayout(values[rowLayoutKey]);
  }).catch(() => {
    layoutStatus.dataset.kind = "error";
    layoutStatus.textContent = "Не удалось прочитать настройку отображения.";
  }).finally(() => {
    layoutSelect.value = savedLayout;
    layoutSelect.disabled = false;
  });

  layoutSelect.addEventListener("change", async () => {
    const layout = normalizeRowLayout(layoutSelect.value);
    layoutSelect.disabled = true;
    layoutStatus.textContent = "";
    try {
      await chrome.storage.local.set({ [rowLayoutKey]: layout });
      savedLayout = layout;
    } catch {
      layoutSelect.value = savedLayout;
      layoutStatus.dataset.kind = "error";
      layoutStatus.textContent = "Не удалось сохранить вид. Попробуйте ещё раз.";
    } finally {
      layoutSelect.disabled = false;
    }
  });

  const columnInputs = Object.entries(columnLabels).map(([key, title]) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = key;
    label.append(input, title);
    columnSettings.append(label);
    return input;
  });

  let savedVisibleColumns = normalizeVisibleColumns();
  function showVisibleColumns() {
    for (const input of columnInputs) input.checked = savedVisibleColumns.includes(input.value);
  }

  columnStatus.dataset.kind = "error";
  chrome.storage.local.get(visibleColumnsKey).then((values) => {
    savedVisibleColumns = normalizeVisibleColumns(values[visibleColumnsKey]);
    showVisibleColumns();
    columnSettings.disabled = false;
  }).catch(() => {
    columnStatus.textContent = "Не удалось прочитать настройки столбцов. Откройте меню заново.";
  });

  columnSettings.addEventListener("change", async () => {
    const visible = columnInputs.filter((input) => input.checked).map((input) => input.value);
    columnSettings.disabled = true;
    columnStatus.textContent = "";
    try {
      await chrome.storage.local.set({ [visibleColumnsKey]: visible });
      savedVisibleColumns = visible;
    } catch {
      showVisibleColumns();
      columnStatus.textContent = "Не удалось сохранить выбор столбцов. Попробуйте ещё раз.";
    } finally {
      columnSettings.disabled = false;
    }
  });

  function showStatus(message, kind) {
    status.dataset.kind = kind;
    status.textContent = message;
  }

  function showFile(record) {
    state.textContent = record ? "Загружена" : "Нет файла";
    if (!record) return;
    const articles = Object.keys(record.products).length;
    name.textContent = record.name;
    count.textContent = number.format(articles) + " " + articleLabels[plural.select(articles)];
    uploaded.dateTime = new Date(record.importedAt).toISOString();
    uploaded.textContent = date.format(record.importedAt);
    state.dataset.ready = "";
    empty.hidden = true;
    current.hidden = false;
    action.textContent = "Заменить XLSX";
  }

  chrome.storage.local.get(workbookKey).then((values) => showFile(values[workbookKey])).catch(() => {
    state.textContent = "Статус недоступен";
    showStatus("Не удалось прочитать локальные данные расширения.", "error");
  }).finally(() => { fileInput.disabled = false; });

  async function importWorkbook(file) {
    if (!file || fileInput.disabled) return;
    fileInput.disabled = true;
    showStatus("Проверяем выгрузку…", "pending");
    try {
      if (!/\.xlsx$/iu.test(file.name)) throw new Error("Выберите файл .xlsx.");
      const products = await globalThis.WbUnitEconomicsImport(file);
      const record = { name: file.name, importedAt: Date.now(), products };
      await chrome.storage.local.set({ [workbookKey]: record });
      showFile(record);
      showStatus("Данные обновлены.", "success");
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Не удалось загрузить выгрузку.", "error");
    } finally {
      fileInput.value = "";
      fileInput.disabled = false;
    }
  }

  fileInput.addEventListener("change", () => importWorkbook(fileInput.files[0]));

  filePicker.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = fileInput.disabled ? "none" : "copy";
    filePicker.classList.toggle("is-dragging", !fileInput.disabled);
  });

  filePicker.addEventListener("dragleave", (event) => {
    if (filePicker.contains(event.relatedTarget)) return;
    filePicker.classList.remove("is-dragging");
  });

  filePicker.addEventListener("drop", (event) => {
    filePicker.classList.remove("is-dragging");
    const { files } = event.dataTransfer;
    if (fileInput.disabled || !files.length) return;
    if (files.length > 1) {
      showStatus("Перетащите один файл .xlsx.", "error");
      return;
    }
    void importWorkbook(files[0]);
  });

  document.addEventListener("drop", (event) => {
    if (event.dataTransfer.types.includes("Files")) event.preventDefault();
  });
})();
