(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  Loader.registerFetchHook({
    modId: "skinunlocker",
    async onResponse(response, url) {
      const targetUrl = response.url || url;
      if (!/dashcraft\.io\/assets\/cars-[^/]+\.json/i.test(targetUrl)) return null;

      try {
        const data = await response.clone().json();
        if (data && Array.isArray(data.cars)) {
          data.cars = data.cars.map((val) => ({
            id: val.id,
            name: val.name
          }));
        }

        return new Response(JSON.stringify(data), {
          status: response.status,
          statusText: response.statusText,
          headers: { "Content-Type": "application/json" }
        });
      } catch {
        return null;
      }
    }
  });
})();