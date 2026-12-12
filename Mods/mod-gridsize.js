(() => {
  "use strict";
  const Loader = window.__DCModLoader;
  if (!Loader) return;

  Loader.registerBundlePatcher("gridsize", (scriptText) => {
    let patched = scriptText;

    // 0. Guard clearStoredPosition against null WASM pointer crashes on playtest keys
    patched = patched.replace(
      /clearStoredPosition\(\)\{/,
      "clearStoredPosition(){if(!this.__wbg_ptr)return;"
    );

    // 1. Grid Size math & coordinate display (matches both /15)*15 and 15/2)/15)*15)
    patched = patched.replaceAll(/\/15\)\*15\b/g, "/gridSize)*gridSize");
    patched = patched.replaceAll(/\b15\/2(?=\)\/gridSize)/g, "gridSize/2");
    patched = patched.replace(/(\+!![^-]*-\+!![^)]*)/, "($1)*gridSize/15");
    patched = patched.replaceAll(/Math\.trunc\(([^.])*\.([xyz])\/15\)/g, "($1.$2/15).toFixed(2)");
    patched = patched.replace(/children:\[`Level `,([^]]*)\]/, "children:[`Level `,$1.toFixed(2)]");

    // 2. Rotation Angle math & HUD readout
    patched = patched
      .replaceAll(/(\w+)\.yaw=(\w+)\(\w+\.yaw-90\)/g, "$1.yaw=$2($1.yaw-rotationAngle)")
      .replace(/X: [^(]+\((\w+)[^Y]+Y: [^Z]+Z: [^}]+}/, "$&   R: ${($1.yaw)}");

    // 3. Shift+R counterclockwise rotation while selecting an existing piece
    patched = patched.replace(
      /else if\((\w+)\.keysDown\.has\(`KeyR`\)[^=]+=[^=]+=(\w+)[^=]+=(\w+)[^M]+Modified\(\)\)\}/,
      `else if ($1.keysDown.has('KeyR')) {
        const dir = ($1.keysDown.has('ShiftLeft') || $1.keysDown.has('ShiftRight')) ? 1 : -1;
        $2.yaw = $3($2.yaw + dir * rotationAngle);
        this.checkCursorCollisions();
        Object.assign(this.editInitial, {
          x: $2.x,
          z: $2.z,
          yaw: $2.yaw,
        });
        this.context.markModified();
      }`
    );

    patched = patched.replace(
      /(let \w+=(\w+)\.keysDown\.has\(`KeyR`\);)(\w+&&\(\w+\.yaw=[\w$]+\(\w+\.yaw)-(\w+)\)\);/,
      "$1$3+(($2.keysDown.has(`ShiftLeft`)||$2.keysDown.has(`ShiftRight`))?$4:-$4)));"
    );

    // 5. Define state & step handlers for Grid Size and Rotation Angle
    patched += "\nlet gridSize = 15;";
    patched +=
      '\nfunction addGridSize(change) { let values = [1, 3, 5, 15, 30]; gridSize = values[Math.min(Math.max(values.indexOf(gridSize) + change, 0), values.length - 1)]; const el = document.querySelector(".grid-size"); if (el) el.textContent = gridSize; }';

    patched += "\nlet rotationAngle = 90;";
    patched +=
      '\nfunction addRotationAngle(change) { let values = [1, 2, 3, 5, 6, 9, 10, 15, 18, 30, 45, 90, 180]; rotationAngle = values[Math.min(Math.max(values.indexOf(rotationAngle) + change, 0), values.length - 1)]; const el = document.querySelector(".rotation-angle"); if (el) el.textContent = rotationAngle; }';

    // 6. Clone the LAPS editor control into both GRID SIZE and ROTATION ANGLE
    const anchor = ",{info:`A track with laps should only have a Start and not a Finish.`,";
    const anchorIdx = patched.indexOf(anchor);
    const endMarker = "children:`+`";
    const endMarkerIdx = patched.indexOf(endMarker, anchorIdx);

    if (anchorIdx !== -1 && endMarkerIdx !== -1) {
      const start = patched.slice(0, anchorIdx).lastIndexOf(",") - 2;
      const end = endMarkerIdx + 20;
      const baseMenuSection = patched.slice(start, end);

      const gridSizeSection = baseMenuSection
        .replace("laps-count", "laps-count grid-size")
        .replace("A track with laps should only have a Start and not a Finish.", "Change grid size.")
        .replace("children:`LAPS`", "children:`GRID SIZE`")
        .replaceAll(/[^.]\.addLaps\(/g, "addGridSize(")
        .replace("children:i===1?`no laps`:i", "children:gridSize");

      const rotationSection = baseMenuSection
        .replace("laps-count", "laps-count rotation-angle")
        .replace("A track with laps should only have a Start and not a Finish.", "Change rotation angle.")
        .replace("children:`LAPS`", "children:`ROTATION ANGLE`")
        .replaceAll(/[^.]\.addLaps\(/g, "addRotationAngle(")
        .replace("children:i===1?`no laps`:i", "children:rotationAngle");

      patched = patched.slice(0, end) + gridSizeSection + rotationSection + patched.slice(end);
    } else {
      console.warn("[ModLoader:gridsize] Editor menu anchor not found.");
    }

    return patched;
  });
})();
