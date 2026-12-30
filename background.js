importScripts("economics.js", "price-columns.js");

const { workbookKey, rowLayoutKey } = globalThis.WbUnitEconomics;
const { storageKey: visibleColumnsKey } = globalThis.WbPriceColumns;
const [pricesScript] = chrome.runtime.getManifest().content_scripts;

async function connectTab(tabId) {
  try {
    if (await chrome.tabs.sendMessage(tabId, "wb-unit-economics-ready", { frameId: 0 })) return;
  } catch {
    // The tab may have been open before the extension was loaded.
  }

  const target = { tabId };
  const [injection] = await chrome.scripting.executeScript({ target, files: pricesScript.js });
  if (injection.result) {
    await chrome.scripting.insertCSS({
      target: { tabId, documentIds: [injection.documentId] },
      files: pricesScript.css
    });
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || ![workbookKey, rowLayoutKey, visibleColumnsKey].some((key) => Object.hasOwn(changes, key))) return;

  void chrome.tabs.query({ url: pricesScript.matches }).then((tabs) =>
    // A tab can close or leave the WB site between the query and injection.
    Promise.allSettled(tabs.map(({ id }) => connectTab(id)))
  ).catch(console.error);
});
