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
      const filename = pathname.split("/").pop() || url;
      return filename.replace(/-[A-Za-z0-9_-]{8}(\.ogg)$/i, "$1");
    } catch {
      return url.split("/").pop()?.split("?")[0] || url;
    }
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
    async onResponse(response, url) {
      if (!/\.ogg(\?|$)/i.test(url)) return response;

      await readyPromise;

      const soundName = getSoundKey(url);
      if (!discoveredSounds.has(soundName)) {
        discoveredSounds.add(soundName);
        renderSoundList();
      }

      const customBuffer = customAudioCache.get(soundName);
      if (!customBuffer) return response;

      return new Response(customBuffer.slice(0), {
        status: 200,
        statusText: "OK",
        headers: { "Content-Type": "audio/ogg" }
      });
    }
  });

  const blobUrlCache = new Map();

  function getCustomBlobUrl(soundName) {
    const customBuffer = customAudioCache.get(soundName);
    if (!customBuffer) return null;
    if (!blobUrlCache.has(soundName)) {
      blobUrlCache.set(soundName, URL.createObjectURL(new Blob([customBuffer], { type: "audio/ogg" })));
    }
    return blobUrlCache.get(soundName);
  }

  function handleMediaUrl(url) {
    if (typeof url !== "string" || !/\.ogg(\?|$)/i.test(url)) return url;
    const soundName = getSoundKey(url);
    if (!discoveredSounds.has(soundName)) {
      discoveredSounds.add(soundName);
      renderSoundList();
    }
    return getCustomBlobUrl(soundName) || url;
  }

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