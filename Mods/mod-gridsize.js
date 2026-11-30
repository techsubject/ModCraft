(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  Loader.registerBundlePatcher("gridsize", (scriptText) => {
    let patched = scriptText;
    patched = patched.replaceAll("15/2)/15)*15", "gridSize/2)/gridSize)*gridSize");
    patched = patched.replace(/(\+!![^-]*-\+!![^)]*)/, "($1)*gridSize/15");
    patched = patched.replaceAll(/Math\.trunc\(([^.])*\.([xyz])\/15\)/g, "($1.$2/15).toFixed(2)");
    patched = patched.replace(/children:\[`Level `,([^]]*)\]/, "children:[`Level `,$1.toFixed(2)]");

    patched += "\nlet gridSize = 15;";
    patched += '\nfunction addGridSize(change) { let values = [1, 3, 5, 15, 30]; gridSize = values[Math.min(Math.max(values.indexOf(gridSize) + change, 0), values.length - 1)]; document.querySelector(".grid-size").textContent = gridSize; }';

    const anchor = ",{info:`A track with laps should only have a Start and not a Finish.`,";
    const anchorIdx = patched.indexOf(anchor);
    const endMarker = "children:`+`";
    const endMarkerIdx = patched.indexOf(endMarker, anchorIdx);
    if (anchorIdx !== -1 && endMarkerIdx !== -1) {
      const start = patched.slice(0, anchorIdx).lastIndexOf(",") - 2;
      const end = endMarkerIdx + 20;
      let menuSection = patched.slice(start, end);
      menuSection = menuSection.replace("laps-count", "laps-count grid-size");
      menuSection = menuSection.replace("A track with laps should only have a Start and not a Finish.", "Change grid size.");
      menuSection = menuSection.replace("children:`LAPS`", "children:`GRID SIZE`");
      menuSection = menuSection.replaceAll(/[^.]\.addLaps\(/g, "addGridSize(");
      menuSection = menuSection.replace("children:i===1?`no laps`:i", "children:gridSize");
      patched = patched.slice(0, end) + menuSection + patched.slice(end);
    } else {
      console.warn("[ModLoader:gridsize] Grid-size menu anchor not found.");
    }

    return patched;
  });
})();