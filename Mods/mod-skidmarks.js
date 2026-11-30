(() => {
  "use strict";

  const Loader = window.__DCModLoader;
  if (!Loader) return;

  const STORAGE_KEY = "__dc_skidmarks_data_url";
  const IMAGE_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const SKIDMARK_IMAGE_URL = /\/skidmarks-[A-Za-z0-9_-]+\.png(?:[?#].*)?$/i;
  const BLACK_MAP_COLOR = /vec4\(\s*0\.0\s*,\s*0\.0\s*,\s*0\.0\s*,\s*alpha\s*\*\s*(texture2D|texture)\s*\(\s*uMap\s*,\s*vUv\s*\)\s*\.a\s*\)/;

  function syncStoredImage(dataUrl) {
    if (typeof dataUrl !== "string" || !IMAGE_PATTERN.test(dataUrl)) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, dataUrl);
    } catch (error) {
      console.warn("[ModLoader:skidmarks] Could not store the selected image:", error);
    }
  }

  window.addEventListener("message", (event) => {
    if (event.data?.type === "DC_SKIDMARKS_TEXTURE") {
      syncStoredImage(event.data.dataUrl);
    }
  });

  function installImageHook() {
    if (typeof HTMLImageElement === "undefined") return;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (!descriptor?.set || !descriptor.configurable) return;
    const originalSet = descriptor.set;

    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...descriptor,
      set(value) {
        const dataUrl = localStorage.getItem(STORAGE_KEY) || "";
        if (Loader.isEnabled("skidmarks") && SKIDMARK_IMAGE_URL.test(String(value)) && IMAGE_PATTERN.test(dataUrl)) {
          console.info("[ModLoader:skidmarks] Supplying the selected skidmarks image.");
          return originalSet.call(this, dataUrl);
        }
        return originalSet.call(this, value);
      }
    });
  }

  function installShaderHook(prototype) {
    if (!prototype || typeof prototype.shaderSource !== "function" || prototype.shaderSource.__dcSkidmarksHook) return;
    const originalShaderSource = prototype.shaderSource;
    const wrappedShaderSource = function (shader, source) {
      if (Loader.isEnabled("skidmarks") && IMAGE_PATTERN.test(localStorage.getItem(STORAGE_KEY) || "") && typeof source === "string" && source.includes("uMap") && source.includes("uFadeStart")) {
        const coloredSource = source.replace(BLACK_MAP_COLOR, (match, sampleFunction) =>
          `vec4(${sampleFunction}(uMap, vUv).rgb, ${sampleFunction}(uMap, vUv).a)`
        );
        if (coloredSource !== source) {
          source = coloredSource;
          console.info("[ModLoader:skidmarks] Using the selected texture's colors.");
        } else if (source.includes("gl_FragColor")) {
          console.warn("[ModLoader:skidmarks] Skidmarks shader found, but its color expression did not match.");
        }
      }
      return originalShaderSource.call(this, shader, source);
    };
    Object.defineProperty(wrappedShaderSource, "__dcSkidmarksHook", { value: true });
    prototype.shaderSource = wrappedShaderSource;
  }

  installImageHook();
  installShaderHook(window.WebGLRenderingContext?.prototype);
  installShaderHook(window.WebGL2RenderingContext?.prototype);

})();
