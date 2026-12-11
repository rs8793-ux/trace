// Packs a published arm's own printable STL files into one zip per section of the arm, each with a
// size table and import notes, and lists them in public/models/arm-cad/<design>.json (run after
// build-arm-cad.mjs). The sections, source and licence are in scripts/arm-cad/designs/<design>.mjs (print).
//
// Usage: node scripts/arm-cad/pack-arm-print.mjs <design> <folder holding the maker's STL files>
// Needs the system `zip` command.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readStl } from './urdf.mjs';

const [DESIGN_ID, stlDir] = process.argv.slice(2);
if (!DESIGN_ID || !stlDir || !fs.existsSync(stlDir)) {
  console.error('Usage: node scripts/arm-cad/pack-arm-print.mjs <design> <STL folder>');
  process.exit(1);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const D = (await import(`./designs/${DESIGN_ID}.mjs`)).default;
const P = D.print;
const OUT = path.join(ROOT, `public/models/arm-cad/${D.design}-print`);
const MANIFEST = path.join(ROOT, `public/models/arm-cad/${D.design}.json`);
if (!fs.existsSync(MANIFEST)) throw new Error(`Build the model first: ${MANIFEST}`);

// every STL under the folder, as paths relative to it
const all = [];
const walk = dir => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.stl$/i.test(e.name)) all.push(path.relative(stlDir, f));
  }
};
walk(stlDir);
const taken = new Set();

const mm = v => Math.round(v * 10) / 10;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const groups = [];

for (const g of P.groups) {
  const files = all.filter(f => !taken.has(f) && new RegExp(g.files).test(f)).sort();
  if (!files.length) throw new Error(`No files for ${g.id}`);
  files.forEach(f => taken.add(f));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `${D.design}-${g.id}-`));
  const parts = [];
  for (const f of files) {
    const tris = readStl(path.join(stlDir, f));
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tris.length; i++) {
      const k = i % 3;
      if (tris[i] < lo[k]) lo[k] = tris[i];
      if (tris[i] > hi[k]) hi[k] = tris[i];
    }
    const name = path.basename(f);
    parts.push({ file: name, size: hi.map((h, k) => mm(h - lo[k])) });
    fs.copyFileSync(path.join(stlDir, f), path.join(tmp, name));
  }
  const table = parts.map(p => `  ${p.file.padEnd(34)} ${p.size.join(' x ')} mm`).join('\n');
  fs.writeFileSync(
    path.join(tmp, 'README.txt'),
    `${D.name} · ${g.name}\n\nThe makers' own print files, at real size. Units: millimetres. ${P.quantities}\n\nSize of each part (its box as laid out in the file):\n${table}\n\nOpen in Blender: File > Import > STL, then set Scene Units to millimetres (or scale 0.001 for metres).\nOpen in Fusion: Insert > Insert Mesh, units Millimeter. To edit it as a solid, right-click the mesh > Mesh to BRep.\nOpen in a slicer (PrusaSlicer, Bambu Studio, Cura): drag the STL in and lay it flat before slicing.\n\nSource: ${P.source} (${P.folder})\nDesign: ${D.name}. Licence: ${P.license} (${P.licenseUrl}). Unchanged; Trace only packed them.\n`,
  );
  const zip = path.join(OUT, `${g.id}.zip`);
  execFileSync('zip', ['-q', '-9', '-j', zip, ...fs.readdirSync(tmp).map(f => path.join(tmp, f))]);
  fs.rmSync(tmp, { recursive: true, force: true });
  const bytes = fs.statSync(zip).size;
  groups.push({ id: g.id, name: g.name, url: `/models/arm-cad/${D.design}-print/${g.id}.zip`, bytes, cad: g.cad, parts });
  console.log(`${g.id}: ${parts.length} parts, ${(bytes / 1e6).toFixed(1)} MB`);
}
const left = all.filter(f => !taken.has(f));
if (left.length) console.warn('Not in any section:', left.join(', '));

manifest.print = { source: P.source, license: P.license, licenseUrl: P.licenseUrl, units: 'mm', groups };
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));
