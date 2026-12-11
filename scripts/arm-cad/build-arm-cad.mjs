// Builds Trace's CAD teardown assets for a published robot arm from a URDF of it (one mesh per link):
//   public/models/arm-cad/<design>.glb          every piece as its own mesh, assembled, y up
//   public/models/arm-cad/<design>-exploded.png the exploded view drawn from that geometry (reference only)
//   public/models/arm-cad/<design>.json         pieces, explode offsets, where each sits on the drawing
// Usage: node scripts/arm-cad/build-arm-cad.mjs <design> <path to the URDF, mesh paths made relative>
// The design's pieces, source and licence are in scripts/arm-cad/designs/<design>.mjs.
// Changes made by Trace: links grouped into teaching pieces, recoloured, exploded, rendered; meshes are
// thinned by welding vertices closer than the design's weld size, otherwise unchanged.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadUrdf } from './urdf.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'public/models/arm-cad');
const [DESIGN_ID, urdf] = process.argv.slice(2);
if (!DESIGN_ID || !urdf || !fs.existsSync(urdf)) throw new Error('Usage: build-arm-cad.mjs <design> <urdf>');
const D = (await import(`./designs/${DESIGN_ID}.mjs`)).default;

const STRUCTURE = D.structureColor || [0.86, 0.87, 0.89];
const MOTOR = [0.09, 0.09, 0.1];
const METAL = [0.66, 0.68, 0.7];
const COLORS = { structure: STRUCTURE, motor: MOTOR, metal: METAL };

const robot = loadUrdf(urdf);
const PIECES = D.pieces.map(p => ({ ...p, color: COLORS[p.finish || 'structure'] }));
for (const p of PIECES) {
  p.parts = robot.visuals.filter(v => p.links.includes(v.link));
  if (!p.parts.length) throw new Error(`No visual for ${p.id}`);
}
// Where each piece sits at full explode: one step along the chain per joint up to it, so the pieces
// pull apart along the arm itself (URDF z up, metres).
const jointAt = name => {
  const m = robot.jointWorld.get(name);
  if (!m) throw new Error(`No joint ${name}`);
  return [m[3], m[7], m[11]];
};
{
  let acc = [0, 0, 0];
  let prev = [0, 0, 0];
  for (const p of PIECES) {
    if (p.offset) continue;
    if (p.joint) {
      const at = jointAt(p.joint);
      const d = at.map((x, k) => x - prev[k]);
      const l = Math.hypot(...d) || 1;
      // a piece nested inside the one before (between its side plates) takes more steps to come clear
      acc = acc.map((x, k) => x + (d[k] / l) * D.gap * (p.steps || 1));
      prev = at;
    } else if (p !== PIECES[0]) {
      acc = acc.map((x, k) => x + (k === 2 ? D.gap : 0));
    }
    p.offset = acc.map(x => Math.round(x * 1000) / 1000);
  }
}
const WELD = D.weldM || 1e-5;

