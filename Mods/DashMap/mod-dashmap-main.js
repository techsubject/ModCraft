(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader || !Loader.isEnabled("dashmap")) return;

  let cachedTrackData = null;
  const allScenes = new Set();
  let gameScene = null;
  let gameCamera = null;
  let playerCar = null;
  let prevPositions = new WeakMap();
  let ghostTrails = [];
  let liveGhosts = [];
  let wasInRace = false;

  function resetTrackerState() {
    allScenes.clear();
    gameScene = null;
    gameCamera = null;
    playerCar = null;
    ghostTrails = [];
    liveGhosts = [];
    prevPositions = new WeakMap();
    wasInRace = false;
  }

  const captureThreeObject = (obj) => {
    if (!obj || typeof obj !== "object") return;
    if (obj.isScene && !allScenes.has(obj)) {
      allScenes.add(obj);
      gameScene = obj;
    }
    if (obj.isPerspectiveCamera) gameCamera = obj;
  };

  const origWeakSetAdd = WeakSet.prototype.add;
  WeakSet.prototype.add = function (value) {
    captureThreeObject(value);
    return origWeakSetAdd.apply(this, arguments);
  };

  const origWeakMapSet = WeakMap.prototype.set;
  WeakMap.prototype.set = function (key, value) {
    captureThreeObject(key);
    return origWeakMapSet.apply(this, arguments);
  };

  const origPush = Array.prototype.push;
  Array.prototype.push = function (...items) {
    if (!gameScene || !gameCamera) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item && typeof item === "object") {
          if (item.isPerspectiveCamera) captureThreeObject(item);
          if (item.object && item.object.isObject3D) {
            let root = item.object;
            while (root.parent) root = root.parent;
            if (root.isScene) captureThreeObject(root);
          }
        }
      }
    }
    return origPush.apply(this, items);
  };

  Loader.registerFetchHook({
    modId: "dashmap",
    onResponse(res, url) {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json") || url.includes("track") || url.includes("/ghost/") || url.includes("leaderboard")) {
        res.clone().json().then((data) => {
          if (data && Array.isArray(data.trackPieces)) {
            resetTrackerState();
            cachedTrackData = data;
            window.postMessage({ type: "TRACK_DATA", data }, "*");
          } else if (data && Array.isArray(data.snapshots)) {
            const points = data.snapshots
              .filter((s) => Array.isArray(s.p))
              .map((s) => ({ x: s.p[0], z: s.p[2] }));
            window.postMessage({
              type: "ADD_GHOST",
              username: data.userId || url,
              finishTime: typeof data.finishTime === "number" ? data.finishTime : Infinity,
              points
            }, "*");
          }
        }).catch(() => {});
      }
    }
  });

  function getActiveRaceCamera() {
    let bestCam = gameCamera;
    for (const scene of allScenes) {
      for (let i = 0; i < scene.children.length; i++) {
        const c = scene.children[i];
        if (c && c.isPerspectiveCamera) {
          const ce = c.matrixWorld.elements;
          if (ce[12] !== 0 || ce[14] !== 0) bestCam = c;
        }
      }
    }
    return bestCam;
  }

  function findPlayerCar() {
    if (!cachedTrackData || allScenes.size === 0) return null;
    const activeCam = getActiveRaceCamera();
    let camX = null, camY = null, camZ = null;
    if (activeCam) {
      const ce = activeCam.matrixWorld.elements;
      camX = ce[12]; camY = ce[13]; camZ = ce[14];
    }
    const hasValidCam = camX !== null && (camX !== 0 || camZ !== 0);
    let bestNearCam = null, bestNearDist = Infinity;
    let fallbackFastest = null, maxMoved = 0.002;

    const scanNode = (obj, scene) => {
      if (!obj || obj.isCamera || obj.isLight || !obj.visible) return;
      if (typeof obj.name === "string" && obj.name.startsWith("environment_")) return;
      if (obj.parent) {
        const e = obj.matrixWorld.elements;
        const wx = e[12], wy = e[13], wz = e[14];
        if (Number.isFinite(wx) && Number.isFinite(wz)) {
          const prev = prevPositions.get(obj);
          prevPositions.set(obj, { x: wx, y: wy, z: wz });
          const moved = prev ? Math.hypot(wx - prev.x, wy - prev.y, wz - prev.z) : 0;
          let rootObj = obj;
          while (rootObj.parent && rootObj.parent !== scene) {
            const pe = rootObj.parent.matrixWorld.elements;
            if (Math.hypot(pe[12] - wx, pe[14] - wz) > 2.0) break;
            rootObj = rootObj.parent;
          }
          if (rootObj.isGroup && rootObj.children.length > 0) {
            if (hasValidCam) {
              const distToCam = Math.hypot(wx - camX, wy - camY, wz - camZ);
              if (distToCam <= 45 && distToCam < bestNearDist) {
                bestNearDist = distToCam;
                bestNearCam = rootObj;
                gameScene = scene;
              }
            }
            if (moved > maxMoved) {
              maxMoved = moved;
              fallbackFastest = rootObj;
              gameScene = scene;
            }
          }
        }
      }
      for (let i = 0; i < obj.children.length; i++) scanNode(obj.children[i], scene);
    };

    for (const scene of allScenes) {
      for (let i = 0; i < scene.children.length; i++) scanNode(scene.children[i], scene);
    }
    return bestNearCam || fallbackFastest;
  }

  function getThreePlayerTransform() {
    const activeCam = getActiveRaceCamera();
    if (!playerCar || !playerCar.parent || !playerCar.visible) {
      playerCar = findPlayerCar();
    }
    if (!playerCar || !playerCar.parent || !playerCar.visible) return null;
    const e = playerCar.matrixWorld.elements;
    const wx = e[12], wz = e[14];
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
    const headingDeg = (Math.atan2(-e[8], e[10]) * 180) / Math.PI;
    return { x: wx, z: -wz, r: Number.isFinite(headingDeg) ? headingDeg : 0 };
  }

  function isInActiveRaceScene() {
    if (!gameScene || !cachedTrackData) return false;
    let topLevelGroups = 0;
    for (let i = 0; i < gameScene.children.length; i++) {
      const c = gameScene.children[i];
      if (!c) continue;
      if (c.name === "menu_track") return false;
      if (c.isGroup) topLevelGroups++;
    }
    return topLevelGroups >= 2;
  }

  function updateGhosts(scene) {
    liveGhosts = [];
    const ghostContainer = scene?.children?.[8];
    if (!ghostContainer || ghostContainer.children.length === 0) return;
    for (let i = 0; i < ghostContainer.children.length; i++) {
      const body = ghostContainer.children[i]?.children?.[0];
      if (!body) continue;
      const e = body.matrixWorld.elements;
      const wx = e[12], wz = e[14];
      if ((Math.abs(wx) < 0.01 && Math.abs(wz) < 0.01) || !Number.isFinite(wx) || !Number.isFinite(wz)) continue;
      const headingDeg = (Math.atan2(-e[8], e[10]) * 180) / Math.PI;
      const x = wx, z = -wz, r = Number.isFinite(headingDeg) ? headingDeg : 0;
      liveGhosts.push({ index: i, x, z, r });
      if (!ghostTrails[i]) ghostTrails[i] = [];
      const trail = ghostTrails[i];
      const last = trail[trail.length - 1];
      if (last && Math.hypot(x - last.x, z - last.z) > 30) {
        ghostTrails = [];
        return;
      }
      if ((x !== 0 || z !== 0) && (!last || Math.hypot(x - last.x, z - last.z) >= 2.5)) {
        trail.push({ x, z });
      }
    }
  }

  let lastSendTime = 0;
  function updateLoop(now) {
    if (Loader.isEnabled("dashmap") && now - lastSendTime >= 33) {
      lastSendTime = now;
      const raceSceneActive = isInActiveRaceScene();
      const transform = raceSceneActive ? getThreePlayerTransform() : null;
      const inRace = Boolean(raceSceneActive && transform && playerCar);
      if (inRace && !wasInRace) {
        ghostTrails = []; liveGhosts = [];
        wasInRace = true;
        window.postMessage({ type: "RACE_START" }, "*");
      } else if (!raceSceneActive && wasInRace) {
        ghostTrails = []; liveGhosts = [];
        wasInRace = false;
        playerCar = null;
        cachedTrackData = null;
        window.postMessage({ type: "RACE_END" }, "*");
      }
      if (inRace) {
        updateGhosts(gameScene);
        window.postMessage({
          type: "UPDATE_POS",
          x: transform.x,
          z: transform.z,
          r: transform.r,
          liveGhosts: liveGhosts.slice(0, 3),
          ghostTrails: ghostTrails.slice(0, 3)
        }, "*");
      }
    }
    requestAnimationFrame(updateLoop);
  }
  requestAnimationFrame(updateLoop);

  window.addEventListener("message", (e) => {
    if (e.data?.type === "READY" && cachedTrackData && Loader.isEnabled("dashmap")) {
      window.postMessage({ type: "TRACK_DATA", data: cachedTrackData }, "*");
    }
  });
})();
