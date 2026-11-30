(() => {
  const STORAGE_KEY = "__dc_mod_loader_state";
  const DEFAULTS = { overrider: true, dashmap: false, gridsize: true, accounts: true, skinunlocker: false, audio: false};

  function syncToPage(mods) {
    const merged = { ...DEFAULTS, ...(mods || {}) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    window.postMessage({ type: "DC_MODS_STATE", mods: merged }, "*");
    chrome.runtime.sendMessage({
      type: "DC_SYNC_RULESET",
      enabled: Boolean(merged.gridsize || merged.accounts)
    }).catch(() => {});
  }

  chrome.storage.local.get("dcMods", ({ dcMods }) => {
    if (!dcMods) {
      chrome.storage.local.set({ dcMods: DEFAULTS });
    }
    syncToPage(dcMods);
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "DC_MODS_UPDATED") {
      syncToPage(msg.mods);
    }
  });

  window.addEventListener("message", (e) => {
    if (e.data?.type === "DC_SAVE_MODS_FROM_PAGE" && e.data.mods) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(e.data.mods));
      chrome.storage.local.set({ dcMods: e.data.mods });
      chrome.runtime.sendMessage({
        type: "DC_SYNC_RULESET",
        enabled: Boolean(e.data.mods.gridsize || e.data.mods.accounts)
      }).catch(() => {});
    }
  });
})();
