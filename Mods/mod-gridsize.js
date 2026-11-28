(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader || !Loader.isEnabled("gridsize")) return;

  const extensionVersion = "0.1.0\n7\n";

  String.prototype.insert = function (index, string) {
    return this.slice(0, index) + string + this.slice(index);
  };

  async function loadGame() {
    if (document.readyState === "loading") {
      await new Promise((resolve) => addEventListener("DOMContentLoaded", resolve, { once: true }));
    }
    const scriptEl = document.querySelector("script");
    if (!scriptEl?.src) return;

    const scriptUrl = scriptEl.src;
    const scriptResponse = await Loader.realFetch(scriptUrl);
    let scriptText = await scriptResponse.text();

    scriptText = scriptText.replaceAll("import.meta.url", JSON.stringify(scriptUrl));
    scriptText = scriptText.replaceAll("15/2)/15)*15", "gridSize/2)/gridSize)*gridSize");
    scriptText = scriptText.replace(/(\+!![^-]*-\+!![^)]*)/, "($1)*gridSize/15");
    scriptText = scriptText.replaceAll(/Math\.trunc\(([^.])*\.([xyz])\/15\)/g, "($1.$2/15).toFixed(2)");
    scriptText = scriptText.replace(/children:\[`Level `,([^]]*)\]/, "children:[`Level `,$1.toFixed(2)]");

    scriptText += "\nlet gridSize = 15;";
    scriptText += '\nfunction addGridSize(change) { let values = [1, 3, 5, 15, 30]; gridSize = values[Math.min(Math.max(values.indexOf(gridSize) + change, 0), values.length - 1)]; document.querySelector(".grid-size").textContent = gridSize; }';

    const anchor = ",{info:`A track with laps should only have a Start and not a Finish.`,";
    const anchorIdx = scriptText.indexOf(anchor);
    if (anchorIdx !== -1) {
      let start = scriptText.slice(0, anchorIdx).lastIndexOf(",") - 2;
      let end = scriptText.indexOf("children:`+`") + 20;
      let menuSection = scriptText.slice(start, end);
      menuSection = menuSection.replace("laps-count", "laps-count grid-size");
      menuSection = menuSection.replace("A track with laps should only have a Start and not a Finish.", "Change grid size.");
      menuSection = menuSection.replace("children:`LAPS`", "children:`GRID SIZE`");
      menuSection = menuSection.replaceAll(/[^.]\.addLaps\(/g, "addGridSize(");
      menuSection = menuSection.replace("children:i===1?`no laps`:i", "children:gridSize");
      scriptText = scriptText.insert(end, menuSection);
    }

    let messageMatch = scriptText.match(/function (\w+)\(\w+,\w+\){let \w+=\w+\+\+;/);
    if (messageMatch) {
      scriptText += `const message = ${messageMatch[1]};`;
    } else {
      scriptText += `const message = (type, text) => console.log("[GridSize Tools]", type, text);`;
    }
    scriptText += "export {message};";

    const scriptElement = document.createElement("script");
    scriptElement.type = "module";
    scriptElement.src = URL.createObjectURL(new Blob([scriptText], { type: "text/javascript" }));
    document.head.appendChild(scriptElement);

    const game = await import(scriptElement.src);

    Loader.realFetch("https://dashcraft.io/remake/version.txt?t=" + Date.now())
      .then((r) => r.text())
      .then((version) => {
        let [main, sub] = version.split("\n");
        if (version !== extensionVersion) {
          game.message("error", `Grid Size Tools not updated for version ${main} (${sub}).`);
        } else {
          game.message("success", "DashCraft Mod Loader ready.");
        }
      })
      .catch(() => {});
  }

  loadGame();
})();
