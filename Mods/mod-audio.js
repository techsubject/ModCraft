(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  const DB_NAME = "dc_custom_audio_db";
  const STORE_NAME = "sounds";
  const discoveredSounds = new Set();
  const customAudioCache = new Map(); // soundName -> ArrayBuffer
  let listContainer = null;

  function openAudioDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(key, arrayBuffer) {
    const db = await openAudioDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(arrayBuffer, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbDelete(key) {
    const db = await openAudioDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getCatalogAudioAsset(assetId) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("dc_mod_asset_catalog", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return new Promise((resolve, reject) => {
      const request = db.transaction("assets", "readonly").objectStore("assets").get(assetId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  function dataUrlToBuffer(dataUrl) {
    const match = /^data:audio\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]+=*)$/i.exec(dataUrl || "");
    if (!match) throw new Error("This catalog item has invalid audio data.");
    const binary = atob(match[1]);
    if (binary.length < 256) throw new Error("This catalog item is empty or incomplete.");
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  }

  function getAudioMime(buffer) {
    const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4));
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return "audio/mpeg";
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio/mpeg";
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "audio/ogg";
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "audio/wav";
    return "application/octet-stream";
  }

  // Load saved audio buffers into memory immediately on startup
  const readyPromise = openAudioDB()
    .then(
      (db) =>
        new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          tx.oncomplete = () => {
            (keysReq.result || []).forEach((k, i) => {
              customAudioCache.set(k, valsReq.result[i]);
            });
            resolve();
          };
          tx.onerror = () => resolve();
        })
    )
    .catch(() => {});

  function getSoundKey(url) {
    try {
      const pathname = new URL(url, location.origin).pathname;
      const filename = decodeURIComponent(pathname.split("/").pop() || url);
      return filename.replace(/-[A-Za-z0-9_-]{8}(\.ogg)$/i, "$1");
    } catch {
      return url.split("/").pop()?.split("?")[0] || url;
    }
  }

  const oggUrlPattern = /\.ogg(?:[?#]|$)/i;

  function markDetectedSound(soundName) {
    if (!soundName || !/\.ogg$/i.test(soundName) || discoveredSounds.has(soundName)) return;
    discoveredSounds.add(soundName);
    renderSoundList();
    window.dispatchEvent(new Event("DC_AUDIO_SOUNDS_UPDATED"));
  }

  function refreshDiscoveredSounds() {
    let foundNewSound = false;
    const addFromUrl = (url) => {
      if (typeof url !== "string" || !oggUrlPattern.test(url)) return;
      const soundName = getSoundKey(url);
      if (!soundName || !/\.ogg$/i.test(soundName) || discoveredSounds.has(soundName)) return;
      discoveredSounds.add(soundName);
      foundNewSound = true;
    };

    performance.getEntriesByType("resource").forEach((entry) => addFromUrl(entry.name));
    document.querySelectorAll("audio, audio source, video source").forEach((element) => {
      addFromUrl(element.currentSrc || element.src || element.getAttribute("src"));
    });

    if (foundNewSound) {
      renderSoundList();
      window.dispatchEvent(new Event("DC_AUDIO_SOUNDS_UPDATED"));
    }
    return [...discoveredSounds].sort();
  }

  function renderSoundList() {
    if (!listContainer) return;
    listContainer.innerHTML = "";

    const allKeys = Array.from(new Set([...discoveredSounds, ...customAudioCache.keys()])).sort();
    if (allKeys.length === 0) {
      listContainer.innerHTML = `<div style="font-size:11px;color:#64748b;padding:6px 2px;">Play or click around to detect .ogg sounds...</div>`;
      return;
    }

    allKeys.forEach((soundName) => {
      const isReplaced = customAudioCache.has(soundName);
      const row = document.createElement("div");
      row.className = "dc-row" + (isReplaced ? " active" : "");
      row.style.cursor = "default";

      const textWrap = document.createElement("div");
      textWrap.className = "dc-row-text";
      textWrap.innerHTML = `
        <div class="dc-row-title">${soundName}</div>
        <div class="dc-row-sub">${isReplaced ? "Custom audio active" : "Default game audio"}</div>
      `;

      const actions = document.createElement("div");
      actions.style.cssText = "display:flex;gap:4px;";

      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "audio/*";
      fileInput.style.display = "none";
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const buffer = await file.arrayBuffer();
        await dbPut(soundName, buffer);
        customAudioCache.set(soundName, buffer);
        renderSoundList();
      });

      const replaceBtn = document.createElement("button");
      replaceBtn.className = "dc-btn";
      replaceBtn.style.padding = "4px 8px";
      replaceBtn.textContent = isReplaced ? "Swap" : "Replace";
      replaceBtn.addEventListener("click", () => fileInput.click());

      actions.append(fileInput, replaceBtn);

      if (isReplaced) {
        const resetBtn = document.createElement("button");
        resetBtn.className = "dc-btn danger";
        resetBtn.style.padding = "4px 8px";
        resetBtn.textContent = "Reset";
        resetBtn.addEventListener("click", async () => {
          await dbDelete(soundName);
          customAudioCache.delete(soundName);
          renderSoundList();
        });
        actions.appendChild(resetBtn);
      }

      row.append(textWrap, actions);
      listContainer.appendChild(row);
    });
  }

  Loader.registerFetchHook({
    modId: "audio",
    observeWhenDisabled: true,
    async onResponse(response, url) {
      if (!oggUrlPattern.test(url)) return response;

      await readyPromise;

      const soundName = getSoundKey(url);
      markDetectedSound(soundName);

      if (!Loader.isEnabled("audio")) return response;

      const customBuffer = customAudioCache.get(soundName);
      if (!customBuffer) return response;

      return new Response(customBuffer.slice(0), {
        status: 200,
        statusText: "OK",
        headers: { "Content-Type": getAudioMime(customBuffer) }
      });
    }
  });

  const blobUrlCache = new Map();

  async function resetSound(soundName) {
    await readyPromise;
    await dbDelete(soundName);
    customAudioCache.delete(soundName);
    const blobUrl = blobUrlCache.get(soundName);
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrlCache.delete(soundName);
    renderSoundList();
  }

  window.__DCModAudio = {
    getDetectedSounds() {
      return refreshDiscoveredSounds();
    },
    async applyCatalogAsset(assetId, soundName) {
      await readyPromise;
      if (!discoveredSounds.has(soundName)) throw new Error("That DashCraft sound has not been detected yet.");
      const asset = await getCatalogAudioAsset(assetId);
      if (!asset || asset.kind !== "audio") throw new Error("The selected catalog audio could not be found.");
      const buffer = dataUrlToBuffer(asset.dataUrl);
      await dbPut(soundName, buffer);
      customAudioCache.set(soundName, buffer);
      const oldBlobUrl = blobUrlCache.get(soundName);
      if (oldBlobUrl) URL.revokeObjectURL(oldBlobUrl);
      blobUrlCache.delete(soundName);
      renderSoundList();
    },
    resetSound,
    async resetAllSounds() {
      await readyPromise;
      const names = [...customAudioCache.keys()];
      await Promise.all(names.map((soundName) => dbDelete(soundName)));
      names.forEach((soundName) => {
        customAudioCache.delete(soundName);
        const blobUrl = blobUrlCache.get(soundName);
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        blobUrlCache.delete(soundName);
      });
      renderSoundList();
    }
  };

  function getCustomBlobUrl(soundName) {
    const customBuffer = customAudioCache.get(soundName);
    if (!customBuffer) return null;
    if (!blobUrlCache.has(soundName)) {
      blobUrlCache.set(soundName, URL.createObjectURL(new Blob([customBuffer], { type: getAudioMime(customBuffer) })));
    }
    return blobUrlCache.get(soundName);
  }

  function handleMediaUrl(url) {
    if (typeof url !== "string" || !oggUrlPattern.test(url)) return url;
    const soundName = getSoundKey(url);
    markDetectedSound(soundName);
    return getCustomBlobUrl(soundName) || url;
  }

  const xhrSoundNames = new WeakMap();
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (...args) {
    const requestUrl = String(args[1] || "");
    if (oggUrlPattern.test(requestUrl)) {
      const soundName = getSoundKey(requestUrl);
      xhrSoundNames.set(this, soundName);
      markDetectedSound(soundName);
    } else {
      xhrSoundNames.delete(this);
    }
    return originalXhrOpen.apply(this, args);
  };

  const originalXhrResponse = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response");
  if (originalXhrResponse?.get && originalXhrResponse.configurable) {
    Object.defineProperty(XMLHttpRequest.prototype, "response", {
      get() {
        const soundName = xhrSoundNames.get(this);
        const customBuffer = soundName && Loader.isEnabled("audio") ? customAudioCache.get(soundName) : null;
        if (customBuffer && this.readyState === XMLHttpRequest.DONE) {
          if (this.responseType === "arraybuffer") return customBuffer.slice(0);
          if (this.responseType === "blob") return new Blob([customBuffer], { type: getAudioMime(customBuffer) });
        }
        return originalXhrResponse.get.call(this);
      },
      configurable: true
    });
  }

  const originalXhrGetResponseHeader = XMLHttpRequest.prototype.getResponseHeader;
  XMLHttpRequest.prototype.getResponseHeader = function (name) {
    const soundName = xhrSoundNames.get(this);
    const customBuffer = soundName && Loader.isEnabled("audio") ? customAudioCache.get(soundName) : null;
    if (customBuffer && String(name).toLowerCase() === "content-type") return getAudioMime(customBuffer);
    return originalXhrGetResponseHeader.call(this, name);
  };

  const origSrcDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  if (origSrcDescriptor?.set) {
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      get() {
        return origSrcDescriptor.get.call(this);
      },
      set(val) {
        return origSrcDescriptor.set.call(this, handleMediaUrl(val));
      },
      configurable: true
    });
  }

  const origSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this instanceof HTMLMediaElement && name.toLowerCase() === "src") {
      value = handleMediaUrl(value);
    }
    return origSetAttribute.call(this, name, value);
  };

  function mountAudioUI() {
    const panel = document.getElementById("dcPanel-audio");
    if (!panel || panel.dataset.mounted) return;
    panel.dataset.mounted = "1";

    const headerRow = document.createElement("div");
    headerRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";

    const info = document.createElement("div");
    info.style.cssText = "font-size:10.5px;color:#94a3b8;line-height:1.35;";
    info.textContent = "Swap detected .ogg sound effects & music.";

    const reloadBtn = document.createElement("button");
    reloadBtn.className = "dc-btn";
    reloadBtn.style.cssText = "flex:0 0 auto;padding:5px 10px;";
    reloadBtn.textContent = "Reload";
    reloadBtn.addEventListener("click", () => location.reload());

    headerRow.append(info, reloadBtn);
    panel.appendChild(headerRow);

    listContainer = document.createElement("div");
    listContainer.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto;";
    panel.appendChild(listContainer);

    readyPromise.then(renderSoundList);
  }

  if (document.getElementById("dcPanel-audio")) mountAudioUI();
  else window.addEventListener("DC_HUB_READY", mountAudioUI);
})();
