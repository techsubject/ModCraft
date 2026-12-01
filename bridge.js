(() => {
  const STORAGE_KEY = "__dc_mod_loader_state";
  const SKIDMARKS_STORAGE_KEY = "__dc_skidmarks_data_url";
  const DEFAULTS = { overrider: true, dashmap: false, gridsize: true, accounts: true, skinunlocker: false, audio: false, skidmarks: false, smoke: false, ghosts: true};
  document.documentElement.dataset.dcSmokeUrl = chrome.runtime.getURL("Assets/rainbow_smoke.png");

  function syncToPage(mods) {
    const merged = { ...DEFAULTS, ...(mods || {}) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    window.postMessage({ type: "DC_MODS_STATE", mods: merged }, "*");
    chrome.runtime.sendMessage({
      type: "DC_SYNC_RULESET",
      enabled: Boolean(merged.gridsize || merged.accounts)
    }).catch(() => {});
  }

  function syncSkidmarksTexture(dataUrl) {
    const validDataUrl = typeof dataUrl === "string" && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl);
    try {
      if (validDataUrl) localStorage.setItem(SKIDMARKS_STORAGE_KEY, dataUrl);
      else localStorage.removeItem(SKIDMARKS_STORAGE_KEY);
    } catch {}
    window.postMessage({ type: "DC_SKIDMARKS_TEXTURE", dataUrl: validDataUrl ? dataUrl : "" }, "*");
  }

  chrome.storage.local.get(["dcMods", "dcSkidmarksTexture"], ({ dcMods, dcSkidmarksTexture }) => {
    if (!dcMods) chrome.storage.local.set({ dcMods: DEFAULTS });
    syncToPage(dcMods);
    syncSkidmarksTexture(dcSkidmarksTexture);
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "DC_MODS_UPDATED") syncToPage(msg.mods);
    if (msg?.type === "DC_SKIDMARKS_TEXTURE_UPDATED") syncSkidmarksTexture(msg.dataUrl);
  });

  window.addEventListener("message", (event) => {
    if (event.data?.type === "DC_SAVE_MODS_FROM_PAGE" && event.data.mods) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(event.data.mods));
      chrome.storage.local.set({ dcMods: event.data.mods });
      chrome.runtime.sendMessage({
        type: "DC_SYNC_RULESET",
        enabled: Boolean(event.data.mods.gridsize || event.data.mods.accounts)
      }).catch(() => {});
    }
  });
})();
