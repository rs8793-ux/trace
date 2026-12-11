// Packs PAROL6's own printable STL files (from the PAROL6 hardware repository, CERN-OHL-S-2.0) into
// one zip per section of the arm, with a size table and import notes, and lists them in parol6.json.
//
// Usage: node scripts/arm-cad/pack-parol6-print.mjs <path to the PAROL6 repo's STL folder>
// Needs the system `zip` command.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readStl } from './urdf.mjs';

const stlDir = process.argv[2];
if (!stlDir || !fs.existsSync(stlDir)) {
  console.error('Usage: node scripts/arm-cad/pack-parol6-print.mjs <PAROL6 STL folder>');
  process.exit(1);
}
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'public/models/arm-cad/parol6-print');
const MANIFEST = path.join(ROOT, 'public/models/arm-cad/parol6.json');
const REPO = 'https://github.com/PCrnjak/PAROL6-Desktop-robot-arm';

// Section of the arm → its folder in the repo, and the CAD pieces (parol6.json ids) it prints
const GROUPS = [
  { id: 'base', name: 'Base and electronics case', folder: 'BASE', cad: ['base'] },
  { id: 'shoulder', name: 'Shoulder turret and J1 drive', folder: 'SHOULDER', cad: ['shoulder', 'j1'] },
  { id: 'upper-arm', name: 'Upper arm, J2 and J3 pulleys', folder: 'UPPER_ARM', cad: ['upper', 'j2', 'j3'] },
  { id: 'elbow', name: 'Elbow housing (J4)', folder: 'ELBOW', cad: ['elbow'] },
  { id: 'forearm', name: 'Forearm (J5) and pulleys', folder: 'FOREARM', cad: ['forearm'] },
  { id: 'wrist', name: 'Wrist (J6)', folder: 'WRIST', cad: ['wrist', 'flange'] },
];

const mm = v => Math.round(v * 10) / 10;
fs.mkdirSync(OUT, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const printGroups = [];

for (const g of GROUPS) {
  const src = path.join(stlDir, g.folder);
  const files = fs.readdirSync(src).filter(f => /\.stl$/i.test(f)).sort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `parol6-${g.id}-`));
  const parts = [];
  for (const f of files) {
    const tris = readStl(path.join(src, f));
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tris.length; i++) {
      const k = i % 3;
      if (tris[i] < lo[k]) lo[k] = tris[i];
      if (tris[i] > hi[k]) hi[k] = tris[i];
    }
    const size = hi.map((h, k) => mm(h - lo[k]));
    parts.push({ file: f, size });
    fs.copyFileSync(path.join(src, f), path.join(tmp, f));
  }
  const table = parts.map(p => `  ${p.file.padEnd(34)} ${p.size.join(' x ')} mm`).join('\n');
  fs.writeFileSync(
    path.join(tmp, 'README.txt'),
    `PAROL6 · ${g.name}\n\nThe makers' own print files, at real size. Units: millimetres. Print one of each unless the PAROL6 building instructions say otherwise.\n\nSize of each part (its box as laid out for printing):\n${table}\n\nOpen in Blender: File > Import > STL, then set Scene Units to millimetres (or scale 0.001 for metres).\nOpen in Fusion: Insert > Insert Mesh, units Millimeter. To edit it as a solid, right-click the mesh > Mesh to BRep.\nOpen in a slicer (PrusaSlicer, Bambu Studio, Cura): drag the STL in; it is already oriented for printing.\n\nSource: ${REPO} (folder STL/${g.folder})\nDesign: PAROL6 by Source Robotics. Licence: CERN-OHL-S-2.0 (https://ohwr.org/cern_ohl_s_v2.txt). Unchanged; Trace only packed them.\n`,
  );
  const zip = path.join(OUT, `${g.id}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-q', '-9', '-j', zip, ...fs.readdirSync(tmp).map(f => path.join(tmp, f))]);
  fs.rmSync(tmp, { recursive: true, force: true });
  const bytes = fs.statSync(zip).size;
  printGroups.push({ id: g.id, name: g.name, url: `/models/arm-cad/parol6-print/${g.id}.zip`, bytes, cad: g.cad, parts });
  console.log(`${g.id}: ${parts.length} parts, ${(bytes / 1e6).toFixed(1)} MB`);
}

manifest.print = {
  source: REPO,
  license: 'CERN-OHL-S-2.0',
  licenseUrl: 'https://ohwr.org/cern_ohl_s_v2.txt',
  units: 'mm',
  groups: printGroups,
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
