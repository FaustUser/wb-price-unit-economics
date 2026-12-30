(() => {
  "use strict";

  const { workbookKey } = globalThis.WbUnitEconomics;
  const fileInput = document.getElementById("file");
  const status = document.getElementById("status");
  const workbook = document.getElementById("workbook");
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });

  function showFile(record) {
    if (!record) return;
    workbook.textContent = record.name + " · " + Object.keys(record.products).length +
      " поз. · загружен " + date.format(record.importedAt);
  }

  fileInput.disabled = true;
  chrome.storage.local.get(workbookKey).then((values) => showFile(values[workbookKey])).catch(() => {
    status.textContent = "Не удалось прочитать локальные данные расширения.";
  }).finally(() => { fileInput.disabled = false; });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.disabled = true;
    status.textContent = "Проверяем выгрузку…";
    try {
      if (!/\.xlsx$/iu.test(file.name)) throw new Error("Выберите файл .xlsx.");
      const products = await globalThis.WbUnitEconomicsImport(file);
      const record = { name: file.name, importedAt: Date.now(), products };
      await chrome.storage.local.set({ [workbookKey]: record });
      showFile(record);
      status.textContent = "Данные обновлены.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Не удалось загрузить выгрузку.";
    } finally {
      fileInput.value = "";
      fileInput.disabled = false;
    }
  });
})();
