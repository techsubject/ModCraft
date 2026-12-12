async function updateRuleset(enabled) {
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: enabled ? ["ruleset"] : [],
    disableRulesetIds: enabled ? [] : ["ruleset"]
  }).catch(() => {});
}

const MYINSTANTS_SOUND_URLS = {
  "sample-sound-turbo": "https://www.myinstants.com/media/sounds/boosting-turbo-power-engine-rev-ups.mp3",
  "sample-sound-checkpoint": "https://www.myinstants.com/media/sounds/ding-sound-effect_2.mp3",
  "sample-sound-drift": "https://www.myinstants.com/media/sounds/tire-screech-sound-effect.mp3",
  "sample-sound-nyan": "https://www.myinstants.com/media/sounds/nyan-cat_1.mp3",
  "sample-sound-rev": "https://www.myinstants.com/media/sounds/driving-and-screaming.mp3",
  "sample-sound-boom": "https://www.myinstants.com/media/sounds/vine-boom.mp3",
  "sample-sound-da-baby": "https://www.myinstants.com/media/sounds/enginerev.mp3",
  "sample-sound-horn": "https://www.myinstants.com/media/sounds/mlg-airhorn.mp3",
  "sample-sound-siren": "https://www.myinstants.com/media/sounds/11900601.mp3",
  "sample-sound-laser": "https://www.myinstants.com/media/sounds/lego-star-wars-tie-fighter-blaster1.mp3",
  "sample-sound-coin": "https://www.myinstants.com/media/sounds/mario_coin_sound.mp3",
  "sample-sound-scratch": "https://www.myinstants.com/media/sounds/record-scratch.mp3",
  "sample-sound-brake": "https://www.myinstants.com/media/sounds/metal-pipe-clang.mp3",
  "sample-music-coffin": "https://www.myinstants.com/media/sounds/y2mate-mp3cut_sRzY6rh.mp3",
  "sample-music-sandstorm": "https://www.myinstants.com/media/sounds/untitled_605.mp3"
};

chrome.runtime.onInstalled.addListener(async () => {
  const { dcMods } = await chrome.storage.local.get("dcMods");
  const anyEnabled = dcMods ? Boolean(dcMods.gridsize || dcMods.accounts) : true;
  await updateRuleset(anyEnabled);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "DC_SYNC_RULESET") {
    updateRuleset(Boolean(msg.enabled));
  }
  if (msg?.type === "DC_FETCH_MYINSTANTS_SOUNDS") {
    (async () => {
      const entries = Object.entries(MYINSTANTS_SOUND_URLS);
      const dataUrls = {};
      const errors = {};
      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < entries.length) {
          const [id, url] = entries[nextIndex++];
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 20000);
          try {
            const response = await fetch(url, {
              cache: "no-store",
              credentials: "omit",
              redirect: "follow",
              signal: controller.signal,
              headers: { Accept: "audio/mpeg,audio/*;q=0.9,*/*;q=0.5" }
            });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length < 256 || bytes.length > 12 * 1024 * 1024) throw new Error("Unexpected audio size");
            const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
            const isMpegFrame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
            if (!isId3 && !isMpegFrame) throw new Error("The URL did not return MP3 audio");
            let binary = "";
            for (let offset = 0; offset < bytes.length; offset += 0x8000) {
              binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
            }
            dataUrls[id] = "data:audio/mpeg;base64," + btoa(binary);
          } catch (error) {
            errors[id] = error?.name === "AbortError" ? "Request timed out" : String(error?.message || error);
          } finally {
            clearTimeout(timeout);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker));
      sendResponse({ dataUrls, errors });
    })().catch((error) => sendResponse({ dataUrls: {}, errors: { _request: String(error?.message || error) } }));
    return true;
  }
});
