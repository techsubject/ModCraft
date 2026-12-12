(() => {
  const STORAGE_KEY = "__dc_mod_loader_state";
  const SKIDMARKS_STORAGE_KEY = "__dc_skidmarks_data_url";
  const DEFAULTS = { overrider: true, dashmap: false, gridsize: true, accounts: true, skinunlocker: false, audio: false, skidmarks: false, smoke: false, ghosts: true};
  document.documentElement.dataset.dcSmokeUrl = chrome.runtime.getURL("Assets/rainbow_smoke.png");

  const bundledCatalogImages = [
    { id: "real-trollface", name: "Trollface", path: "Assets/catalog/trollface.png" },
    { id: "real-nyan-cat", name: "Nyan Cat", path: "Assets/catalog/nyan-cat.png" },
    { id: "real-dababy-car", name: "DaBaby Car", path: "Assets/catalog/dababy-car.png" },
    { id: "real-success-kid", name: "Success Kid", path: "Assets/catalog/success-kid.png" },
    { id: "real-grumpy-cat", name: "Grumpy Cat", path: "Assets/catalog/grumpy-cat.png" },
    { id: "real-doge", name: "Doge", path: "Assets/catalog/doge.png" },
    { id: "real-distracted-boyfriend", name: "Distracted Boyfriend", path: "Assets/catalog/distracted-boyfriend.png" },
    { id: "real-this-is-fine", name: "This Is Fine", path: "Assets/catalog/this-is-fine.png" },
    { id: "real-surprised-pikachu", name: "Surprised Pikachu", path: "Assets/catalog/surprised-pikachu.png" },
    { id: "real-coffin-dance", name: "Coffin Dance", path: "Assets/catalog/coffin-dance.png" },
    { id: "real-roll-safe", name: "Roll Safe", path: "Assets/catalog/roll-safe.png" },
    { id: "real-stonks", name: "Stonks", path: "Assets/catalog/stonks.png" },
    { id: "real-bernie-mittens", name: "Bernie Mittens", path: "Assets/catalog/bernie-mittens.png" },
    { id: "real-drake-hotline-bling", name: "Drake Hotline Bling", path: "Assets/catalog/drake-hotline-bling.png" },
    { id: "real-woman-yelling-cat", name: "Woman Yelling at Cat", path: "Assets/catalog/woman-yelling-cat.png" },
    { id: "real-el-risitas", name: "El Risitas", path: "Assets/catalog/el-risitas.png" },
    { id: "real-big-chungus", name: "Big Chungus", path: "Assets/catalog/big-chungus.png" },
    { id: "real-spiderman-pointing", name: "Spider-Man Pointing", path: "Assets/catalog/spiderman-pointing.png" },
    { id: "real-madagascar-penguin", name: "Madagascar Penguin", path: "Assets/catalog/madagascar-penguin.png" },
    { id: "real-pepe-frog", name: "Pepe Frog", path: "Assets/catalog/pepe-frog.png" },
    { id: "real-hide-the-pain-harold", name: "Hide the Pain Harold", path: "Assets/catalog/hide-the-pain-harold.png" },
    { id: "real-mocking-spongebob", name: "Mocking SpongeBob", path: "Assets/catalog/mocking-spongebob.png" },
    { id: "real-among-us-pointing", name: "Among Us Pointing", path: "Assets/catalog/among-us-pointing.png" },
    { id: "real-crying-cat", name: "Crying Cat", path: "Assets/catalog/crying-cat.png" },
    { id: "real-raccoon", name: "Raccoon", path: "Assets/catalog/raccoon.png" },
    { id: "skidmarks-01", name: "Straight Skidmarks", path: "Assets/catalog/skidmarks-01.png" },
    { id: "skidmarks-02", name: "Left Turn Skidmarks", path: "Assets/catalog/skidmarks-02.png" },
    { id: "skidmarks-03", name: "Right Turn Skidmarks", path: "Assets/catalog/skidmarks-03.png" },
    { id: "skidmarks-04", name: "Burnout Skidmarks", path: "Assets/catalog/skidmarks-04.png" },
    { id: "skidmarks-05", name: "S-Curve Skidmarks", path: "Assets/catalog/skidmarks-05.png" },
    { id: "skidmarks-06", name: "Long Drift Skidmarks", path: "Assets/catalog/skidmarks-06.png" }
  ];
  const bundledCatalogAudio = [
    { id: "sample-sound-csupo", name: "DYLMWYTDH Csupo", path: "Assets/catalog/dylmwytdh-csupo.ogg" }
  ];
  const audioAsDataUrl = async (item) => {
    const response = await fetch(chrome.runtime.getURL(item.path));
    if (!response.ok) throw new Error("Could not load " + item.path);
    const blob = await response.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read " + item.path));
      reader.readAsDataURL(blob);
    });
    return { id: item.id, kind: "audio", name: item.name, category: "Meme", source: "ModCraft", dataUrl };
  };
  const imageAsDataUrl = async (item) => {
    const response = await fetch(chrome.runtime.getURL(item.path));
    if (!response.ok) throw new Error("Could not load " + item.path);
    const blob = await response.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read " + item.path));
      reader.readAsDataURL(blob);
    });
    return { id: item.id, kind: "skidmarks", name: item.name, dataUrl };
  };
  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.data?.type !== "DC_REQUEST_CATALOG_SEED") return;
    try {
      const assets = await Promise.all(bundledCatalogImages.map(imageAsDataUrl));
      window.postMessage({ type: "DC_CATALOG_SEED_DATA", assets }, "*");
    } catch (error) {
      console.warn("[ModCraft] Could not load bundled catalog images:", error);
      window.postMessage({ type: "DC_CATALOG_SEED_DATA", assets: [] }, "*");
    }
  });

  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.data?.type !== "DC_REQUEST_CATALOG_AUDIO_SEED") return;
    try {
      const assets = await Promise.all(bundledCatalogAudio.map(audioAsDataUrl));
      window.postMessage({ type: "DC_CATALOG_AUDIO_SEED_DATA", assets }, "*");
    } catch (error) {
      console.warn("[ModCraft] Could not load bundled catalog audio:", error);
      window.postMessage({ type: "DC_CATALOG_AUDIO_SEED_DATA", assets: [] }, "*");
    }
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.type !== "DC_FETCH_MYINSTANTS_SOUNDS") return;
    const requestId = event.data.requestId;
    chrome.runtime.sendMessage({ type: "DC_FETCH_MYINSTANTS_SOUNDS" }).then((result) => {
      window.postMessage({ type: "DC_MYINSTANTS_SOUNDS_RESULT", requestId, result }, "*");
    }).catch((error) => {
      window.postMessage({ type: "DC_MYINSTANTS_SOUNDS_RESULT", requestId, result: { dataUrls: {}, error: String(error) } }, "*");
    });
  });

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
    if (event.data?.type === "DC_SAVE_SKIDMARKS_TEXTURE") {
      const dataUrl = event.data.dataUrl;
      const validDataUrl = typeof dataUrl === "string" && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl);
      if (validDataUrl) chrome.storage.local.set({ dcSkidmarksTexture: dataUrl });
      else chrome.storage.local.remove("dcSkidmarksTexture");
    }
  });
})();
