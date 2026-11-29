async function updateRuleset(enabled) {
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: enabled ? ["ruleset"] : [],
    disableRulesetIds: enabled ? [] : ["ruleset"]
  }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(async () => {
  const { dcMods } = await chrome.storage.local.get("dcMods");
  const anyEnabled = dcMods ? Boolean(dcMods.gridsize || dcMods.accounts) : true;
  await updateRuleset(anyEnabled);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "DC_SYNC_RULESET") {
    updateRuleset(Boolean(msg.enabled));
  }
});