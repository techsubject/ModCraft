(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;
  const DB_NAME = "dc_ghost_manager_db_v2";
  const STORE_NAME = "track_slots";
  const OVERRIDE_ENABLED_KEY = "dc_ghost_override_active";
  const GHOST_URL_REGEX = /cdn\.dashcraft\.io\/v2\/prod\/ghost\/([a-f0-9]+)\.bin(?:\?v=([^&]+))?/i;
  const TRACK_API_REGEX = /api\.dashcraft\.io\/tracks\/([a-f0-9]{24})(?:\/|$|\?)/i;
  const FINISH_URL_REGEX = /api\.dashcraft\.io\/tracks\/([a-f0-9]{24})\/finish/i;
  let currentTrackId = null;
  let overrideActive = localStorage.getItem(OVERRIDE_ENABLED_KEY) === "true";
  const trackSlotMap = new Map();
  const capturedGhosts = new Map();
  const urlToSlotIndex = new Map();
  let lastOwnRun = null;
  let statusBanner = "";
  let uiContainer = null;
  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  function base64ToArrayBuffer(b64) {
    const clean = b64.replace(/^data:[^;]+;base64,/, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function openGhostDB() {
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
  async function persistTrackSlots(trackId) {
    const db = await openGhostDB();
    const slots = trackSlotMap.get(trackId) || [null, null, null];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      if (slots.every((s) => !s)) {
        tx.objectStore(STORE_NAME).delete(trackId);
      } else {
        tx.objectStore(STORE_NAME).put(slots, trackId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  const readyPromise = openGhostDB()
    .then(
      (db) =>
        new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          tx.oncomplete = () => {
            (keysReq.result || []).forEach((trackId, i) => {
              if (Array.isArray(valsReq.result[i])) {
                trackSlotMap.set(String(trackId), valsReq.result[i]);
              }
            });
            resolve();
          };
          tx.onerror = () => resolve();
        })
    )
    .catch(() => {});
  function getSlotsForTrack(trackId) {
    const key = trackId || "unverified";
    if (!trackSlotMap.has(key)) {
      trackSlotMap.set(key, [null, null, null]);
    }
    return trackSlotMap.get(key);
  }
  function setActiveTrack(trackId) {
    if (!trackId || trackId === currentTrackId) return;
    currentTrackId = trackId;
    urlToSlotIndex.clear();
    capturedGhosts.clear();
    statusBanner = "";
    renderGhostUI();
  }
  async function extractFinishPayload(body) {
    if (!body) return null;
    if (typeof body !== "string") {
      if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
        body = new TextDecoder().decode(body);
      } else if (body instanceof Blob) {
        body = await body.text();
      } else {
        return null;
      }
    }
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed?.inputs === "string" && parsed.inputs.length > 0) {
        return {
          buffer: base64ToArrayBuffer(parsed.inputs),
          carId: parsed.carId ?? null,
          carSkinId: parsed.carSkinId ?? null,
          raceTicks: parsed.raceTicks ?? 0,
        };
      }
    } catch {}
    return null;
  }
  async function captureFinishRun(trackId, body) {
    setActiveTrack(trackId);
    const extracted = await extractFinishPayload(body);
    if (!extracted?.buffer) return;
    lastOwnRun = {
      trackId,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      size: extracted.buffer.byteLength,
      buffer: extracted.buffer,
      carId: extracted.carId,
      carSkinId: extracted.carSkinId,
      raceTicks: extracted.raceTicks,
      filename: `ghost_${trackId.slice(0, 8)}_${extracted.raceTicks}ticks.dcghost`,
    };
    renderGhostUI();
  }
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__dcUrl = String(url);
    const trackMatch = TRACK_API_REGEX.exec(this.__dcUrl);
    if (trackMatch && Loader.isEnabled("ghosts")) {
      setActiveTrack(trackMatch[1]);
    }
    return origXhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (Loader.isEnabled("ghosts") && this.__dcUrl && FINISH_URL_REGEX.test(this.__dcUrl)) {
      const trackId = FINISH_URL_REGEX.exec(this.__dcUrl)[1];
      captureFinishRun(trackId, body);
    }
    return origXhrSend.call(this, body);
  };
  Loader.registerFetchHook({
    modId: "ghosts",
    async onRequest(input, options) {
      const url = typeof input === "string" ? input : input?.url || "";

      const trackMatch = TRACK_API_REGEX.exec(url);
      if (trackMatch) {
        setActiveTrack(trackMatch[1]);
      }
      const finishMatch = FINISH_URL_REGEX.exec(url);
      if (finishMatch) {
        const trackId = finishMatch[1];
        let body = options?.body;
        if (!body && input instanceof Request) {
          body = await input.clone().text().catch(() => null);
        }
        captureFinishRun(trackId, body);
      }
      return null;
    },
    async onResponse(response, url) {
      const match = GHOST_URL_REGEX.exec(url);
      if (!match) return response;

      await readyPromise;

      const ghostId = match[1];
      const version = match[2] || "?";
      try {
        const cloned = response.clone();
        if (cloned.ok) {
          const buf = await cloned.arrayBuffer();
          capturedGhosts.set(ghostId, {
            id: ghostId,
            trackId: currentTrackId,
            version,
            size: buf.byteLength,
            buffer: buf,
          });
          renderGhostUI();
        }
      } catch (err) {
        console.warn("[ModLoader:ghosts] Could not capture ghost:", err);
      }
      if (!overrideActive) {
        return response;
      }
      if (!urlToSlotIndex.has(ghostId) && urlToSlotIndex.size < 3) {
        urlToSlotIndex.set(ghostId, urlToSlotIndex.size);
      }
      const assignedSlot = urlToSlotIndex.get(ghostId);
      const trackSlots = currentTrackId ? getSlotsForTrack(currentTrackId) : null;
      const override = assignedSlot !== undefined && trackSlots ? trackSlots[assignedSlot] : null;
      if (override?.buffer) {
        console.info(
          `[ModLoader:ghosts] Slot ${assignedSlot + 1}: Replaced ghost ${ghostId} with "${override.name}"`
        );
        return new Response(override.buffer.slice(0), {
          status: 200,
          statusText: "OK",
          headers: {
            "Content-Type": "application/octet-stream",
            "Cache-Control": "no-store",
          },
        });
      }
      console.info(`[ModLoader:ghosts] Suppressed non-imported ghost ${ghostId}`);
      return new Response(new ArrayBuffer(0), {
        status: 404,
        statusText: "Not Found",
        headers: { "Cache-Control": "no-store" },
      });
    },
  });
  function downloadDcGhost({ buffer, trackId, carId = null, carSkinId = null, raceTicks = null, filename }) {
    const payload = {
      format: "dcghost-v1",
      trackId: trackId || null,
      carId,
      carSkinId,
      raceTicks,
      inputsBase64: arrayBufferToBase64(buffer),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function parseImportedFile(file) {
    if (file.name.toLowerCase().endsWith(".dcghost") || file.name.toLowerCase().endsWith(".json")) {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data?.format !== "dcghost-v1" || typeof data.inputsBase64 !== "string") {
        throw new Error("Invalid .dcghost file format.");
      }
      return {
        name: file.name,
        trackId: data.trackId || null,
        carId: data.carId ?? null,
        carSkinId: data.carSkinId ?? null,
        raceTicks: data.raceTicks ?? null,
        buffer: base64ToArrayBuffer(data.inputsBase64),
      };
    }
    return {
      name: file.name,
      trackId: null,
      carId: null,
      carSkinId: null,
      raceTicks: null,
      buffer: await file.arrayBuffer(),
    };
  }
function renderGhostUI() {
    if (!uiContainer) return;
    uiContainer.innerHTML = "";
    const toggleRow = document.createElement("div");
    toggleRow.className = "dc-row" + (overrideActive ? " active" : "");
    toggleRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
    const toggleText = document.createElement("div");
    toggleText.className = "dc-row-text";
    toggleText.style.cssText = "min-width:0;flex:1;";
    toggleText.innerHTML = `
      <div class="dc-row-title">Override Ghosts: ${overrideActive ? "ON" : "OFF"}</div>
      <div class="dc-row-sub">${
        overrideActive
          ? "Hides all track ghosts except your imported slots"
          : "Normal track ghosts active (capture/export still works)"
      }</div>
    `;
    const switchPill = document.createElement("div");
    switchPill.style.cssText = `
      width:34px;height:18px;border-radius:999px;flex:0 0 auto;position:relative;transition:background .15s;
      background:${overrideActive ? "#38bdf8" : "#334155"};
    `;
    const knob = document.createElement("div");
    knob.style.cssText = `
      width:14px;height:14px;border-radius:50%;background:#fff;position:absolute;top:2px;transition:left .15s;
      left:${overrideActive ? "18px" : "2px"};
    `;
    switchPill.appendChild(knob);
    toggleRow.append(toggleText, switchPill);
    toggleRow.addEventListener("click", () => {
      overrideActive = !overrideActive;
      localStorage.setItem(OVERRIDE_ENABLED_KEY, String(overrideActive));
      urlToSlotIndex.clear();
      renderGhostUI();
    });
    uiContainer.appendChild(toggleRow);
    const trackBadge = document.createElement("div");
    trackBadge.style.cssText =
      "flex:0 0 auto;font-size:10px;line-height:1.4;color:#94a3b8;background:#0f172a;border:1px solid #1e293b;border-radius:6px;padding:5px 7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    trackBadge.textContent = currentTrackId
      ? `Active Track: ${currentTrackId}`
      : "Active Track: None detected yet (load a track first)";
    uiContainer.appendChild(trackBadge);
    if (statusBanner) {
      const warn = document.createElement("div");
      warn.style.cssText =
        "font-size:10.5px;color:#fca5a5;background:#450a0a;border:1px solid #991b1b;border-radius:6px;padding:5px 7px;line-height:1.3;";
      warn.textContent = statusBanner;
      uiContainer.appendChild(warn);
    }
    const myRunHeader = document.createElement("div");
    myRunHeader.style.cssText = "font-size:11px;font-weight:700;color:#7dd3fc;margin-top:4px;";
    myRunHeader.textContent = "Last Finished Run";
    uiContainer.appendChild(myRunHeader);
    const myRunRow = document.createElement("div");
    myRunRow.className = "dc-row" + (lastOwnRun ? " active" : "");
    myRunRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:default;";
    const myRunText = document.createElement("div");
    myRunText.className = "dc-row-text";
    myRunText.style.cssText = "min-width:0;flex:1;";
    myRunText.innerHTML = lastOwnRun
      ? `<div class="dc-row-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Captured at ${lastOwnRun.timestamp} (${lastOwnRun.trackId.slice(0, 8)}…)</div>
         <div class="dc-row-sub">${(lastOwnRun.size / 1024).toFixed(1)} KB · ${lastOwnRun.raceTicks} ticks · Car #${lastOwnRun.carId ?? "?"}</div>`
      : `<div class="dc-row-title">No run captured yet</div>
         <div class="dc-row-sub">Finish a run to export a .dcghost file</div>`;
    myRunRow.appendChild(myRunText);
    if (lastOwnRun) {
      const dlMyRunBtn = document.createElement("button");
      dlMyRunBtn.className = "dc-btn";
      dlMyRunBtn.style.cssText = "flex:0 0 auto;padding:4px 8px;";
      dlMyRunBtn.textContent = "Export";
      dlMyRunBtn.addEventListener("click", () => downloadDcGhost(lastOwnRun));
      myRunRow.appendChild(dlMyRunBtn);
    }
    uiContainer.appendChild(myRunRow);
    const slotsHeader = document.createElement("div");
    slotsHeader.style.cssText = "font-size:11px;font-weight:700;color:#7dd3fc;margin-top:4px;";
    slotsHeader.textContent = "Imported Ghosts for This Track";
    uiContainer.appendChild(slotsHeader);
    const activeSlots = currentTrackId ? getSlotsForTrack(currentTrackId) : [null, null, null];
    for (let slotIdx = 0; slotIdx < 3; slotIdx++) {
      const active = activeSlots[slotIdx];
      const row = document.createElement("div");
      row.className = "dc-row" + (active && overrideActive ? " active" : "");
      row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:default;";
      if (!overrideActive) row.style.opacity = "0.6";
      const textWrap = document.createElement("div");
      textWrap.className = "dc-row-text";
      textWrap.style.cssText = "min-width:0;flex:1;";
      const titleText = active ? `Slot ${slotIdx + 1}: ${active.name}` : `Slot ${slotIdx + 1}: Empty`;
      const subText = active
        ? `${(active.buffer.byteLength / 1024).toFixed(1)} KB · ${active.trackId ? "Track verified" : "Legacy .bin"}`
        : "Suppressed when Override is ON";
      textWrap.innerHTML = `
        <div class="dc-row-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${titleText}">${titleText}</div>
        <div class="dc-row-sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${subText}</div>
      `;
      const actions = document.createElement("div");
      actions.style.cssText = "display:flex;align-items:center;gap:4px;flex:0 0 auto;";
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = ".dcghost,.json,.bin,application/octet-stream";
      fileInput.style.display = "none";
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        statusBanner = "";
        try {
          const imported = await parseImportedFile(file);
          if (!currentTrackId) {
            statusBanner = "Load a track first.";
            renderGhostUI();
            return;
          }
          if (imported.trackId && imported.trackId !== currentTrackId) {
            statusBanner = `Error: Imported ghost belongs to track ${imported.trackId}, not ${currentTrackId}.`;
            renderGhostUI();
            return;
          }
          const targetSlots = getSlotsForTrack(currentTrackId);
          targetSlots[slotIdx] = imported;
          await persistTrackSlots(currentTrackId);
          renderGhostUI();
        } catch (err) {
          statusBanner = `Failed to load file: ${err.message}`;
          renderGhostUI();
        }
      });
      const loadBtn = document.createElement("button");
      loadBtn.className = "dc-btn";
      loadBtn.style.cssText = "padding:4px 8px;min-width:46px;text-align:center;";
      loadBtn.textContent = active ? "Swap" : "Load";
      loadBtn.addEventListener("click", () => fileInput.click());
      actions.append(fileInput, loadBtn);
      if (active) {
        const clearBtn = document.createElement("button");
        clearBtn.className = "dc-btn danger";
        clearBtn.style.cssText = "padding:4px 8px;";
        clearBtn.textContent = "Clear";
        clearBtn.addEventListener("click", async () => {
          const targetSlots = getSlotsForTrack(currentTrackId);
          targetSlots[slotIdx] = null;
          await persistTrackSlots(currentTrackId);
          renderGhostUI();
        });
        actions.appendChild(clearBtn);
      }
      row.append(textWrap, actions);
      uiContainer.appendChild(row);
    }
    const hasAnyLoaded = activeSlots.some((s) => Boolean(s));
    if (hasAnyLoaded) {
      const clearAllWrap = document.createElement("div");
      clearAllWrap.style.cssText = "display:flex;justify-content:flex-end;margin-top:2px;";
      const clearAllBtn = document.createElement("button");
      clearAllBtn.className = "dc-btn danger";
      clearAllBtn.style.cssText = "padding:4px 10px;font-size:10.5px;width:100%;";
      clearAllBtn.textContent = "Clear All Loaded Ghosts";
      clearAllBtn.addEventListener("click", async () => {
        if (!currentTrackId) return;
        trackSlotMap.set(currentTrackId, [null, null, null]);
        await persistTrackSlots(currentTrackId);
        renderGhostUI();
      });
      clearAllWrap.appendChild(clearAllBtn);
      uiContainer.appendChild(clearAllWrap);
    }
    const allCaptured = Array.from(capturedGhosts.values());
    const topThree = allCaptured.slice(0, 3);
    const personalBest = allCaptured[3] || null;
    function createCapturedGhostRow(g, labelPrefix) {
      const row = document.createElement("div");
      row.className = "dc-row";
      row.style.cssText = "flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:default;";
      const textWrap = document.createElement("div");
      textWrap.className = "dc-row-text";
      textWrap.style.cssText = "min-width:0;flex:1;";
      textWrap.innerHTML = `
        <div class="dc-row-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${labelPrefix}${g.id.slice(0, 10)}… (v=${g.version})</div>
        <div class="dc-row-sub">${(g.size / 1024).toFixed(1)} KB replay</div>
      `;
      const dlBtn = document.createElement("button");
      dlBtn.className = "dc-btn";
      dlBtn.style.cssText = "flex:0 0 auto;padding:4px 8px;";
      dlBtn.textContent = "Export";
      dlBtn.addEventListener("click", () => {
        downloadDcGhost({
          buffer: g.buffer,
          trackId: g.trackId,
          filename: `${g.id}_v${g.version}.dcghost`,
        });
      });
      row.append(textWrap, dlBtn);
      return row;
    }
    const capHeader = document.createElement("div");
    capHeader.style.cssText = "flex:0 0 auto;font-size:11px;font-weight:700;color:#7dd3fc;margin-top:4px;";
    capHeader.textContent = "Top 3 Leaderboard Scores";
    uiContainer.appendChild(capHeader);
    if (topThree.length === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "flex:0 0 auto;font-size:10.5px;color:#64748b;padding:2px;";
      empty.textContent = "Load a track with leaderboard ghosts to export them.";
      uiContainer.appendChild(empty);
    } else {
      topThree.forEach((g, idx) => {
        uiContainer.appendChild(createCapturedGhostRow(g, `#${idx + 1} · `));
      });
    }
    if (personalBest) {
      const divider = document.createElement("div");
      divider.style.cssText = "flex:0 0 auto;border-top:1px solid #1e293b;margin:4px 0 2px;";
      uiContainer.appendChild(divider);

      const pbHeader = document.createElement("div");
      pbHeader.style.cssText = "flex:0 0 auto;font-size:11px;font-weight:700;color:#38bdf8;";
      pbHeader.textContent = "Personal Best";
      uiContainer.appendChild(pbHeader);

      uiContainer.appendChild(createCapturedGhostRow(personalBest, "PB · "));
    }
  }
  function mountGhostsUI() {
    const panel = document.getElementById("dcPanel-ghosts");
    if (!panel || panel.dataset.mounted) return;
    panel.dataset.mounted = "1";
    const topBar = document.createElement("div");
    topBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
    const hint = document.createElement("div");
    hint.style.cssText = "font-size:10px;color:#94a3b8;line-height:1.3;";
    hint.textContent = "Reload/restart track after toggling Override Ghosts.";
    const reloadBtn = document.createElement("button");
    reloadBtn.className = "dc-btn";
    reloadBtn.style.cssText = "flex:0 0 auto;padding:4px 8px;";
    reloadBtn.textContent = "Reload";
    reloadBtn.addEventListener("click", () => {
      window.location.reload();
    });
    topBar.append(hint, reloadBtn);
    panel.appendChild(topBar);
    uiContainer = document.createElement("div");
    uiContainer.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:290px;overflow-y:auto;";
    panel.appendChild(uiContainer);
    readyPromise.then(renderGhostUI);
  }
  if (document.getElementById("dcPanel-ghosts")) mountGhostsUI();
  else window.addEventListener("DC_HUB_READY", mountGhostsUI);
})();