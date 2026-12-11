// Real CAD for teardowns built on a published robot arm (public/models/arm-cad/<design>.json,
// made by scripts/arm-cad/build-<design>.mjs from the maker's own model files).
//
// When a teardown is based on a design with CAD, its drawing is the exploded view rendered from that
// geometry instead of an image model's picture, and each piece of the list is pinned to the CAD
// piece it names. Pieces the CAD does not contain (a plinth, a tool this installation adds) get no
// pin on the drawing.

import fs from 'node:fs';
import path from 'node:path';

export function loadArmCad(publicDir) {
  const dir = path.join(publicDir, 'models', 'arm-cad');
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (m.design && m.plateUrl && m.glbUrl && Array.isArray(m.pieces)) out.set(m.design, m);
    } catch {
      // a broken manifest is left out
    }
  }
  return out;
}

/** The CAD piece a teardown piece names: the longest matching term wins ("Elbow drive" → J3). */
function cadPieceFor(cad, name) {
  const text = ` ${String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  let best = null;
  let bestLen = 0;
  for (const p of cad.pieces) {
    for (const term of p.match || []) {
      const t = ` ${term.toLowerCase()} `;
      if (text.includes(t) && term.length > bestLen) {
        best = p;
        bestLen = term.length;
      }
    }
  }
  return best;
}

/**
 * What a teardown built on a published arm gets from that arm's CAD: the 3D model (each piece of
 * the list mapped to the CAD piece it names) and the makers' own print files for the pieces it
 * names. The realistic drawing stays the generated one; the CAD render is only its reference.
 */
export function armCadInfo(cad, teardown) {
  const pieces = {};
  for (const p of teardown.parts || []) {
    const hit = cadPieceFor(cad, p.name);
    if (hit) pieces[p.id] = hit.id;
  }
  return {
    design: cad.design,
    name: cad.name,
    glbUrl: cad.glbUrl,
    source: cad.source,
    license: cad.license,
    licenseUrl: cad.licenseUrl,
    credit: cad.credit,
    heightM: cad.heightM,
    note: cad.note,
    pieces,
    cadPieces: cad.pieces.map(p => ({ id: p.id, name: p.name })),
    ...(cad.print ? { print: cad.print } : {}),
    ...(cad.mechanics ? { mechanics: cad.mechanics } : {}),
  };
}

/** The prompt that turns the CAD render into a photoreal exploded view showing the mechanics. */
export function cadPlatePrompt(cad, partName, list) {
  return `This picture is an exploded view rendered from the real CAD of the ${cad.name} robot arm, which this ${partName} is built on. Redraw it as a photorealistic exploded product render. Keep every 3D-printed housing exactly where, how big and how shaped it is in this picture, and keep the same viewpoint and spacing, so the drawing stays true to the real design. The printed housings are matte white or light grey plastic. Open them up so the mechanics inside are visible, and show the real hardware of each piece in this list at its joint: NEMA 17 stepper motors (black, with planetary gearboxes where the list says so), GT2 or HTD timing belts and toothed aluminium pulleys, steel ball bearings, steel shafts, limit switches, cables and the green control board in the base. Pieces in the list that are not in the picture (for example a stand, a tool or a clamp) go where they attach, in the same style:
${list}
Thin grey dashed alignment lines between pieces, studio lighting, plain white background, portrait layout. No text, no labels, no numbers, no arrows, no people.`;
}
