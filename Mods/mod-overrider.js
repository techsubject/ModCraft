(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  const realFetch = Loader.realFetch;
  const realXhrOpen = XMLHttpRequest.prototype.open;
  const realXhrSend = XMLHttpRequest.prototype.send;
  let statusPillEl = null;

  function updateStatusBadge(text, state = "idle") {
    if (!statusPillEl) return;
    statusPillEl.textContent = text;
    statusPillEl.dataset.state = state;
  }

  const jsonEditor = {
    forceNew: {
      row: null,
      value: false,
      reset: (row) => {
        jsonEditor.forceNew.row = row;
        jsonEditor.forceNew.value = false;
        row.classList.toggle("active", false);
      },
      toggle: (row) => {
        jsonEditor.forceNew.value = !jsonEditor.forceNew.value;
        (row || jsonEditor.forceNew.row)?.classList.toggle("active", jsonEditor.forceNew.value);
      }
    },
    forcePublic: {
      row: null,
      value: false,
      reset: (row) => {
        jsonEditor.forcePublic.row = row;
        jsonEditor.forcePublic.value = localStorage.getItem("forcePublicToggle") === "true";
        row.classList.toggle("active", jsonEditor.forcePublic.value);
      },
      toggle: (row) => {
        jsonEditor.forcePublic.value = !jsonEditor.forcePublic.value;
        (row || jsonEditor.forcePublic.row)?.classList.toggle("active", jsonEditor.forcePublic.value);
        localStorage.setItem("forcePublicToggle", jsonEditor.forcePublic.value);
      }
    },
    useFixData: {
      enabled: true,
      reset: (row) => {
        const saved = localStorage.getItem("useFixDataToggle");
        jsonEditor.useFixData.enabled = saved === null ? true : saved === "true";
        row.classList.toggle("active", jsonEditor.useFixData.enabled);
      },
      toggle: (row) => {
        jsonEditor.useFixData.enabled = !jsonEditor.useFixData.enabled;
        row.classList.toggle("active", jsonEditor.useFixData.enabled);
        localStorage.setItem("useFixDataToggle", jsonEditor.useFixData.enabled);
      }
    },
    trackData: {
      override: false,
      input: "",
      stored: null,
      resetToggle: (row) => {
        jsonEditor.trackData.override = localStorage.getItem("trackDataToggle") === "true";
        row.classList.toggle("active", jsonEditor.trackData.override);
      },
      toggle: (row) => {
        jsonEditor.trackData.override = !jsonEditor.trackData.override;
        row.classList.toggle("active", jsonEditor.trackData.override);
        localStorage.setItem("trackDataToggle", jsonEditor.trackData.override);
      },
      resetInput: (input, wrapper) => {
        jsonEditor.trackData.input = localStorage.getItem("trackDataInput") || "";
        input.value = jsonEditor.trackData.input;
        jsonEditor.trackData.update(input, wrapper);
      },
      update: async (input, wrapper) => {
        jsonEditor.trackData.input = input.value;
        localStorage.setItem("trackDataInput", input.value);
        const value = input.value.trim();

        if (!value) {
          jsonEditor.trackData.stored = null;
          wrapper.dataset.status = "empty";
          updateStatusBadge("No track loaded", "idle");
          return;
        }

        const linkMatch = value.match(/[?&]t=([0-9a-f]{24})/i);
        if (linkMatch) {
          const id = linkMatch[1];
          wrapper.dataset.status = "loading";
          updateStatusBadge("Fetching track...", "loading");
          try {
            let cdnUrl = `https://cdn.dashcraft.io/v2/prod/track/${id}.json`;
            const metaRes = await realFetch(`https://api.dashcraft.io/trackv2/${id}`);
            let metaData = null;

            if (metaRes.ok) {
              metaData = await metaRes.json();
              const saveVer = metaData.saveVersion ?? metaData.v ?? metaData.version;
              cdnUrl += saveVer !== undefined && saveVer !== null ? `?v=${saveVer}` : `?random=${Math.random()}`;
            }

            const trackRes = await realFetch(cdnUrl);
            if (!trackRes.ok) throw new Error("Track CDN fetch failed");
            const data = await trackRes.json();

            if (metaData) {
              if (metaData.screenshotCamera) data.screenshotCamera = metaData.screenshotCamera;
              if (metaData.screenshotCameraPosition) data.screenshotCameraPosition = metaData.screenshotCameraPosition;
            }

            jsonEditor.trackData.stored = data;
            wrapper.dataset.status = "valid";
            updateStatusBadge(`Ready • ${data.trackPieces?.length || 0} pieces`, "valid");
          } catch (error) {
            jsonEditor.trackData.stored = null;
            wrapper.dataset.status = "invalid";
            updateStatusBadge("Invalid track link", "invalid");
          }
        } else {
          try {
            const inputJson = JSON.parse(value);
            if (inputJson && Array.isArray(inputJson.trackPieces)) {
              jsonEditor.trackData.stored = inputJson;
            } else if (Array.isArray(inputJson)) {
              jsonEditor.trackData.stored = { trackPieces: inputJson };
            } else {
              throw new Error("Invalid structure");
            }
            wrapper.dataset.status = "valid";
            updateStatusBadge(`JSON Ready • ${jsonEditor.trackData.stored.trackPieces.length} pieces`, "valid");
          } catch {
            jsonEditor.trackData.stored = null;
            wrapper.dataset.status = "invalid";
            updateStatusBadge("Invalid JSON", "invalid");
          }
        }
      }
    }
  };

  function fixData(data, original) {
    if (!Array.isArray(original) || original.length === 0) return data;
    const cloned = structuredClone(data);
    let totals = { p: [0, 0, 0], r: 0 };

    for (let i = 0; i < original.length; i++) {
      totals.p = totals.p.map((p, index) => p + (original[i].p?.[index] || 0));
      totals.r += original[i].r || 0;
    }
    for (let i = 0; i < cloned.length; i++) {
      totals.p = totals.p.map((p, index) => p - (cloned[i].p?.[index] || 0));
      totals.r -= cloned[i].r || 0;
    }

    if (totals.p[0] !== 0 || totals.p[1] !== 0 || totals.p[2] !== 0 || totals.r !== 0) {
      cloned.push({ id: 29, uid: 1000000, p: totals.p, r: totals.r, a: [] });
    }
    if (cloned.length > original.length) return null;
    while (cloned.length < original.length) {
      cloned.push({ id: 29, uid: 1000001 + cloned.length, p: [0, 0, 0], r: 0, a: [] });
    }
    return cloned;
  }

  function applyEditorOverrides(json) {
    const storedData = jsonEditor.trackData.stored;
    if (jsonEditor.trackData.override && storedData) {
      if (jsonEditor.useFixData.enabled && Array.isArray(json.trackPieces)) {
        const balanced = fixData(storedData.trackPieces, json.trackPieces);
        json.trackPieces = balanced || storedData.trackPieces;
      } else {
        json.trackPieces = storedData.trackPieces;
      }
      if ("environmentId" in storedData) json.environmentId = storedData.environmentId;
      if ("daytimeId" in storedData) json.daytimeId = storedData.daytimeId;
      if ("lapsCount" in storedData) json.lapsCount = storedData.lapsCount;
      if (Array.isArray(storedData.computedLinkedCheckpoints)) {
        json.computedLinkedCheckpoints = storedData.computedLinkedCheckpoints;
      }
      if (storedData.screenshotCamera && typeof storedData.screenshotCamera === "object") {
        json.screenshotCamera = storedData.screenshotCamera;
      } else if ("screenshotCameraPosition" in storedData) {
        json.screenshotCameraPosition = storedData.screenshotCameraPosition;
      }
    }
    return json;
  }

  function isRemakeTrackSaveUrl(url) {
    return /api\.dashcraft\.io\/(tracks|trackv2)(\/(update\/)?[0-9a-f]{24})?(\?.*)?$/i.test(url);
  }

  function rewriteAsNewTrackUrl(url) {
    return url.replace(/(api\.dashcraft\.io\/(?:tracks|trackv2))\/(?:update\/)?[0-9a-f]{24}/i, "$1");
  }

  function mountOverriderUI() {
    const panel = document.getElementById("dcPanel-overrider");
    if (!panel || panel.dataset.mounted) return;
    panel.dataset.mounted = "1";

    const extraStyle = document.createElement("style");
    extraStyle.textContent = `
      .dc-status-pill {
        font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px;
        background: rgba(51, 65, 85, 0.7); color: #94a3b8;
      }
      .dc-status-pill[data-state="valid"] { background: rgba(16, 185, 129, 0.18); color: #34d399; }
      .dc-status-pill[data-state="invalid"] { background: rgba(244, 63, 94, 0.18); color: #fb7185; }
      .dc-status-pill[data-state="loading"] { background: rgba(245, 158, 11, 0.18); color: #fbbf24; }
      .dc-input {
        width: 100%; box-sizing: border-box; background: rgba(2, 6, 23, 0.65);
        border: 1px solid rgba(148, 163, 184, 0.22); border-radius: 10px;
        padding: 8px 10px; color: #f8fafc; font-size: 11.5px; outline: none;
      }
      .dc-input:focus { border-color: #38bdf8; }
      .dc-input-wrap[data-status="valid"] .dc-input { border-color: rgba(52, 211, 153, 0.6); }
      .dc-input-wrap[data-status="invalid"] .dc-input { border-color: rgba(251, 113, 133, 0.6); }
    `;
    document.head.appendChild(extraStyle);

    const makeToggle = (label, sub, resetFn, toggleFn) => {
      const row = document.createElement("div");
      row.className = "dc-row";
      row.innerHTML = `
        <div class="dc-row-text">
          <div class="dc-row-title">${label}</div>
          <div class="dc-row-sub">${sub}</div>
        </div>
        <div class="dc-switch"><div class="dc-knob"></div></div>
      `;
      resetFn(row);
      row.addEventListener("click", () => toggleFn(row));
      return row;
    };

    panel.appendChild(makeToggle("Override Pieces", "Replace track on save", jsonEditor.trackData.resetToggle, jsonEditor.trackData.toggle));
    panel.appendChild(makeToggle("Balance Sums", "Match piece count & coords", jsonEditor.useFixData.reset, jsonEditor.useFixData.toggle));
    panel.appendChild(makeToggle("Force New Track", "Save as a new track copy", jsonEditor.forceNew.reset, jsonEditor.forceNew.toggle));
    panel.appendChild(makeToggle("Force Public", "Publish track on save", jsonEditor.forcePublic.reset, jsonEditor.forcePublic.toggle));

    const header = document.createElement("div");
    header.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-top:4px;";
    header.innerHTML = `<span style="font-size:11px;font-weight:600;color:#94a3b8;">Source Track</span>`;
    statusPillEl = document.createElement("span");
    statusPillEl.className = "dc-status-pill";
    statusPillEl.dataset.state = "idle";
    statusPillEl.textContent = "No track loaded";
    header.appendChild(statusPillEl);
    panel.appendChild(header);

    const wrap = document.createElement("div");
    wrap.className = "dc-input-wrap";
    wrap.dataset.status = "empty";
    const input = document.createElement("input");
    input.className = "dc-input";
    input.type = "text";
    input.placeholder = "Paste DashCraft link or JSON...";
    wrap.appendChild(input);
    panel.appendChild(wrap);

    jsonEditor.trackData.resetInput(input, wrap);
    input.addEventListener("input", () => jsonEditor.trackData.update(input, wrap));
  }

  if (document.getElementById("dcPanel-overrider")) mountOverriderUI();
  else window.addEventListener("DC_HUB_READY", mountOverriderUI);

  // Register fetch hook with ModLoader
  Loader.registerFetchHook({
    modId: "overrider",
    async onRequest(input, options) {
      const url = typeof input === "string" ? input : input?.url || "";
      const method = (options.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (!["POST", "PUT", "PATCH"].includes(method) || !isRemakeTrackSaveUrl(url)) return null;

      const isForceNew = jsonEditor.forceNew.value;
      const isForcePublic = jsonEditor.forcePublic.value;
      if (isForceNew) jsonEditor.forceNew.toggle();
      if (!jsonEditor.trackData.override && !isForceNew && !isForcePublic) return null;

      let body = options.body;
      if (!body && input instanceof Request) body = await input.clone().text();
      if (typeof body !== "string") return null;

      let json = JSON.parse(body);
      if (!json || !Array.isArray(json.trackPieces)) return null;

      if (jsonEditor.trackData.override) json = applyEditorOverrides(json);
      if (isForcePublic) {
        json.isPublic = true;
        json.public = true;
      }

      let targetUrl = url;
      let targetMethod = method;
      if (isForceNew) {
        delete json._id;
        targetUrl = rewriteAsNewTrackUrl(url);
        targetMethod = "POST";
        updateStatusBadge("Created new track!", "valid");
      } else {
        updateStatusBadge("Saved override!", "valid");
      }

      const newBody = JSON.stringify(json);
      if (input instanceof Request) {
        return {
          input: new Request(targetUrl, {
            method: targetMethod,
            headers: input.headers,
            body: newBody,
            mode: input.mode,
            credentials: input.credentials
          }),
          options
        };
      }
      return { input: targetUrl, options: { ...options, method: targetMethod, body: newBody } };
    }
  });

  // XHR support (respects Loader.isEnabled("overrider"))
  XMLHttpRequest.prototype.open = function (method, url) {
    this._dcMethod = (method || "GET").toUpperCase();
    this._dcUrl = typeof url === "string" ? url : String(url || "");
    const isMutating = ["POST", "PUT", "PATCH"].includes(this._dcMethod);
    if (Loader.isEnabled("overrider") && isMutating && isRemakeTrackSaveUrl(this._dcUrl) && jsonEditor.forceNew.value) {
      this._dcForceNew = true;
      jsonEditor.forceNew.toggle();
      arguments[0] = "POST";
      arguments[1] = rewriteAsNewTrackUrl(this._dcUrl);
    } else {
      this._dcForceNew = false;
    }
    return realXhrOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const isMutating = ["POST", "PUT", "PATCH"].includes(this._dcMethod);
    const isForcePublic = jsonEditor.forcePublic.value;
    if (Loader.isEnabled("overrider") && isMutating && isRemakeTrackSaveUrl(this._dcUrl) && (jsonEditor.trackData.override || this._dcForceNew || isForcePublic)) {
      if (typeof body === "string") {
        try {
          let json = JSON.parse(body);
          if (json && Array.isArray(json.trackPieces)) {
            if (jsonEditor.trackData.override) json = applyEditorOverrides(json);
            if (isForcePublic) {
              json.isPublic = true;
              json.public = true;
            }
            if (this._dcForceNew) {
              delete json._id;
              updateStatusBadge("Created new track!", "valid");
            } else {
              updateStatusBadge("Saved override!", "valid");
            }
            body = JSON.stringify(json);
          }
        } catch (err) {
          console.warn("[ModLoader:overrider] XHR error:", err);
        }
      }
    }
    return realXhrSend.call(this, body);
  };
})();
