const DEFAULT_MODS = {
  overrider: true,
  dashmap: false,
  gridsize: true,
  accounts: true,
  skinunlocker: false,
  audio: false,
  skidmarks: false,
  smoke: false,
  ghosts: true
};

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_TEXTURE_DATA_URL_CHARS = 3 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

function prepareSkidmarkTexture(file) {
  return createImageBitmap(file).then((bitmap) => {
    if (bitmap.width > 4096 || bitmap.height > 4096 || bitmap.width * bitmap.height > 16777216) {
      bitmap.close();
      throw new Error("Image dimensions must be at most 4096 × 4096 pixels");
    }

    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2048 / bitmap.width, 2048 / bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      bitmap.close();
      throw new Error("Could not prepare that image");
    }

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    const pixelCount = canvas.width * canvas.height;
    let transparentPixels = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 250) transparentPixels++;
    }

    let conversion = transparentPixels > pixelCount * 0.005 ? "source transparency preserved" : "opaque texture preserved";
    if (transparentPixels > pixelCount * 0.005) {
      const sampleStep = Math.max(1, Math.floor(pixelCount / 20000));
      const matchesLegacyAlpha = (expectedAlpha) => {
        let checked = 0;
        let matched = 0;
        for (let pixel = 0; pixel < pixelCount; pixel += sampleStep) {
          const offset = pixel * 4;
          if (Math.abs(pixels[offset + 3] - expectedAlpha(offset)) <= 1) matched++;
          checked++;
        }
        return checked >= 100 && matched / checked > 0.995;
      };

      const luminanceAlpha = (offset) => 255 - Math.round(0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2]);
      let legacyOpacity = matchesLegacyAlpha(luminanceAlpha);
      if (!legacyOpacity) {
        const cornerOffsets = [0, (canvas.width - 1) * 4, ((canvas.height - 1) * canvas.width) * 4, (pixelCount - 1) * 4];
        const corners = cornerOffsets.map((offset) => [pixels[offset], pixels[offset + 1], pixels[offset + 2]]);
        let maxCornerDistance = 0;
        for (let i = 0; i < corners.length; i++) {
          for (let j = i + 1; j < corners.length; j++) {
            const dr = corners[i][0] - corners[j][0];
            const dg = corners[i][1] - corners[j][1];
            const db = corners[i][2] - corners[j][2];
            maxCornerDistance = Math.max(maxCornerDistance, Math.sqrt(dr * dr + dg * dg + db * db));
          }
        }
        if (maxCornerDistance <= 48) {
          const background = [0, 1, 2].map((channel) => corners.reduce((sum, color) => sum + color[channel], 0) / corners.length);
          legacyOpacity = matchesLegacyAlpha((offset) => {
            const dr = pixels[offset] - background[0];
            const dg = pixels[offset + 1] - background[1];
            const db = pixels[offset + 2] - background[2];
            const distance = Math.sqrt(dr * dr + dg * dg + db * db);
            return Math.round(Math.max(0, Math.min(1, (distance - 24) / 72)) * 255);
          });
        }
      }

      if (legacyOpacity) {
        for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
        context.putImageData(image, 0, 0);
        conversion = "previous opacity conversion removed";
      }
    }

    if (scale < 1) conversion += " · resized to 2048px max";
    const dataUrl = canvas.toDataURL("image/png");
    if (dataUrl.length > MAX_TEXTURE_DATA_URL_CHARS) throw new Error("Converted image is too large; resize it and try again");
    return { dataUrl, conversion };
  });
}
function blobFromDataUrl(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error("Saved image has an unsupported format");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}
document.addEventListener("DOMContentLoaded", async () => {
  const { dcMods, dcSkidmarksTexture } = await chrome.storage.local.get(["dcMods", "dcSkidmarksTexture"]);
  const state = { ...DEFAULT_MODS, ...(dcMods || {}) };
  const cards = document.querySelectorAll(".mod-card");
  const reloadBtn = document.getElementById("reloadBtn");
  const hintText = document.getElementById("hintText");
  const textureInput = document.getElementById("textureInput");
  const textureStatus = document.getElementById("textureStatus");
  const texturePreview = document.getElementById("texturePreview");
  const chooseTextureBtn = document.getElementById("chooseTextureBtn");
  const restoreTextureBtn = document.getElementById("restoreTextureBtn");

  const render = () => {
    cards.forEach((card) => {
      const key = card.dataset.mod;
      card.classList.toggle("active", Boolean(state[key]));
    });
  };

  const renderTexture = (dataUrl, statusText) => {
    if (dataUrl) {
      textureStatus.textContent = statusText || "Custom image saved · reload DashCraft to apply";
      texturePreview.src = dataUrl;
      texturePreview.hidden = false;
    } else {
      textureStatus.textContent = "Using the original DashCraft texture";
      texturePreview.removeAttribute("src");
      texturePreview.hidden = true;
    }
  };

  const showReloadHint = () => {
    reloadBtn.style.display = "inline-block";
    hintText.textContent = "Reload to apply changes";
  };

  const messageActiveTab = async (message) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && tab.url?.includes("dashcraft.io")) {
      chrome.tabs.sendMessage(tab.id, message).catch(() => {});
      showReloadHint();
    }
  };

  const syncRules = async () => {
    const anyBundleModEnabled = Boolean(state.gridsize || state.accounts);
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: anyBundleModEnabled ? ["ruleset"] : [],
      disableRulesetIds: anyBundleModEnabled ? [] : ["ruleset"]
    }).catch(() => {});
  };

  render();
  if (dcSkidmarksTexture) {
    try {
      const prepared = await prepareSkidmarkTexture(blobFromDataUrl(dcSkidmarksTexture));
      let storedTexture = dcSkidmarksTexture;
      if (prepared.dataUrl !== dcSkidmarksTexture) {
        storedTexture = prepared.dataUrl;
        await chrome.storage.local.set({ dcSkidmarksTexture: storedTexture });
        await messageActiveTab({ type: "DC_SKIDMARKS_TEXTURE_UPDATED", dataUrl: storedTexture });
      }
      renderTexture(storedTexture, "Saved · " + prepared.conversion + " · reload DashCraft to apply");
    } catch {
      renderTexture(dcSkidmarksTexture, "Saved image could not be prepared; choose it again");
    }
  } else {
    renderTexture("");
  }

  cards.forEach((card) => {
    card.addEventListener("click", async () => {
      const key = card.dataset.mod;
      state[key] = !state[key];
      render();
      await chrome.storage.local.set({ dcMods: state });
      await syncRules();
      await messageActiveTab({ type: "DC_MODS_UPDATED", mods: state });
    });
  });

  chooseTextureBtn.addEventListener("click", () => textureInput.click());

  textureInput.addEventListener("change", async () => {
    const file = textureInput.files?.[0];
    textureInput.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      textureStatus.textContent = "Choose a PNG, JPEG, or WebP image";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      textureStatus.textContent = "Image is too large (maximum 2 MB)";
      return;
    }

    textureStatus.textContent = "Preparing transparent texture…";
    try {
      const { dataUrl, conversion } = await prepareSkidmarkTexture(file);
      state.skidmarks = true;
      await chrome.storage.local.set({ dcMods: state, dcSkidmarksTexture: dataUrl });
      render();
      renderTexture(dataUrl, "Saved · " + conversion + " · reload DashCraft to apply");
      await syncRules();
      await messageActiveTab({ type: "DC_MODS_UPDATED", mods: state });
      await messageActiveTab({ type: "DC_SKIDMARKS_TEXTURE_UPDATED", dataUrl });
    } catch (error) {
      textureStatus.textContent = error.message || "That image could not be prepared";
    }
  });

  restoreTextureBtn.addEventListener("click", async () => {
    await chrome.storage.local.remove("dcSkidmarksTexture");
    renderTexture("");
    await messageActiveTab({ type: "DC_SKIDMARKS_TEXTURE_UPDATED", dataUrl: "" });
  });

  reloadBtn.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) chrome.tabs.reload(tab.id);
    window.close();
  });
});
