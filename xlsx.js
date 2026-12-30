(() => {
  "use strict";

  const maxPartSize = 24 * 1024 * 1024;
  const maxWorkbookSize = 16 * 1024 * 1024;
  const decoder = new TextDecoder();
  const sheetName = "ЮНИТ ЭКОНОМИКА";
  const requiredHeaders = {
    E: "Артикул WB",
    W: "Себестоимость по прибытию на WB",
    X: "Цена для клиента на сайте",
    Y: "Комиссия WB %",
    AH: "Логистика WB итого",
    AI: "СПП",
    AS: "Рентабельность",
    AT: "Чистая прибыль за минусом расходов (на единицу)"
  };

  function invalidZip() {
    return new Error("Не удалось открыть XLSX. Выберите свежую выгрузку юнит-экономики.");
  }

  function openArchive(buffer) {
    if (buffer.byteLength > maxWorkbookSize) throw new Error("Файл больше 16 МБ.");
    const view = new DataView(buffer);
    const u16 = (offset) => view.getUint16(offset, true);
    const u32 = (offset) => view.getUint32(offset, true);
    let footer = view.byteLength - 22;
    const minFooter = Math.max(0, footer - 65535);
    while (footer >= minFooter &&
      (u32(footer) !== 0x06054b50 || footer + 22 + u16(footer + 20) !== view.byteLength)) footer--;
    if (footer < minFooter) throw invalidZip();

    let offset = u32(footer + 16);
    const entries = new Map();
    for (let index = 0; index < u16(footer + 10); index++) {
      if (offset + 46 > footer || u32(offset) !== 0x02014b50) throw invalidZip();
      const nameSize = u16(offset + 28);
      if (offset + 46 + nameSize > footer) throw invalidZip();
      const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameSize));
      entries.set(name, {
        flags: u16(offset + 8),
        method: u16(offset + 10),
        compressed: u32(offset + 20),
        size: u32(offset + 24),
        start: u32(offset + 42)
      });
      offset += 46 + nameSize + u16(offset + 30) + u16(offset + 32);
    }

    return async (name, optional = false) => {
      const entry = entries.get(name);
      if (!entry && optional) return null;
      if (!entry || entry.flags & 1 || entry.size > maxPartSize ||
          entry.start + 30 > footer || u32(entry.start) !== 0x04034b50) throw invalidZip();

      const start = entry.start + 30 + u16(entry.start + 26) + u16(entry.start + 28);
      if (start + entry.compressed > footer) throw invalidZip();
      const bytes = new Uint8Array(buffer, start, entry.compressed);
      if (entry.method === 0 && entry.compressed === entry.size) return decoder.decode(bytes);
      if (entry.method !== 8) throw invalidZip();

      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const decompressed = new Uint8Array(entry.size);
      let written = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (written + value.length > entry.size) throw invalidZip();
          decompressed.set(value, written);
          written += value.length;
        }
      } catch {
        await reader.cancel().catch(() => {});
        throw invalidZip();
      }
      if (written !== entry.size) throw invalidZip();
      return decoder.decode(decompressed);
    };
  }

  function xmlDocument(source) {
    if (/<!DOCTYPE/i.test(source)) throw invalidZip();
    const xml = new DOMParser().parseFromString(source, "application/xml");
    if (xml.querySelector("parsererror")) throw invalidZip();
    return xml;
  }

  function children(element, tag) {
    return element ? Array.from(element.children).filter((child) => child.localName === tag) : [];
  }

  function first(element, tag) {
    return children(element, tag)[0];
  }

  function descendants(element, tag) {
    return Array.from(element.getElementsByTagNameNS("*", tag));
  }

  function stringContent(element) {
    return children(element, "t").map((part) => part.textContent)
      .concat(children(element, "r").flatMap((run) => children(run, "t").map((part) => part.textContent)))
      .join("");
  }

  function cellValue(cell, strings) {
    const type = cell?.getAttribute("t");
    const value = first(cell, "v")?.textContent;
    if (type === "s" && value !== undefined) return strings[Number(value)];
    if (type === "inlineStr") return stringContent(first(cell, "is"));
    return value;
  }

  function normalizeFormula(text, row) {
    const compact = text.toUpperCase().replace(/\s+/gu, "");
    return compact.replace(new RegExp("([A-Z]+)" + row + "(?![0-9])", "gu"), "$1#");
  }

  const formulas = {
    Z: ["X#*Y#"],
    AJ: ["X#*(1-AI#)"],
    AL: ["AJ#*AK#"],
    AP: ["AJ#*AO#"],
    AQ: ["W#+Z#+AH#+AP#+AA#+AL#+AM#", "W#+Z#+AH#+AP#+AA#+AL#"],
    AS: ["IFERROR(AT#/W#,0)"],
    AT: ["X#-AQ#"]
  };

  function rowCells(row) {
    return new Map(children(row, "c").map((cell) => [cell.getAttribute("r")?.match(/^[A-Z]+/u)?.[0], cell]));
  }

  function readRows(doc, strings) {
    const sheet = descendants(doc, "sheetData")[0];
    const rows = children(sheet, "row");
    const headers = rowCells(rows[0]);
    for (const [column, label] of Object.entries(requiredHeaders)) {
      if (cellValue(headers.get(column), strings)?.replace(/\s+/gu, " ").trim().toUpperCase() !== label.toUpperCase()) {
        throw new Error("Столбцы файла отличаются от выгрузки «Юнит-экономика общая».");
      }
    }

    const shared = new Map();
    const products = {};
    for (const row of rows.slice(1)) {
      const index = row.getAttribute("r");
      const cells = rowCells(row);

      // Shared-formula definitions can occur before the first populated SKU.
      for (const [column, cell] of cells) {
        const f = first(cell, "f");
        if (f?.getAttribute("t") === "shared" && f.textContent) {
          shared.set(f.getAttribute("si"), { column, text: normalizeFormula(f.textContent, index) });
        }
      }

      const article = cellValue(cells.get("E"), strings)?.trim();
      if (!/^\d+$/u.test(article ?? "") || Number(article) <= 0) continue;
      if (Object.hasOwn(products, article)) throw new Error("Артикул " + article + " встречается в файле дважды.");

      function number(column, optional = false) {
        const cell = cells.get(column);
        const value = cellValue(cell, strings)?.trim();
        if (optional && !value && cell?.getAttribute("t") !== "e") return 0;
        const parsed = Number(value);
        if (!value || cell?.getAttribute("t") === "e" || !Number.isFinite(parsed)) {
          throw new Error("Проверьте значение " + column + index + " для артикула " + article + ".");
        }
        return parsed;
      }

      function formula(column, accepted) {
        const field = first(cells.get(column), "f");
        const group = shared.get(field?.getAttribute("si"));
        const text = field?.textContent ? normalizeFormula(field.textContent, index) :
          group?.column === column ? group.text : "";
        if (!accepted.includes(text)) {
          throw new Error("Формула " + column + index + " отличается от поддерживаемой выгрузки.");
        }
        return text;
      }

      const used = Object.fromEntries(Object.entries(formulas).map(([column, accepted]) => [column, formula(column, accepted)]));
      products[article] = {
        cost: number("W"),
        commissionRate: number("Y"),
        logistics: number("AH"),
        spp: number("AI", true),
        acquiringRate: number("AK", true),
        taxRate: number("AO", true),
        ads: number("AA", true),
        storage: used.AQ.includes("AM#") ? number("AM", true) : 0
      };
    }
    if (!Object.keys(products).length) throw new Error("В выгрузке нет товаров с артикулом WB.");
    return products;
  }

  async function importWorkbook(file) {
    const read = openArchive(await file.arrayBuffer());
    const [workbookText, relationshipsText, stringsText] = await Promise.all([
      read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("xl/sharedStrings.xml", true)
    ]);
    const workbook = xmlDocument(workbookText);
    const relationships = xmlDocument(relationshipsText);
    const sheet = descendants(workbook, "sheet").find((item) => item.getAttribute("name")?.trim().toUpperCase() === sheetName);
    if (!sheet) throw new Error("В файле нет листа «ЮНИТ ЭКОНОМИКА».");

    const id = sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const part = descendants(relationships, "Relationship").find((item) => item.getAttribute("Id") === id);
    const target = part?.getAttribute("Target");
    if (!target || part.getAttribute("TargetMode") === "External") throw invalidZip();
    const partUrl = new URL(target, "https://xlsx.invalid/xl/workbook.xml");
    if (partUrl.origin !== "https://xlsx.invalid" || !partUrl.pathname.startsWith("/xl/worksheets/")) throw invalidZip();

    const strings = stringsText ? descendants(xmlDocument(stringsText), "si").map(stringContent) : [];
    return readRows(xmlDocument(await read(partUrl.pathname.slice(1))), strings);
  }

  globalThis.WbUnitEconomicsImport = importWorkbook;
})();
