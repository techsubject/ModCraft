(() => {
  "use strict";
  if (window.__DCModLoader) return;

  const STORAGE_KEY = "__dc_mod_loader_state";
  const DEFAULTS = { overrider: true, dashmap: false, gridsize: true, accounts: true, skinunlocker: false, audio: false, skidmarks: false, smoke: false, ghosts: true};

  function readState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
    } catch {
      return { ...DEFAULTS };
    }
  }

  const state = readState();
  const requestHooks = [];
  const responseHooks = [];
  const bundlePatchers = [];
  const stateListeners = new Set();

  const Loader = {
    state,
    isEnabled(modId) {
      return Boolean(state[modId]);
    },
    setEnabled(modId, value) {
      state[modId] = Boolean(value);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      window.postMessage({ type: "DC_SAVE_MODS_FROM_PAGE", mods: { ...state } }, "*");
      window.postMessage({ type: "DC_MODS_STATE", mods: { ...state } }, "*");
      stateListeners.forEach((fn) => fn({ ...state }));
    },
    onStateChange(fn) {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    registerFetchHook({ modId, onRequest, onResponse, observeWhenDisabled = false }) {
      if (onRequest) requestHooks.push({ modId, fn: onRequest });
      if (onResponse) responseHooks.push({ modId, fn: onResponse, observeWhenDisabled });
    },
    registerBundlePatcher(modId, patchFn) {
      bundlePatchers.push({ modId, fn: patchFn });
    },
    realFetch: window.fetch.bind(window)
  };

  window.__DCModLoader = Loader;

  // Unified window.fetch wrapper so mods never overwrite each other
  window.fetch = async function (input, options = {}) {
    let reqInput = input;
    let reqOptions = options;

    for (const hook of requestHooks) {
      if (!Loader.isEnabled(hook.modId)) continue;
      try {
        const result = await hook.fn(reqInput, reqOptions);
        if (result) {
          reqInput = result.input ?? reqInput;
          reqOptions = result.options ?? reqOptions;
        }
      } catch (err) {
        console.warn(`[ModLoader:${hook.modId}] Request hook error:`, err);
      }
    }

    let currentResponse = await Loader.realFetch(reqInput, reqOptions);
    const url = typeof reqInput === "string" ? reqInput : reqInput?.url || "";

    for (const hook of responseHooks) {
      if (!Loader.isEnabled(hook.modId) && !hook.observeWhenDisabled) continue;
      try {
        const modified = await hook.fn(currentResponse, url);
        if (modified instanceof Response) {
          currentResponse = modified;
        }
      } catch (err) {
        console.warn(`[ModLoader:${hook.modId}] Response hook error:`, err);
      }
    }

    return currentResponse;
  };

  window.addEventListener("message", (e) => {
    if (e.data?.type === "DC_MODS_STATE" && e.data.mods) {
      Object.assign(state, e.data.mods);
      stateListeners.forEach((fn) => fn({ ...state }));
    }
  });

  // Prevent Three.js from eating keystrokes when typing in mod inputs
  const origAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if ((type === "keydown" || type === "keypress" || type === "keyup") && typeof listener === "function") {
      const wrapped = function (event) {
        const active = document.activeElement;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;
        return listener.call(this, event);
      };
      return origAddEventListener.call(this, type, wrapped, options);
    }
    return origAddEventListener.call(this, type, listener, options);
  };

  // Shared live variables for the patched game bundle
  window.__DCGridState = {
    gridSize: 15,
    rotationAngle: 90
  };

  // In-Game Mod Menu (Press TAB)
  let hubVisible = false;
  let closeCatalogView = null;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.getElementById("dcHubCard")?.classList.contains("dc-catalog-open")) {
      closeCatalogView?.();
      e.preventDefault();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const card = document.getElementById("dcHubCard");
      if (card?.classList.contains("dc-catalog-open")) {
        closeCatalogView?.();
        hubVisible = false;
        card.classList.add("dc-hidden");
        return;
      }
      if (!Object.values(Loader.state).some(Boolean)) return;
      hubVisible = !hubVisible;
      if (card) card.classList.toggle("dc-hidden", !hubVisible);
    }
  });

  function buildHubUI() {
    if (document.getElementById("dcHubRoot")) return;

    const style = document.createElement("style");
    style.textContent = `
      #dcHubRoot {
        position: fixed; inset: 0; z-index: 2147483640;
        pointer-events: none;
        font-family: inherit;
      }
      #dcHubCard {
        position: absolute; top: 20px; left: 20px; width: 312px;
        background: rgba(15, 23, 42, 0.88);
        backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 16px;
        box-shadow: 0 20px 45px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08);
        color: #f8fafc; pointer-events: auto; overflow: hidden;
        transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      }
      #dcHubCard.dc-hidden {
        opacity: 0; transform: translateY(-16px) scale(0.97); pointer-events: none;
      }
      #dcHubRoot.dc-catalog-mode::before {
        content:""; position:fixed; inset:0; z-index:0;
        background:rgba(2,6,23,.58); backdrop-filter:blur(3px); pointer-events:auto;
      }
      #dcHubCard.dc-catalog-open {
        position:fixed; inset:0; width:100vw; height:100vh; height:100dvh;
        max-height:none; overflow:hidden; display:flex; flex-direction:column;
        transform:none; z-index:1; border-radius:0;
      }
      #dcHubCard.dc-catalog-open.dc-hidden { transform:translateY(-8px) scale(.99); }
      #dcMainMenuCatalogButton { color:#61ddff !important; }
      #dcMainMenuCatalogButton:hover { filter:brightness(1.2); }
      .dc-header {
        display: flex; align-items: center; justify-content: space-between;
        padding: 13px 16px;
        background: linear-gradient(135deg, rgba(56, 189, 248, 0.18), rgba(99, 102, 241, 0.18));
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      .dc-title-wrap { display: flex; align-items: center; gap: 8px; }
      .dc-logo-dot {
        width: 9px; height: 9px; border-radius: 50%;
        background: #38bdf8; box-shadow: 0 0 10px #38bdf8;
      }
      .dc-title { font-size: 13px; font-weight: 700; letter-spacing: 0.3px; }
      .dc-kbd {
        font-size: 10px; font-weight: 600; color: #94a3b8;
        background: rgba(30, 41, 59, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.24);
        border-radius: 6px; padding: 2px 6px;
      }
      .dc-tabs {
        display: flex; gap: 4px; padding: 8px 12px 0;
        border-bottom: 1px solid rgba(148, 163, 184, 0.12);
      }
      .dc-tab {
        flex: 1; padding: 7px 6px; font-size: 11px; font-weight: 600;
        color: #94a3b8; background: transparent; border: none;
        border-bottom: 2px solid transparent; cursor: pointer;
        transition: color 0.15s, border-color 0.15s;
      }
      .dc-tab:hover { color: #e2e8f0; }
      .dc-tab.active { color: #38bdf8; border-bottom-color: #38bdf8; }
      .dc-tab.dc-tab-hidden { display: none; }
      .dc-panel {
        display: none;
        padding: 12px 14px 14px;
        flex-direction: column;
        gap: 8px;
      }
      .dc-panel.active { display: flex; }
      .dc-row {
        display: flex; align-items: center; justify-content: space-between;
        padding: 8px 10px; border-radius: 10px;
        background: rgba(30, 41, 59, 0.45); border: 1px solid transparent;
        cursor: pointer; user-select: none; transition: all 0.15s ease;
      }
      .dc-row:hover { background: rgba(30, 41, 59, 0.8); border-color: rgba(148, 163, 184, 0.16); }
      .dc-row.active { background: rgba(14, 165, 233, 0.12); border-color: rgba(56, 189, 248, 0.35); }
      .dc-row-text { display: flex; flex-direction: column; gap: 2px; }
      .dc-row-title { font-size: 12px; font-weight: 600; color: #e2e8f0; }
      .dc-row.active .dc-row-title { color: #7dd3fc; }
      .dc-row-sub { font-size: 10px; color: #64748b; }
      .dc-switch {
        width: 34px; height: 19px; border-radius: 999px;
        background: rgba(71, 85, 105, 0.65); padding: 2px;
        transition: background 0.2s ease; flex-shrink: 0;
      }
      .dc-knob {
        width: 15px; height: 15px; border-radius: 50%; background: #cbd5e1;
        transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease;
      }
      .dc-row.active .dc-switch { background: #0ea5e9; }
      .dc-row.active .dc-knob { transform: translateX(15px); background: #fff; }
      .dc-stepper { display: flex; align-items: center; gap: 6px; }
      .dc-step-btn {
        width: 24px; height: 24px; border-radius: 6px;
        background: rgba(51, 65, 85, 0.8); color: #e2e8f0;
        border: 1px solid rgba(148, 163, 184, 0.2);
        font-size: 13px; font-weight: 700; cursor: pointer;
        display: flex; align-items: center; justify-content: center;
      }
      .dc-step-btn:hover { background: rgba(56, 189, 248, 0.25); color: #7dd3fc; }
      .dc-step-val {
        min-width: 34px; text-align: center;
        font-size: 12px; font-weight: 700; color: #38bdf8;
      }
      .dc-btn-group { display: flex; gap: 6px; }
      .dc-catalog-group[data-catalog-category="skidmarks"] > .dc-btn-group { margin-bottom: 12px; }
      .dc-btn {
        flex: 1; padding: 7px 8px; border-radius: 8px;
        background: rgba(56, 189, 248, 0.16); color: #7dd3fc;
        border: 1px solid rgba(56, 189, 248, 0.32);
        font-size: 11px; font-weight: 600; cursor: pointer;
        transition: background 0.15s;
      }
      .dc-btn:hover { background: rgba(56, 189, 248, 0.28); }
      .dc-btn.danger {
        background: rgba(244, 63, 94, 0.15); color: #fda4af;
        border-color: rgba(244, 63, 94, 0.3);
      }
      .dc-btn.danger:hover { background: rgba(244, 63, 94, 0.28); }
      .dc-select {
        width: 100%; box-sizing: border-box; background: rgba(2, 6, 23, 0.75);
        border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 10px;
        padding: 8px 10px; color: #f8fafc; font-size: 12px; outline: none;
      }
      .dc-footer {
        display:flex; align-items:center; justify-content:space-between; gap:8px;
        padding:8px 12px; border-top:1px solid rgba(148,163,184,.14);
        color:#64748b; font-size:10px;
      }
      .dc-footer .dc-btn { flex:0 0 auto; padding:6px 10px; }
      .dc-catalog-panel { display:none; padding:12px; background:linear-gradient(155deg,rgba(16,31,57,.45),rgba(5,16,34,.35)); }
      .dc-catalog-panel .dc-btn { text-transform:uppercase; letter-spacing:.3px; font-weight:700; border-radius:7px; }
      .dc-catalog-panel.active { display:flex; flex:1; flex-direction:column; min-height:0; }
      #dcHubCard.dc-catalog-open .dc-tabs,
      #dcHubCard.dc-catalog-open .dc-panel,
      #dcHubCard.dc-catalog-open .dc-footer { display:none; }
      .dc-catalog-head { display:flex; align-items:center; gap:10px; margin-bottom:10px; flex:none; }
      .dc-catalog-head strong { flex:1; text-align:center; }
      .dc-catalog-head strong { font-size:13px; font-weight:800; letter-spacing:.35px; color:#f8fafc; text-transform:uppercase; }
      .dc-catalog-nav { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; padding:0 0 10px; border-bottom:1px solid rgba(148,163,184,.14); flex:none; }
      .dc-catalog-nav-btn { min-width:0; padding:9px 10px; border-radius:9px; color:#a9bdd3; background:rgba(15,31,53,.86); border:1px solid rgba(122,184,235,.16); font-size:11px; font-weight:800; letter-spacing:.35px; cursor:pointer; }
      .dc-catalog-nav-btn:hover { color:#e0f2fe; border-color:rgba(56,189,248,.4); }
      .dc-catalog-nav-btn.active { color:#e0f7ff; border-color:rgba(56,189,248,.72); background:linear-gradient(135deg,rgba(14,165,233,.3),rgba(99,102,241,.24)); box-shadow:0 0 16px rgba(14,165,233,.12); }
      .dc-catalog-scroll { flex:1; min-height:0; overflow:auto; padding:0 2px 8px 0; }
      .dc-catalog-group { margin:10px 0 14px; }
      .dc-catalog-group h3 { margin:0 0 6px; color:#69d5ff; font-size:12px; font-weight:800; letter-spacing:.65px; text-transform:uppercase; }
      .dc-catalog-list { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; align-items:stretch; }
      .dc-catalog-item { display:flex; flex-direction:column; gap:7px; min-width:0; padding:8px; border-radius:12px; background:linear-gradient(145deg,rgba(23,43,70,.92),rgba(12,26,47,.96)); border:1px solid rgba(122,184,235,.16); transition:transform .15s,border-color .15s,background .15s; }
      .dc-catalog-item:hover { transform:translateY(-2px); border-color:rgba(56,189,248,.4); background:linear-gradient(145deg,rgba(31,58,91,.96),rgba(14,32,55,.98)); }
      .dc-catalog-empty { color:#64748b; font-size:10px; padding:4px 2px; }
      .dc-catalog-row { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:stretch; gap:6px; padding:0; border:0; background:transparent; }
      .dc-catalog-row:hover { background:transparent; border-color:transparent; transform:none; }
      .dc-catalog-row img { grid-column:1/-1; width:100%; height:108px; object-fit:contain; border-radius:8px; background:rgba(5,14,28,.8); }
      .dc-catalog-name { grid-column:1/-1; min-width:0; min-height:2.4em; overflow-wrap:anywhere; color:#f1f5f9; font-size:12px; font-weight:700; display:flex; align-items:center; }
      .dc-catalog-tag { grid-column:1/-1; width:max-content; max-width:100%; padding:3px 7px; border:1px solid rgba(56,189,248,.18); border-radius:999px; background:rgba(56,189,248,.1); color:#7dd3fc; font-size:9px; font-weight:800; letter-spacing:.45px; text-transform:uppercase; }
      .dc-catalog-row .dc-btn { min-width:0; padding:6px 5px; font-size:9px; }
      .dc-catalog-row.dc-catalog-row-no-remove .dc-btn { grid-column:1 / -1; }
      .dc-catalog-apply { display:none; align-items:center; gap:7px; padding:0 7px 4px; }
      .dc-catalog-apply.active { display:grid; grid-template-columns:minmax(0,1fr) auto auto; }
      .dc-catalog-apply .dc-select { flex:1; min-width:0; padding:6px 8px; font-size:10px; }
      .dc-catalog-apply .dc-btn { flex:0 0 auto; padding:6px 9px; }
      .dc-catalog-status { min-height:13px; margin-top:5px; color:#94a3b8; font-size:10px; overflow-wrap:anywhere; }
      .dc-catalog-hint { margin:2px 0 6px; color:#94a3b8; font-size:10px; line-height:1.35; }
      .dc-catalog-input { display:none; }
      @media (max-width:1100px) { .dc-catalog-list { grid-template-columns:repeat(4,minmax(0,1fr)); } }
      @media (max-width:820px) { .dc-catalog-list { grid-template-columns:repeat(3,minmax(0,1fr)); } }
      @media (max-width:580px) { .dc-catalog-list { grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; } .dc-catalog-panel { padding:9px; } .dc-catalog-item { padding:6px; } }
      @media (max-width:360px) { .dc-catalog-list { grid-template-columns:minmax(0,1fr); } .dc-catalog-head { gap:5px; } .dc-catalog-head strong { font-size:10px; } .dc-catalog-nav { gap:4px; } .dc-catalog-nav-btn { padding:8px 4px; font-size:9px; } }
    `;
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "dcHubRoot";

    const card = document.createElement("div");
    card.id = "dcHubCard";
    card.className = "dc-hidden";

    card.innerHTML = `
      <div class="dc-header">
        <div class="dc-title-wrap">
          <span class="dc-logo-dot"></span>
          <span class="dc-title">DashCraft Tools</span>
        </div>
        <span class="dc-kbd">TAB</span>
      </div>
      <div class="dc-tabs">
        <button class="dc-tab active" data-tab="overrider">Track Overrider</button>
        <button class="dc-tab" data-tab="audio">Audio</button>
        <button class="dc-tab" data-tab="ghosts">Ghosts</button>
      </div>
      <div class="dc-panel active" id="dcPanel-overrider"></div>
      <div class="dc-panel" id="dcPanel-audio"></div>
      <div class="dc-panel" id="dcPanel-ghosts"></div>
      <div class="dc-footer"><span>ModCraft</span><button class="dc-btn" id="dcCatalogOpen" type="button">Asset catalog</button></div>
      <section class="dc-catalog-panel" id="dcCatalogPanel" aria-label="ModCraft asset catalog">
        <div class="dc-catalog-head"><button class="dc-btn" id="dcCatalogBack" type="button">Back</button><strong>DashCraft Asset Catalog</strong><button class="dc-btn" id="dcResetAllAudio" type="button" title="Restore every replaced game sound">Reset all sounds</button></div>
        <nav class="dc-catalog-nav" aria-label="Asset categories">
          <button class="dc-catalog-nav-btn active" type="button" data-catalog-filter="all" aria-pressed="true">All</button>
          <button class="dc-catalog-nav-btn" type="button" data-catalog-filter="skidmarks" aria-pressed="false">Skidmarks</button>
          <button class="dc-catalog-nav-btn" type="button" data-catalog-filter="sounds" aria-pressed="false">Sounds</button>
          <button class="dc-catalog-nav-btn" type="button" data-catalog-filter="music" aria-pressed="false">Music</button>
        </nav>
        <div class="dc-catalog-scroll">
          <div class="dc-catalog-hint dc-catalog-notice">Open Race Mode first so all game sounds become available. Choose audio here; your selections will still be set when you return to the race.</div>
          <div class="dc-catalog-group" data-catalog-category="skidmarks"><h3>Skidmarks</h3><div class="dc-btn-group"><button class="dc-btn" id="dcResetSkidmarks" type="button">Reset to default</button><button class="dc-btn" id="dcAddSkidmark" type="button">Add image</button></div><div class="dc-catalog-list" id="dcSkidmarkAssets"></div></div>
          <div class="dc-catalog-group" data-catalog-category="sounds"><h3>Sound effects</h3><div class="dc-catalog-hint">Preview a sound or apply it to a detected DashCraft sound.</div><div class="dc-catalog-list" id="dcAudioAssets"></div><button class="dc-btn" id="dcAddAudio" type="button">Add sound</button></div>
          <div class="dc-catalog-group" data-catalog-category="music"><h3>Music</h3><div class="dc-catalog-list" id="dcMusicAssets"></div><button class="dc-btn" id="dcAddMusic" type="button">Add music</button></div>
        </div>
        <div class="dc-catalog-status" id="dcCatalogStatus" role="status" aria-live="polite"></div>
        <input class="dc-catalog-input" id="dcCatalogFile" type="file" />
      </section>
    `;

    root.appendChild(card);
    document.body.appendChild(root);

    const switchTab = (tabId) => {
      card.classList.remove("dc-catalog-open");
      card.querySelector("#dcCatalogPanel").classList.remove("active");
      card.querySelectorAll(".dc-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
      card.querySelectorAll(".dc-panel").forEach((p) => p.classList.toggle("active", p.id === `dcPanel-${tabId}`));
    };

    const ASSET_DB = "dc_mod_asset_catalog";
    const ASSET_STORE = "assets";
    const openAssetDb = () => new Promise((resolve, reject) => {
      const request = indexedDB.open(ASSET_DB, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(ASSET_STORE)) request.result.createObjectStore(ASSET_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const readAssets = async () => {
      const db = await openAssetDb();
      return new Promise((resolve, reject) => {
        const request = db.transaction(ASSET_STORE, "readonly").objectStore(ASSET_STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    };
    const saveAsset = async (asset) => {
      const db = await openAssetDb();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(ASSET_STORE, "readwrite");
        transaction.objectStore(ASSET_STORE).put(asset);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    };
    const removeAsset = async (id) => {
      const db = await openAssetDb();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(ASSET_STORE, "readwrite");
        transaction.objectStore(ASSET_STORE).delete(id);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    };
    const catalogPanel = card.querySelector("#dcCatalogPanel");
    const catalogStatus = card.querySelector("#dcCatalogStatus");
    const catalogFile = card.querySelector("#dcCatalogFile");
    let activeCatalogCategory = "all";
    let catalogReturnTab = "overrider";
    const catalogSoundTargetRefreshers = new Set();
    window.addEventListener("DC_AUDIO_SOUNDS_UPDATED", () => {
      catalogSoundTargetRefreshers.forEach((refresh) => refresh());
    });
    const setCatalogStatus = (text) => { catalogStatus.textContent = text; };
    const fileToDataUrl = (file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read that file"));
      reader.readAsDataURL(file);
    });
    const requestBundledImages = () => new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
      };
      const onMessage = (event) => {
        if (event.source !== window || event.data?.type !== "DC_CATALOG_SEED_DATA") return;
        cleanup();
        resolve(Array.isArray(event.data.assets) ? event.data.assets : []);
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("Timed out while loading catalog images."));
      }, 15000);
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "DC_REQUEST_CATALOG_SEED" }, "*");
    });
    const requestBundledCatalogAudio = () => new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
      };
      const onMessage = (event) => {
        if (event.source !== window || event.data?.type !== "DC_CATALOG_AUDIO_SEED_DATA") return;
        cleanup();
        resolve(Array.isArray(event.data.assets) ? event.data.assets : []);
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("Timed out while loading bundled catalog audio."));
      }, 15000);
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "DC_REQUEST_CATALOG_AUDIO_SEED" }, "*");
    });
    const requestMyInstantsSounds = () => new Promise((resolve) => {
      const requestId = crypto.randomUUID();
      const timeout = setTimeout(() => finish({ dataUrls: {}, errors: { _request: "Timed out while loading MyInstants audio." } }), 85000);
      const onMessage = (event) => {
        if (event.source !== window || event.data?.type !== "DC_MYINSTANTS_SOUNDS_RESULT" || event.data.requestId !== requestId) return;
        finish(event.data.result || { dataUrls: {}, errors: { _request: "MyInstants returned no audio data." } });
      };
      const finish = (result) => {
        clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
        resolve(result && typeof result === "object" ? result : { dataUrls: {}, errors: {} });
      };
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "DC_FETCH_MYINSTANTS_SOUNDS", requestId }, "*");
    });
    const ensureBundledCatalogAudio = async () => {
      try {
        const existingAssets = await readAssets();
        if (existingAssets.some((asset) => asset.id === "sample-sound-csupo")) return;
        const bundledAudio = await requestBundledCatalogAudio();
        const csupo = bundledAudio.find((asset) => asset.id === "sample-sound-csupo");
        if (csupo) await saveAsset(csupo);
      } catch (error) {
        console.warn("[ModCraft] Could not restore bundled catalog audio:", error);
      }
    };
    const myInstantsPresets = [
      ["sample-sound-turbo", "Turbo", "Engine"],
      ["sample-sound-checkpoint", "Ding", "UI"],
      ["sample-sound-drift", "Skid", "Tyres"],
      ["sample-sound-nyan", "Nyan Cat", "Music"],
      ["sample-sound-rev", "Driving Scream", "Meme"],
      ["sample-sound-boom", "Vine Boom", "Meme"],
      ["sample-sound-da-baby", "Car Rev", "Engine"],
      ["sample-sound-horn", "Air Horn", "Horn"],
      ["sample-sound-siren", "Siren", "Siren"],
      ["sample-sound-laser", "Laser", "Arcade"],
      ["sample-sound-coin", "Coin", "UI"],
      ["sample-sound-scratch", "Scratch", "Meme"],
      ["sample-sound-brake", "Metal Pipe", "Meme"],
      ["sample-music-coffin", "Coffin Dance", "Music"],
      ["sample-music-sandstorm", "Sandstorm", "Music"]
    ];
    let myInstantsLoadPromise = null;
    const loadMissingMyInstantsPresets = async () => {
      if (myInstantsLoadPromise) return myInstantsLoadPromise;
      myInstantsLoadPromise = (async () => {
        setCatalogStatus("Loading MyInstants sounds and music...");
        const result = await requestMyInstantsSounds();
        const soundUrls = result.dataUrls || {};
        const sounds = myInstantsPresets
          .filter(([id]) => typeof soundUrls[id] === "string" && /^data:audio\/mpeg;base64,[A-Za-z0-9+/]+=*$/.test(soundUrls[id]))
          .map(([id, name, category]) => ({ id, kind: "audio", name, category, source: "MyInstants", dataUrl: soundUrls[id] }));
        for (const sound of sounds) await saveAsset(sound);
        return { added: sounds.length, failed: sounds.length === 0, failures: Object.keys(result.errors || {}).length };
      })();
      try {
        return await myInstantsLoadPromise;
      } finally {
        myInstantsLoadPromise = null;
      }
    };
    const seedDefaultAssets = async () => {
      const seedKey = "__dc_catalog_samples_v10";
      const alreadySeeded = localStorage.getItem(seedKey) === "true";
      if (alreadySeeded) {
        await ensureBundledCatalogAudio();
        const existingAssets = await readAssets();
        if (!existingAssets.some((asset) => asset.id === "real-big-chungus")) {
          const bundledImages = await requestBundledImages();
          const bigChungus = bundledImages.find((asset) => asset.id === "real-big-chungus");
          if (bigChungus) await saveAsset({ ...bigChungus, kind: "skidmarks" });
        }
        return false;
      }
      for (const id of ["sample-skid-cyan", "sample-skid-pink", "sample-skid-lime", "sample-meme-nyan", "sample-meme-dababy-car", "sample-sound-turbo", "sample-sound-checkpoint", "sample-sound-drift", "sample-sound-nyan", "sample-sound-rev", "sample-sound-boom", "sample-sound-da-baby", "sample-sound-horn", "sample-sound-siren", "sample-sound-laser", "sample-sound-coin", "sample-sound-scratch", "sample-sound-brake"]) {
        await removeAsset(id);
      }
      const images = await requestBundledImages();
      if (images.length !== 31) throw new Error("Expected 31 bundled PNG images, received " + images.length + ".");
      for (const image of images) await saveAsset({ ...image, kind: "skidmarks" });
      await ensureBundledCatalogAudio();
      localStorage.setItem(seedKey, "true");
      return true;
    };

    const renderCatalog = async () => {
      const assets = await readAssets();
      catalogSoundTargetRefreshers.clear();
      card.querySelectorAll(".dc-catalog-group[data-catalog-category]").forEach((group) => {
        group.hidden = activeCatalogCategory !== "all" && group.dataset.catalogCategory !== activeCatalogCategory;
      });
      const renderKind = (kind, containerId) => {
        const container = card.querySelector(containerId);
        container.replaceChildren();
        const matching = assets.filter((asset) => asset.kind === kind && (kind !== "audio" || (containerId === "#dcMusicAssets" ? asset.category === "Music" : asset.category !== "Music")));
        if (!matching.length) {
          const empty = document.createElement("div");
          empty.className = "dc-catalog-empty";
          empty.textContent = kind === "skidmarks" ? "No images saved yet." : "No sounds saved yet.";
          container.appendChild(empty);
          return;
        }
        matching.forEach((asset) => {
          const item = document.createElement("div");
          item.className = "dc-catalog-item";
          const row = document.createElement("div");
          row.className = "dc-catalog-row";
          if (kind === "skidmarks") {
            const preview = document.createElement("img"); preview.src = asset.dataUrl; preview.alt = ""; row.appendChild(preview);
          }
          const name = document.createElement("span"); name.className = "dc-catalog-name"; name.textContent = asset.name; row.appendChild(name);
          if (kind !== "audio") {
            const tag = document.createElement("span"); tag.className = "dc-catalog-tag"; tag.textContent = asset.category || "Meme"; row.appendChild(tag);
          }
          const action = document.createElement("button"); action.type = "button"; action.className = "dc-btn"; action.textContent = kind === "skidmarks" ? "Use" : "Play";
          if (kind === "skidmarks") action.addEventListener("click", () => {
            Loader.setEnabled("skidmarks", true);
            window.postMessage({ type: "DC_SAVE_SKIDMARKS_TEXTURE", dataUrl: asset.dataUrl }, "*");
            window.postMessage({ type: "DC_SKIDMARKS_TEXTURE", dataUrl: asset.dataUrl }, "*");
            setCatalogStatus("Skidmarks image selected. Reload DashCraft to apply it.");
          });
          else action.addEventListener("click", () => {
            const preview = new Audio(asset.dataUrl);
            preview.play().catch(() => setCatalogStatus("Could not preview that sound."));
          });
          row.appendChild(action);
          const isUserAdded = asset.userAdded === true || !/^(?:real-|skidmarks-|sample-)/.test(String(asset.id));
          row.classList.toggle("dc-catalog-row-no-remove", !isUserAdded);
          let remove = null;
          if (isUserAdded) {
            remove = document.createElement("button"); remove.type = "button"; remove.className = "dc-btn danger"; remove.textContent = "×"; remove.title = "Remove from catalog";
            remove.addEventListener("click", async () => {
              await removeAsset(asset.id); await renderCatalog(); window.dispatchEvent(new Event("DC_ASSET_CATALOG_UPDATED"));
            });
            row.appendChild(remove);
          }
          item.appendChild(row);
          if (kind === "audio") {
            const applyRow = document.createElement("div");
            applyRow.className = "dc-catalog-apply";
            const target = document.createElement("select");
            target.className = "dc-select";
            target.setAttribute("aria-label", "Choose a game sound for " + asset.name);
            const refreshSoundOptions = () => {
              const selectedSound = target.value;
              const sounds = window.__DCModAudio?.getDetectedSounds?.() || [];
              target.replaceChildren();
              const placeholder = document.createElement("option");
              placeholder.value = ""; placeholder.textContent = "Choose a detected game sound";
              target.appendChild(placeholder);
              sounds.forEach((soundName) => {
                const option = document.createElement("option");
                option.value = soundName; option.textContent = soundName; target.appendChild(option);
              });
              if (sounds.includes(selectedSound)) target.value = selectedSound;
              return sounds;
            };
            refreshSoundOptions();
            catalogSoundTargetRefreshers.add(refreshSoundOptions);
            const apply = document.createElement("button");
            apply.type = "button"; apply.className = "dc-btn"; apply.textContent = "Apply";
            apply.addEventListener("click", async () => {
              if (!target.value) return;
              apply.disabled = true;
              try {
                Loader.setEnabled("audio", true);
                await window.__DCModAudio.applyCatalogAsset(asset.id, target.value);
                setCatalogStatus(asset.name + " is assigned to " + target.value + ". Reload DashCraft to apply it.");
              } catch {
                setCatalogStatus("Could not apply that sound asset.");
              } finally {
                apply.disabled = false;
              }
            });
            const reset = document.createElement("button");
            reset.type = "button"; reset.className = "dc-btn danger"; reset.textContent = "Default";
            reset.title = "Restore the selected DashCraft sound";
            reset.addEventListener("click", async () => {
              if (!target.value) { setCatalogStatus("Choose a detected game sound to restore."); return; }
              try {
                await window.__DCModAudio.resetSound(target.value);
                setCatalogStatus(target.value + " restored to its default sound.");
              } catch { setCatalogStatus("Could not restore that sound."); }
            });
            applyRow.append(target, apply, reset);
            const useAsset = document.createElement("button");
            useAsset.type = "button"; useAsset.className = "dc-btn"; useAsset.textContent = "Use asset";
            useAsset.setAttribute("aria-expanded", "false");
            useAsset.addEventListener("click", () => {
              applyRow.classList.toggle("active");
              useAsset.setAttribute("aria-expanded", String(applyRow.classList.contains("active")));
              const sounds = refreshSoundOptions();
              if (applyRow.classList.contains("active")) {
                if (!sounds.length) setCatalogStatus("Start a race and let its sounds load. The list will update automatically.");
                target.focus();
              }
            });
            if (remove) row.insertBefore(useAsset, remove);
            else row.appendChild(useAsset);
            item.appendChild(applyRow);
          }
          container.appendChild(item);
        });
      };
      renderKind("skidmarks", "#dcSkidmarkAssets");
      renderKind("audio", "#dcAudioAssets");
      renderKind("audio", "#dcMusicAssets");
    };
    const openCatalog = async () => {
      catalogReturnTab = card.querySelector(".dc-tab.active")?.dataset.tab || "overrider";
      hubVisible = true;
      card.classList.remove("dc-hidden");
      card.classList.add("dc-catalog-open");
      root.classList.add("dc-catalog-mode");
      catalogPanel.classList.add("active");
      setCatalogStatus("");
      try {
        const addedSamples = await seedDefaultAssets();
        await renderCatalog();
        if (addedSamples) window.dispatchEvent(new Event("DC_ASSET_CATALOG_UPDATED"));
        void loadMissingMyInstantsPresets().then(async (result) => {
          if (result.added) {
            window.dispatchEvent(new Event("DC_ASSET_CATALOG_UPDATED"));
            await renderCatalog();
            const audioAssets = (await readAssets()).filter((asset) => asset.kind === "audio" && asset.source === "MyInstants");
            const soundCount = audioAssets.filter((asset) => asset.category !== "Music").length;
            const musicCount = audioAssets.filter((asset) => asset.category === "Music").length;
            const freshSounds = result.added;
            setCatalogStatus("Refreshed " + freshSounds + " MyInstants audio items; " + soundCount + " sounds and " + musicCount + " music tracks are available." + (result.failures ? " " + result.failures + " could not be refreshed." : ""));
          } else if (result.failed) {
            const cachedCount = (await readAssets()).filter((asset) => asset.kind === "audio" && asset.source === "MyInstants").length;
            setCatalogStatus(cachedCount ? "MyInstants could not be reached. " + cachedCount + " previously loaded items are shown; check your connection and try again." : "MyInstants audio could not be loaded. Check your connection and try again.");
          }
        }).catch((error) => {
          console.warn("[ModCraft] Could not load MyInstants defaults:", error);
          setCatalogStatus("MyInstants audio could not be loaded. Check your connection and try again.");
        });
      } catch { setCatalogStatus("Could not load the asset catalog."); }
    };
    closeCatalogView = () => {
      root.classList.remove("dc-catalog-mode");
      card.classList.remove("dc-catalog-open");
      catalogPanel.classList.remove("active");
      if (!Object.values(Loader.state).some(Boolean)) {
        hubVisible = false;
        card.classList.add("dc-hidden");
      }
    };
    card.querySelector("#dcCatalogOpen").addEventListener("click", openCatalog);
    const setCatalogCategory = (category) => {
      activeCatalogCategory = category;
      card.querySelectorAll(".dc-catalog-nav-btn").forEach((button) => {
        const selected = button.dataset.catalogFilter === category;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      card.querySelectorAll(".dc-catalog-group[data-catalog-category]").forEach((group) => {
        group.hidden = category !== "all" && group.dataset.catalogCategory !== category;
      });
      card.querySelector(".dc-catalog-scroll").scrollTop = 0;
    };
    card.querySelectorAll(".dc-catalog-nav-btn").forEach((button) => {
      button.addEventListener("click", () => setCatalogCategory(button.dataset.catalogFilter));
    });
    card.querySelector("#dcResetSkidmarks").addEventListener("click", () => {
      window.postMessage({ type: "DC_SAVE_SKIDMARKS_TEXTURE", dataUrl: "" }, "*");
      window.postMessage({ type: "DC_SKIDMARKS_TEXTURE", dataUrl: "" }, "*");
      setCatalogStatus("Default skidmarks restored. Reload DashCraft to apply them.");
    });
    card.querySelector("#dcResetAllAudio").addEventListener("click", async () => {
      try {
        await window.__DCModAudio?.resetAllSounds?.();
        setCatalogStatus("All replaced game sounds restored to default.");
      } catch { setCatalogStatus("Could not restore all game sounds."); }
    });
    card.querySelector("#dcCatalogBack").addEventListener("click", () => {
      closeCatalogView();
      switchTab(catalogReturnTab);
    });
    card.querySelector("#dcAddSkidmark").addEventListener("click", () => {
      catalogFile.dataset.kind = "skidmarks"; catalogFile.dataset.category = ""; catalogFile.accept = "image/png,image/jpeg,image/webp"; catalogFile.click();
    });
    card.querySelector("#dcAddAudio").addEventListener("click", () => {
      catalogFile.dataset.kind = "audio"; catalogFile.dataset.category = "Sounds"; catalogFile.accept = "audio/*"; catalogFile.click();
    });
    card.querySelector("#dcAddMusic").addEventListener("click", () => {
      catalogFile.dataset.kind = "audio"; catalogFile.dataset.category = "Music"; catalogFile.accept = "audio/*"; catalogFile.click();
    });
    catalogFile.addEventListener("change", async () => {
      const file = catalogFile.files?.[0]; const kind = catalogFile.dataset.kind; const category = catalogFile.dataset.category; catalogFile.value = "";
      delete catalogFile.dataset.kind;
      delete catalogFile.dataset.category;
      if (!file || !kind) return;
      const validImage = kind === "skidmarks" && ["image/png", "image/jpeg", "image/webp"].includes(file.type);
      const validAudio = kind === "audio" && file.type.startsWith("audio/");
      if (!validImage && !validAudio) { setCatalogStatus(kind === "audio" ? "Choose an audio file." : "Choose a PNG, JPEG, or WebP image."); return; }
      if (file.size > 2 * 1024 * 1024) { setCatalogStatus("Files must be 2 MB or smaller."); return; }
      try {
        const asset = { id: crypto.randomUUID(), kind, name: file.name, ...(category ? { category } : {}), userAdded: true, dataUrl: await fileToDataUrl(file) };
        await saveAsset(asset); await renderCatalog(); window.dispatchEvent(new Event("DC_ASSET_CATALOG_UPDATED"));
        setCatalogStatus("Added to the ModCraft catalog.");
      } catch { setCatalogStatus("Could not save that asset."); }
    });

    const installMainMenuCatalogButton = () => {
      if (document.getElementById("dcMainMenuCatalogButton")) return;
      const leaderboardButton = [...document.querySelectorAll("button")].find((button) =>
        button.textContent.trim().replace(/\s+/g, " ").toUpperCase() === "LEADERBOARD" &&
        button.getClientRects().length > 0
      );
      if (!leaderboardButton?.parentElement) return;
      const pageMenuButton = leaderboardButton.cloneNode(true);
      pageMenuButton.id = "dcMainMenuCatalogButton";
      pageMenuButton.textContent = "MODCRAFT CATALOG";
      pageMenuButton.title = "Open the ModCraft asset catalog";
      pageMenuButton.setAttribute("aria-label", "Open the ModCraft asset catalog");
      pageMenuButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openCatalog();
      });
      leaderboardButton.parentElement.appendChild(pageMenuButton);
    };
    installMainMenuCatalogButton();
    const menuObserver = new MutationObserver(installMainMenuCatalogButton);
    menuObserver.observe(document.body, { childList: true, subtree: true });

    card.querySelectorAll(".dc-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    const syncVisibleTabs = (s) => {
      const order = ["overrider", "audio", "ghosts"];
      let firstEnabled = null;
      order.forEach((id) => {
        const enabled = Boolean(s[id]);
        const tabBtn = card.querySelector(`.dc-tab[data-tab="${id}"]`);
        if (tabBtn) tabBtn.classList.toggle("dc-tab-hidden", !enabled);
        if (enabled && !firstEnabled) firstEnabled = id;
      });
      const currentActive = card.querySelector(".dc-tab.active:not(.dc-tab-hidden)");
      if (!currentActive && firstEnabled) switchTab(firstEnabled);
      if (!firstEnabled && !Object.values(s).some(Boolean)) {
        hubVisible = false;
        card.classList.add("dc-hidden");
      }
    };

    syncVisibleTabs(Loader.state);
    Loader.onStateChange(syncVisibleTabs);

    window.dispatchEvent(new Event("DC_HUB_READY"));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildHubUI);
  } else {
    buildHubUI();
  }

  // Bundle patcher runner (waits for all mod scripts to register first)
  async function runBundlePatchers() {
    if (document.readyState === "loading") {
      await new Promise((resolve) => addEventListener("DOMContentLoaded", resolve, { once: true }));
    }

    const activePatchers = bundlePatchers.filter((p) => Loader.isEnabled(p.modId));
    if (activePatchers.length === 0) return;

    const scripts = Array.from(document.querySelectorAll("script[src]"));
    const scriptEl =
      scripts.find((s) => /\/remake\/assets\/index-.*\.js/i.test(s.src)) ||
      scripts.find((s) => /\/assets\/index-.*\.js/i.test(s.src)) ||
      scripts[0];

    if (!scriptEl?.src) return;

    const scriptUrl = scriptEl.src;
    const scriptResponse = await Loader.realFetch(scriptUrl);
    let scriptText = await scriptResponse.text();

    const msgMatch = scriptText.match(/function (\w+)\(\w+,\w+\)\{let \w+=\w+\+\+;/);
    const messageFunction = msgMatch ? msgMatch[1] : null;

    scriptText = scriptText.replaceAll("import.meta.url", JSON.stringify(scriptUrl));

    for (const patcher of activePatchers) {
      try {
        scriptText = patcher.fn(scriptText, { messageFunction, scriptUrl }) || scriptText;
      } catch (err) {
        console.warn(`[ModLoader:${patcher.modId}] Bundle patch error:`, err);
      }
    }

    if (messageFunction) {
      scriptText += `\nconst message = ${messageFunction};`;
    } else {
      scriptText += `\nconst message = (type, text) => console.log("[DashCraft Tools]", type, text);`;
    }
    scriptText += "\nexport { message };";

    const blobUrl = URL.createObjectURL(new Blob([scriptText], { type: "text/javascript" }));
    const scriptElement = document.createElement("script");
    scriptElement.type = "module";
    document.head.appendChild(scriptElement);
    scriptElement.src = blobUrl;

    const game = await import(scriptElement.src);

    const extensionVersion = "3.2.0\n8\n";
    Loader.realFetch("https://dashcraft.io/version.txt?t=" + Date.now())
      .then((r) => r.text())
      .then((version) => {
        const [main, sub] = version.split("\n");
        if (version !== extensionVersion) {
          game.message("error", `DashCraft Tools has not been updated for version ${main} (${sub}), so some mods may not work correctly.`);
        } else {
          game.message("success", "DashCraft Tools loaded.");
        }
      })
      .catch(() => {});
  }

  runBundlePatchers();
})();
