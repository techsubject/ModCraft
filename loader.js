(() => {
  "use strict";
  if (window.__DCModLoader) return;

  const STORAGE_KEY = "__dc_mod_loader_state";
  const DEFAULTS = { overrider: true, dashmap: true, gridsize: true, accounts: true, skinunlocker: false };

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
    registerFetchHook({ modId, onRequest, onResponse }) {
      if (onRequest) requestHooks.push({ modId, fn: onRequest });
      if (onResponse) responseHooks.push({ modId, fn: onResponse });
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
      if (!Loader.isEnabled(hook.modId)) continue;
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
  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      if (!Loader.isEnabled("overrider") && !Loader.isEnabled("gridsize") && !Loader.isEnabled("accounts")) return;
      hubVisible = !hubVisible;
      const card = document.getElementById("dcHubCard");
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
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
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
        <button class="dc-tab" data-tab="overrider">Overrider</button>
        <button class="dc-tab" data-tab="gridsize">Grid / Rot</button>
        <button class="dc-tab" data-tab="accounts">Accounts</button>
      </div>
      <div class="dc-panel" id="dcPanel-overrider"></div>
      <div class="dc-panel" id="dcPanel-gridsize"></div>
      <div class="dc-panel" id="dcPanel-accounts"></div>
    `;

    root.appendChild(card);
    document.body.appendChild(root);

    const switchTab = (tabId) => {
      card.querySelectorAll(".dc-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
      card.querySelectorAll(".dc-panel").forEach((p) => p.classList.toggle("active", p.id === `dcPanel-${tabId}`));
    };

    card.querySelectorAll(".dc-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    const syncVisibleTabs = (s) => {
      const order = ["overrider", "gridsize", "accounts"];
      let firstEnabled = null;
      order.forEach((id) => {
        const enabled = Boolean(s[id]);
        const tabBtn = card.querySelector(`.dc-tab[data-tab="${id}"]`);
        if (tabBtn) tabBtn.classList.toggle("dc-tab-hidden", !enabled);
        if (enabled && !firstEnabled) firstEnabled = id;
      });
      const currentActive = card.querySelector(".dc-tab.active:not(.dc-tab-hidden)");
      if (!currentActive && firstEnabled) switchTab(firstEnabled);
      if (!firstEnabled) {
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
    const allLines = scriptText.split("\n");
    console.log("[ModLoader Line 5322]:", allLines[5321]);
    const blobUrl = URL.createObjectURL(new Blob([scriptText], { type: "text/javascript" }));
    const scriptElement = document.createElement("script");
    scriptElement.type = "module";
    document.head.appendChild(scriptElement);
    scriptElement.src = blobUrl;

    const game = await import(scriptElement.src);

    const extensionVersion = "3.0.0\n6\n";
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
