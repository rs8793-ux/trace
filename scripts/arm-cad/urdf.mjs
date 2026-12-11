// Minimal URDF + binary/ASCII STL reader with no dependencies. Reads a robot description into
// world-space triangles per visual, at the joint angles given (default all zero).

import fs from 'node:fs';
import path from 'node:path';

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
};
const nums = (s, n = 3) => (s ? s.trim().split(/\s+/).map(Number) : new Array(n).fill(0));

// 4×4 row-major matrices as flat arrays of 16.
export const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
  return o;
}
/** URDF origin: translate xyz, then fixed-axis roll-pitch-yaw (R = Rz(y)·Ry(p)·Rx(r)). */
export function originMatrix(xyz, rpy) {
  const [r, p, y] = rpy;
  const [cr, sr, cp, sp, cy, sy] = [Math.cos(r), Math.sin(r), Math.cos(p), Math.sin(p), Math.cos(y), Math.sin(y)];
  return [
    cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, xyz[0],
    sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, xyz[1],
    -sp, cp * sr, cp * cr, xyz[2],
    0, 0, 0, 1,
  ];
}
function axisAngle(axis, a) {
  const [x, y, z] = axis;
  const n = Math.hypot(x, y, z) || 1;
  const [u, v, w] = [x / n, y / n, z / n];
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  return [
    t * u * u + c, t * u * v - s * w, t * u * w + s * v, 0,
    t * u * v + s * w, t * v * v + c, t * v * w - s * u, 0,
    t * u * w - s * v, t * v * w + s * u, t * w * w + c, 0,
    0, 0, 0, 1,
  ];
}
export const apply = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
  m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
  m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];

export function readStl(file) {
  const buf = fs.readFileSync(file);
  const count = buf.length >= 84 ? buf.readUInt32LE(80) : 0;
  if (buf.length === 84 + count * 50) {
    const tris = new Float32Array(count * 9);
    for (let i = 0; i < count; i++) {
      const o = 84 + i * 50 + 12;
      for (let k = 0; k < 9; k++) tris[i * 9 + k] = buf.readFloatLE(o + k * 4);
    }
    return tris;
  }
  const out = [];
  for (const m of buf.toString('utf8').matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
  return new Float32Array(out);
}

/** Every <visual> of the robot as { link, name, color, tris (world, metres, z up) }. */
export function loadUrdf(urdfFile, angles = {}) {
  const dir = path.dirname(urdfFile);
  const xml = fs.readFileSync(urdfFile, 'utf8');
  const links = new Map();
  for (const m of xml.matchAll(/<link\s+name="([^"]+)"\s*(\/>|>([\s\S]*?)<\/link>)/g)) {
    const visuals = [];
    for (const v of (m[3] || '').matchAll(/<visual([^>]*)>([\s\S]*?)<\/visual>/g)) {
      const body = v[2];
      const o = body.match(/<origin[^>]*\/>/)?.[0] || '';
      const mesh = body.match(/<mesh[^>]*\/>/)?.[0] || '';
      const color = body.match(/<color[^>]*\/>/)?.[0] || '';
      visuals.push({
        name: attr(v[1], 'name') || attr(body.match(/<material[^>]*>/)?.[0] || '', 'name') || 'visual',
        origin: originMatrix(nums(attr(o, 'xyz')), nums(attr(o, 'rpy'))),
        file: attr(mesh, 'filename'),
        scale: attr(mesh, 'scale') ? nums(attr(mesh, 'scale')) : [1, 1, 1],
        color: color ? nums(attr(color, 'rgba'), 4) : [0.8, 0.8, 0.8, 1],
      });
    }
    links.set(m[1], visuals);
  }
  const joints = [];
  for (const m of xml.matchAll(/<joint\s+name="([^"]+)"\s+type="([^"]+)"\s*>([\s\S]*?)<\/joint>/g)) {
    const body = m[3];
    const o = body.match(/<origin[^>]*\/>/)?.[0] || '';
    joints.push({
      name: m[1],
      type: m[2],
      parent: attr(body.match(/<parent[^>]*\/>/)[0], 'link'),
      child: attr(body.match(/<child[^>]*\/>/)[0], 'link'),
      origin: originMatrix(nums(attr(o, 'xyz')), nums(attr(o, 'rpy'))),
      axis: nums(attr(body.match(/<axis[^>]*\/>/)?.[0] || '', 'xyz') || '0 0 1'),
    });
  }
  const childOf = new Set(joints.map(j => j.child));
  const root = [...links.keys()].find(l => !childOf.has(l));
  const world = new Map([[root, ident()]]);
  const jointWorld = new Map();
  let changed = true;
  while (changed) {
    changed = false;
    for (const j of joints) {
      if (!world.has(j.parent) || world.has(j.child)) continue;
      const at = mul(world.get(j.parent), j.origin);
      jointWorld.set(j.name, at);
      const a = angles[j.name] || 0;
      world.set(j.child, j.type === 'fixed' || !a ? at : mul(at, axisAngle(j.axis, a)));
      changed = true;
    }
  }
  const out = [];
  for (const [link, visuals] of links) {
    for (const v of visuals) {
      if (!v.file) continue;
      const m = mul(world.get(link), v.origin);
      const raw = readStl(path.join(dir, v.file));
      const tris = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i += 3) {
        const p = apply(m, [raw[i] * v.scale[0], raw[i + 1] * v.scale[1], raw[i + 2] * v.scale[2]]);
        tris[i] = p[0];
        tris[i + 1] = p[1];
        tris[i + 2] = p[2];
      }
      out.push({ link, name: v.name, file: v.file, color: v.color, tris });
    }
  }
  return { visuals: out, joints, jointWorld, linkWorld: world };
}
