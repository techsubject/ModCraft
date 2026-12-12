(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  const getSmokeUrl = () => document.documentElement.dataset.dcSmokeUrl;

  Loader.registerFetchHook({
    modId: "smoke",
    async onResponse(response, url) {
      if (!/\/smoke-[A-Za-z0-9_-]+\.png(\?|$)/i.test(url)) return response;
      const customUrl = getSmokeUrl();
      if (!customUrl) return response;

      try {
        const assetRes = await fetch(customUrl);
        if (!assetRes.ok) return response;
        return new Response(await assetRes.blob(), {
          status: 200,
          statusText: "OK",
          headers: { "Content-Type": "image/png" },
        });
      } catch (err) {
        console.warn("[ModLoader:smoke] Failed to swap smoke texture:", err);
        return response;
      }
    },
  });

  const origImgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (origImgSrc?.set) {
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get() {
        return origImgSrc.get.call(this);
      },
      set(val) {
        const customUrl = getSmokeUrl();
        if (
          Loader.isEnabled("smoke") &&
          customUrl &&
          typeof val === "string" &&
          /\/smoke-[A-Za-z0-9_-]+\.png(\?|$)/i.test(val)
        ) {
          return origImgSrc.set.call(this, customUrl);
        }
        return origImgSrc.set.call(this, val);
      },
      configurable: true,
    });
  }
})();