// ---------- GLB (y up: x, z, -y) with indexed positions per piece ----------
function indexed(trisList) {
  const map = new Map();
  const pos = [];
  const idx = [];
  for (const tris of trisList) {
    for (let i = 0; i < tris.length; i += 3) {
      const x = tris[i];
      const y = tris[i + 2];
      const z = -tris[i + 1];
      const key = `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
      let k = map.get(key);
      if (k === undefined) {
        k = pos.length / 3;
        map.set(key, k);
        pos.push(x, y, z);
      }
      idx.push(k);
    }
  }
  // drop triangles that collapsed when welding
  const clean = [];
  const seen = new Set();
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((m, n) => m - n).join(',');
    if (seen.has(k)) continue;
    seen.add(k);
    clean.push(a, b, c);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(clean) };
}

function writeGlb(file) {
  const chunks = [];
  let offset = 0;
  const views = [];
  const accessors = [];
  const meshes = [];
  const nodes = [];
  const materials = [];
  const push = (arr, target) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    chunks.push(buf);
    offset += buf.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      offset += pad;
    }
    return views.length - 1;
  };
  for (const p of PIECES) {
    const { pos, idx } = indexed(p.parts.map(v => v.tris));
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
    const pv = push(pos, 34962);
    const iv = push(idx, 34963);
    accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
    accessors.push({ bufferView: iv, componentType: 5125, count: idx.length, type: 'SCALAR' });
    materials.push({ name: p.id, pbrMetallicRoughness: { baseColorFactor: [...p.color, 1], metallicFactor: p.color === METAL ? 0.6 : 0, roughnessFactor: 0.6 } });
    meshes.push({ name: p.id, primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1, material: materials.length - 1 }] });
    const [ox, oy, oz] = p.offset;
    nodes.push({ name: p.id, mesh: meshes.length - 1, extras: { name: p.name, explode: [ox, oz, -oy] } });
    p.triangles = idx.length / 3;
  }
  const json = {
    asset: { version: '2.0', generator: 'Trace arm-cad', copyright: D.credit },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(json));
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  const ch = (len, type) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(len, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  fs.writeFileSync(file, Buffer.concat([header, ch(jsonBuf.length, 0x4e4f534a), jsonBuf, ch(bin.length, 0x004e4942), bin]));
}

// ---------- Exploded drawing: orthographic z-buffer render, flat shading, ink outlines ----------
const W = 1024;
const H = 1536;
const SS = 2; // supersampling
const RW = W * SS;
const RH = H * SS;
const norm = v => {
  const l = Math.hypot(...v) || 1;
  return v.map(x => x / l);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Camera looks from the front-left, above (URDF z up): the arm's reach runs left to right.
const VIEW = norm(D.view || [0.55, -1, 0.62]); // from target toward camera
const RIGHT = norm(cross([0, 0, 1], VIEW));
const UP = cross(VIEW, RIGHT);
const LIGHT = norm([0.25, -0.6, 1]);

function renderPlate(explode) {
  const placed = PIECES.map(p => ({ p, off: p.offset.map(v => v * explode) }));
  // projection bounds
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const { p, off } of placed) for (const v of p.parts) for (let i = 0; i < v.tris.length; i += 3) {
    const q = [v.tris[i] + off[0], v.tris[i + 1] + off[1], v.tris[i + 2] + off[2]];
    const u = dot(q, RIGHT);
    const w = dot(q, UP);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, w);
    maxV = Math.max(maxV, w);
  }
  const margin = 0.08;
  const scale = Math.min((RW * (1 - 2 * margin)) / (maxU - minU), (RH * (1 - 2 * margin)) / (maxV - minV));
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const toPx = q => [RW / 2 + (dot(q, RIGHT) - cu) * scale, RH / 2 - (dot(q, UP) - cv) * scale, dot(q, VIEW)];

  const depth = new Float32Array(RW * RH).fill(-Infinity);
  const shade = new Float32Array(RW * RH * 3).fill(1);
  const id = new Int16Array(RW * RH).fill(-1);
  const nrm = new Float32Array(RW * RH * 3);
  placed.forEach(({ p, off }, pi) => {
    for (const v of p.parts) {
      const t = v.tris;
      for (let i = 0; i < t.length; i += 9) {
        const a = [t[i] + off[0], t[i + 1] + off[1], t[i + 2] + off[2]];
        const b = [t[i + 3] + off[0], t[i + 4] + off[1], t[i + 5] + off[2]];
        const c = [t[i + 6] + off[0], t[i + 7] + off[1], t[i + 8] + off[2]];
        let n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
        if (dot(n, VIEW) < 0) n = n.map(x => -x);
        const lam = Math.max(0, dot(n, LIGHT));
        const k = 0.5 + 0.42 * lam + 0.08 * Math.max(0, n[2]);
        const col = p.color.map(x => Math.min(1, x * k + (p.color === MOTOR ? 0.06 * lam : 0)));
        const [A, B, C] = [toPx(a), toPx(b), toPx(c)];
        const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
        const x1 = Math.min(RW - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
        const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
        const y1 = Math.min(RH - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
        const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        if (Math.abs(area) < 1e-9) continue;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
          const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
          const o = y * RW + x;
          if (z <= depth[o]) continue;
          depth[o] = z;
          id[o] = pi;
          shade[o * 3] = col[0];
          shade[o * 3 + 1] = col[1];
          shade[o * 3 + 2] = col[2];
          nrm[o * 3] = n[0];
          nrm[o * 3 + 1] = n[1];
          nrm[o * 3 + 2] = n[2];
        }
      }
    }
  });

  // Dashed alignment lines along each joint, from the parent's exploded joint point to the child's.
  const joints = D.lines;

  const lines = [];
  const centre = p => {
    const s = [0, 0, 0];
    let n = 0;
    for (const v of p.parts) for (let i = 0; i < v.tris.length; i += 3) {
      s[0] += v.tris[i];
      s[1] += v.tris[i + 1];
      s[2] += v.tris[i + 2];
      n++;
    }
    return s.map(x => x / n);
  };
  for (const [a, b, j] of joints) {
    const pa = PIECES.find(p => p.id === a);
    const pb = PIECES.find(p => p.id === b);
    const jw = j && robot.jointWorld.get(j);
    const at = jw ? [jw[3], jw[7], jw[11]] : centre(pb);
    const A = toPx(at.map((x, k) => x + pa.offset[k] * explode));
    const B = toPx(at.map((x, k) => x + pb.offset[k] * explode));
    lines.push([A, B]);
  }
  const ink = new Uint8Array(RW * RH);
  for (const [A, B] of lines) {
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const steps = Math.ceil(len);
    for (let s = 0; s <= steps; s++) {
      if (Math.floor(s / (10 * SS)) % 2) continue; // dashes
      const t = s / Math.max(1, steps);
      const x = Math.round(A[0] + (B[0] - A[0]) * t);
      const y = Math.round(A[1] + (B[1] - A[1]) * t);
      const z = A[2] + (B[2] - A[2]) * t;
      for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
        const o = (y + dy) * RW + (x + dx);
        if (o >= 0 && o < RW * RH && z > depth[o] - 1e-4) ink[o] = 1;
      }
    }
  }

  // Outlines where the piece, depth or surface direction changes.
  const out = Buffer.alloc(W * H * 3);
  const edge = new Uint8Array(RW * RH);
  for (let y = 1; y < RH - 1; y++) for (let x = 1; x < RW - 1; x++) {
    const o = y * RW + x;
    for (const q of [o + 1, o + RW]) {
      if (id[o] !== id[q]) {
        edge[o] = 2;
        break;
      }
      if (id[o] < 0) continue;
      if (Math.abs(depth[o] - depth[q]) > 0.004) {
        edge[o] = 2;
        break;
      }
      const d = nrm[o * 3] * nrm[q * 3] + nrm[o * 3 + 1] * nrm[q * 3 + 1] + nrm[o * 3 + 2] * nrm[q * 3 + 2];
      if (d < 0.75) edge[o] = 1;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const o = (y * SS + sy) * RW + (x * SS + sx);
      let r = shade[o * 3];
      let g = shade[o * 3 + 1];
      let b = shade[o * 3 + 2];
      if (edge[o] === 2) [r, g, b] = [0.16, 0.16, 0.17];
      else if (edge[o] === 1) [r, g, b] = [r * 0.62, g * 0.62, b * 0.62];
      else if (ink[o] && id[o] < 0) [r, g, b] = [0.55, 0.55, 0.56];
      c[0] += r;
      c[1] += g;
      c[2] += b;
    }
    const o = (y * W + x) * 3;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round(Math.min(1, c[k] / (SS * SS)) * 255);
  }

  // Where each piece shows on the drawing: centre and box of its visible pixels.
  const anchors = PIECES.map((p, pi) => {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let x0 = RW;
    let y0 = RH;
    let x1 = 0;
    let y1 = 0;
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      if (id[y * RW + x] !== pi) continue;
      n++;
      sx += x;
      sy += y;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    // the visible pixel nearest the centre, so the pin sits on the piece itself
    let cx = sx / n;
    let cy = sy / n;
    if (id[Math.round(cy) * RW + Math.round(cx)] !== pi) {
      let best = Infinity;
      for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) {
        if (id[y * RW + x] !== pi) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < best) {
          best = d;
          [cx, cy] = [x, y];
        }
      }
    }
    const r = v => Math.round(v * 1000) / 1000;
    return { x: r(cx / RW), y: r(cy / RH), box: { x0: r(x0 / RW), y0: r(y0 / RH), x1: r(x1 / RW), y1: r(y1 / RH) }, visiblePx: n };
  });
  return { png: encodePng(out, W, H), anchors };
}

function encodePng(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

fs.mkdirSync(OUT, { recursive: true });
writeGlb(path.join(OUT, `${D.design}.glb`));
const PLATE_EXPLODE = 1;
const { png, anchors } = renderPlate(PLATE_EXPLODE);
fs.writeFileSync(path.join(OUT, `${D.design}-exploded.png`), png);
const manifestFile = path.join(OUT, `${D.design}.json`);
const before = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
let top = 0;
for (const p of PIECES) for (const v of p.parts) for (let i = 2; i < v.tris.length; i += 3) top = Math.max(top, v.tris[i]);
const manifest = {
  design: D.design,
  name: D.name,
  source: D.source,
  license: D.license,
  licenseUrl: D.licenseUrl,
  credit: D.credit,
  glbUrl: `/models/arm-cad/${D.design}.glb`,
  plateUrl: `/models/arm-cad/${D.design}-exploded.png`,
  plateSize: [W, H],
  plateExplode: PLATE_EXPLODE,
  heightM: Math.round(top * 1000) / 1000,
  note: D.note,
  pieces: PIECES.map((p, i) => ({ id: p.id, name: p.name, drives: p.drives || [], match: p.match, triangles: p.triangles, anchor: anchors[i] })),
  // print files are added by pack-arm-print.mjs and kept when the model is rebuilt
  ...(before.print ? { print: before.print } : {}),
  ...(before.mechanics ? { mechanics: before.mechanics } : {}),
};
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
for (const p of manifest.pieces) console.log(p.id.padEnd(9), String(p.triangles).padStart(7), 'tris', JSON.stringify(p.offset || ''), JSON.stringify(p.anchor));
console.log('height', manifest.heightM, 'm; glb', (fs.statSync(path.join(OUT, `${D.design}.glb`)).size / 1e6).toFixed(2), 'MB; png', (png.length / 1e3).toFixed(0), 'KB');
