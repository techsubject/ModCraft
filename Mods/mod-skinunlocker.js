(() => {
    "use strict";
    const Loader = window.__DCModLoader;
    if (!Loader) return;
    const CARS_URL = "https://raw.githubusercontent.com/techsubject/ModCraft/refs/heads/main/Mods/mod-car.json";
    Loader.registerFetchHook({
        modId: "skinunlocker",
        async onResponse(response, url) {
            const targetUrl = response.url || url;
            if (!/dashcraft\.io\/assets\/cars-DSsVoZGp\.json/i.test(targetUrl)) {
                return null;
            }
            try {
                const replacement = await fetch(CARS_URL);
                if (!replacement.ok) return null;
                return new Response(await replacement.text(), {
                    status: response.status,
                    statusText: response.statusText,
                    headers: {
                        "Content-Type": "application/json"
                    }
                });
            } catch {
                return null;
            }
        }
    });
})();
