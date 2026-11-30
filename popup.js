const DEFAULT_MODS = {
  overrider: true,
  dashmap: false,
  gridsize: true,
  accounts: true,
  skinunlocker: false,
  audio: false
};

document.addEventListener("DOMContentLoaded", async () => {
  const { dcMods } = await chrome.storage.local.get("dcMods");
  const state = { ...DEFAULT_MODS, ...(dcMods || {}) };

  const cards = document.querySelectorAll(".mod-card");
  const reloadBtn = document.getElementById("reloadBtn");
  const hintText = document.getElementById("hintText");

  const render = () => {
    cards.forEach((card) => {
      const key = card.dataset.mod;
      card.classList.toggle("active", Boolean(state[key]));
    });
  };

  render();

  cards.forEach((card) => {
    card.addEventListener("click", async () => {
      const key = card.dataset.mod;
      state[key] = !state[key];
      render();
      await chrome.storage.local.set({ dcMods: state });

      // Enable rules.json only when at least one bundle mod is turned on
      const anyBundleModEnabled = Boolean(state.gridsize || state.accounts);
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: anyBundleModEnabled ? ["ruleset"] : [],
        disableRulesetIds: anyBundleModEnabled ? [] : ["ruleset"]
      }).catch(() => {});

      // Notify active DashCraft tab immediately
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url?.includes("dashcraft.io")) {
        chrome.tabs.sendMessage(tab.id, { type: "DC_MODS_UPDATED", mods: state }).catch(() => {});
        reloadBtn.style.display = "inline-block";
        hintText.textContent = "Reload to apply engine hooks";
      }
    });
  });

  reloadBtn.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) chrome.tabs.reload(tab.id);
    window.close();
  });
});
