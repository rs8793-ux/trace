// The PAROL6's drivetrain, which the official URDF leaves out (its meshes are the printed housings and
// the J1–J3 motors): belts, pulleys, bearings, and the J4–J6 motors and J6 gearbox.
//
// Every size comes from the PAROL6 BOM (data/libraries/robot-arm-references.json):
//   J1  15T → 96T HTD3 belt, 396 mm      J3  20:1 gearbox, then 38T → 42T HTD3 belt, 342 mm
//   J4  12T → 48T HTD3 belt, 201 mm      J5  12T → 48T HTD3 belt, 246 mm      J6  20 mm NEMA 17 + EG17 10:1
//   NSK HR32907J 35×55×14 (J1, J2) · NSK HR32906J 30×47×12 (J3, J4, J5) · AXK3552 35×52 thrust (J1)
// Where each sits comes from the URDF: every pulley and bearing on its joint's axis, and the motor
// pulleys of J1 and J3 on the motor shafts in the model (108.5 and 112.7 mm from their axes; the belt
// lengths give 108 and 111). The J4 and J5 motors are not in the model: they sit the belt-length
// distance from their axis (52.7 and 76 mm), towards the middle of the housing that holds them.
// How far along an axis a belt runs is estimated from the housings.
//
// Usage: node scripts/arm-cad/build-parol6-mechanics.mjs
// Writes public/models/arm-cad/parol6-mechanics.glb and adds `mechanics` to parol6.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'public/models/arm-cad');
const TAU = Math.PI * 2;

// ---------- vectors ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sc = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => sc(v, 1 / (Math.hypot(...v) || 1));
/** A frame: origin O, axis A (local z), U (local x). */
const frame = (O, A, U) => {
  const a = norm(A);
  const u = norm(U);
  return { O, A: a, U: u, V: cross(a, u) };
};
const toWorld = (f, p) => add(f.O, add(add(sc(f.U, p[0]), sc(f.V, p[1])), sc(f.A, p[2])));
/** A frame inside another (both in the parent's local coordinates). */
const inFrame = (f, g) => ({ O: toWorld(f, g.O), U: sub0(toWorld(f, g.U), f.O), V: sub0(toWorld(f, g.V), f.O), A: sub0(toWorld(f, g.A), f.O) });
const sub0 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// ---------- primitives, built in a local frame (axis = z, mm) ----------
class Mesh {
  constructor() {
    this.tri = [];
  }
  quad(a, b, c, d) {
    this.tri.push(a, b, c, a, c, d);
  }
  /** Surface of revolution of a closed (r, z) profile. */
  revolve(profile, seg = 64) {
    for (let i = 0; i < seg; i++) {
      const t0 = (i / seg) * TAU;
      const t1 = ((i + 1) / seg) * TAU;
      for (let k = 0; k < profile.length; k++) {
        const [r0, z0] = profile[k];
        const [r1, z1] = profile[(k + 1) % profile.length];
        this.quad([r0 * Math.cos(t0), r0 * Math.sin(t0), z0], [r1 * Math.cos(t0), r1 * Math.sin(t0), z1], [r1 * Math.cos(t1), r1 * Math.sin(t1), z1], [r0 * Math.cos(t1), r0 * Math.sin(t1), z0]);
      }
    }
    return this;
  }
  ring(ri, ro, z0, z1, seg = 64) {
    return this.revolve([[ri, z0], [ro, z0], [ro, z1], [ri, z1]], seg);
  }
  cylinder(r, z0, z1, seg = 32) {
    return this.revolve([[0, z0], [r, z0], [r, z1], [0, z1]], seg);
  }
  /** A closed outline (list of [x, y]) with a round hole of radius `bore` (same number of points), extruded. */
  extrudeAround(outline, bore, z0, z1) {
    const n = outline.length;
    const hole = outline.map((_, i) => {
      const t = Math.atan2(outline[i][1], outline[i][0]);
      return [bore * Math.cos(t), bore * Math.sin(t)];
    });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b] = [outline[i], outline[j]];
      const [c, d] = [hole[i], hole[j]];
      this.quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]); // outer wall
      if (bore > 0) this.quad([c[0], c[1], z1], [d[0], d[1], z1], [d[0], d[1], z0], [c[0], c[1], z0]); // bore wall
      this.quad([c[0], c[1], z0], [d[0], d[1], z0], [b[0], b[1], z0], [a[0], a[1], z0]); // faces
      this.quad([a[0], a[1], z1], [b[0], b[1], z1], [d[0], d[1], z1], [c[0], c[1], z1]);
    }
    return this;
  }
  /** Another mesh placed by a frame inside this one. */
  put(f, m) {
    for (const p of m.tri) this.tri.push(toWorld(f, p));
    return this;
  }
}

// HTD 3M: 3 mm pitch; pitch diameter N·3/π, outside diameter 0.762 mm less; grooves 1.17 mm deep.
const pd = n => (n * 3) / Math.PI;
function pulley(n, { width, bore, flange = 0, hub = 0, hubR = 0 }) {
  const ro = pd(n) / 2 - 0.381;
  const per = 10;
  const outline = [];
  for (let i = 0; i < n * per; i++) {
    const t = (i / (n * per)) * TAU;
    const f = (i % per) / per; // position within one tooth pitch
    const groove = f < 0.55 ? Math.sin((f / 0.55) * Math.PI) : 0; // a round-bottomed groove
    outline.push([(ro - 1.17 * groove) * Math.cos(t), (ro - 1.17 * groove) * Math.sin(t)]);
  }
  const m = new Mesh().extrudeAround(outline, bore, -width / 2, width / 2);
  if (flange) {
    m.ring(bore, ro + flange, width / 2, width / 2 + 1);
    m.ring(bore, ro + flange, -width / 2 - 1, -width / 2);
  }
  if (hub) m.ring(bore, hubR, width / 2 + (flange ? 1 : 0), width / 2 + (flange ? 1 : 0) + hub, 40);
  return m;
}

/** An HTD 3M belt around two pulleys in the local xy plane: (0,0) with N1 teeth and (C,0) with N2. */
function belt(n1, n2, c, width = 6) {
  const r1 = pd(n1) / 2;
  const r2 = pd(n2) / 2;
  const beta = Math.acos((r1 - r2) / c); // tangent points, measured from the line of centres
  // the pitch line: round the back of pulley 1, along the top, round pulley 2, back along the bottom
  const segs = [
    { kind: 'arc', cx: 0, r: r1, a0: beta, a1: TAU - beta },
    { kind: 'line', p0: [r1 * Math.cos(-beta), r1 * Math.sin(-beta)], p1: [c + r2 * Math.cos(-beta), r2 * Math.sin(-beta)] },
    { kind: 'arc', cx: c, r: r2, a0: -beta, a1: beta },
    { kind: 'line', p0: [c + r2 * Math.cos(beta), r2 * Math.sin(beta)], p1: [r1 * Math.cos(beta), r1 * Math.sin(beta)] },
  ];
  const pts = [];
  for (const s of segs) {
    const len = s.kind === 'arc' ? s.r * (s.a1 - s.a0) : Math.hypot(s.p1[0] - s.p0[0], s.p1[1] - s.p0[1]);
    const steps = Math.max(2, Math.ceil(len / 0.5));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      if (s.kind === 'arc') {
        const a = s.a0 + (s.a1 - s.a0) * t;
        pts.push({ p: [s.cx + s.r * Math.cos(a), s.r * Math.sin(a)], n: [Math.cos(a), Math.sin(a)] });
      } else {
        const d = norm([s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], 0]);
        pts.push({ p: [s.p0[0] + (s.p1[0] - s.p0[0]) * t, s.p0[1] + (s.p1[1] - s.p0[1]) * t], n: [d[1], -d[0]] });
      }
    }
  }
  // arc length along the loop sets the teeth (3 mm pitch) on the inside
  let s = 0;
  const m = new Mesh();
  const ring = pts.map((q, i) => {
    if (i) s += Math.hypot(q.p[0] - pts[i - 1].p[0], q.p[1] - pts[i - 1].p[1]);
    const f = (s % 3) / 3;
    const tooth = f < 0.5 ? Math.sin((f / 0.5) * Math.PI) : 0;
    const back = [q.p[0] + q.n[0] * 0.9, q.p[1] + q.n[1] * 0.9];
    const front = [q.p[0] - q.n[0] * (0.35 + 1.1 * tooth), q.p[1] - q.n[1] * (0.35 + 1.1 * tooth)];
    return { back, front };
  });
  const w = width / 2;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    m.quad([a.back[0], a.back[1], -w], [b.back[0], b.back[1], -w], [b.back[0], b.back[1], w], [a.back[0], a.back[1], w]);
    m.quad([a.front[0], a.front[1], w], [b.front[0], b.front[1], w], [b.front[0], b.front[1], -w], [a.front[0], a.front[1], -w]);
    m.quad([a.back[0], a.back[1], w], [b.back[0], b.back[1], w], [b.front[0], b.front[1], w], [a.front[0], a.front[1], w]);
    m.quad([a.front[0], a.front[1], -w], [b.front[0], b.front[1], -w], [b.back[0], b.back[1], -w], [a.back[0], a.back[1], -w]);
  }
  return m;
}

/** Tapered roller bearing: cup, cone and rollers (steel). */
function taperedBearing(id, od, w) {
  const ri = id / 2;
  const ro = od / 2;
  const t = (ro - ri) * 0.28;
  const m = new Mesh();
  m.revolve([[ro - t, -w / 2], [ro, -w / 2], [ro, w / 2 - 1], [ro - t * 1.5, w / 2 - 1]]); // cup, tapered race
  m.revolve([[ri, -w / 2], [ri + t * 1.5, -w / 2], [ri + t, w / 2], [ri, w / 2]]); // cone
  const rm = (ri + ro) / 2;
  const rr = Math.max(0.8, (ro - ri - 2.4 * t) * 0.5);
  const count = Math.floor((TAU * rm) / (rr * 2.6));
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    m.put(frame([rm * Math.cos(a), rm * Math.sin(a), 0], [0, 0, 1], [1, 0, 0]), new Mesh().revolve([[0, -w * 0.36], [rr * 1.12, -w * 0.36], [rr * 0.88, w * 0.36], [0, w * 0.36]], 14));
  }
  return m;
}

/** Needle thrust bearing with its two washers. */
function thrustBearing(id, od) {
  const m = new Mesh().ring(id / 2, od / 2, -2, -1).ring(id / 2, od / 2, 1, 2);
  const rm = (id + od) / 4;
  const len = (od - id) / 2 - 2;
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * TAU;
    m.put(frame([(rm - len / 2) * Math.cos(a), (rm - len / 2) * Math.sin(a), 0], [Math.cos(a), Math.sin(a), 0], [0, 0, 1]), new Mesh().cylinder(0.95, 0, len, 10));
  }
  return m;
}

/** NEMA 17 stepper, shaft along +z from z = 0: black end caps, steel stack, aluminium boss, steel shaft. */
function nema17(length, shaft = 24, shaftD = 5) {
  const half = 21;
  const c = 4.5;
  const oct = [[half - c, -half], [half, -half + c], [half, half - c], [half - c, half], [-half + c, half], [-half, half - c], [-half, -half + c], [-half + c, -half]];
  const cap = Math.min(9, length * 0.3);
  const fan = pts => {
    const m = new Mesh();
    return { m, pts };
  };
  void fan;
  const block = (z0, z1, inset = 0) => {
    const o = oct.map(([x, y]) => [x * (1 - inset), y * (1 - inset)]);
    const m = new Mesh();
    for (let i = 0; i < o.length; i++) {
      const [a, b] = [o[i], o[(i + 1) % o.length]];
      m.quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
      m.tri.push([0, 0, z1], [a[0], a[1], z1], [b[0], b[1], z1]);
      m.tri.push([0, 0, z0], [b[0], b[1], z0], [a[0], a[1], z0]);
    }
    return m;
  };
  return {
    caps: new Mesh().put(frame([0, 0, 0], [0, 0, 1], [1, 0, 0]), block(-cap, 0)).put(frame([0, 0, 0], [0, 0, 1], [1, 0, 0]), block(-length, -length + cap)),
    stack: block(-length + cap, -cap, 0.012),
    boss: new Mesh().cylinder(11, 0, 2, 48),
    shaft: new Mesh().cylinder(shaftD / 2, 2, 2 + shaft, 24),
  };
}

/** EG17 planetary gearbox, output along +z from z = 0 at its motor flange. */
function gearbox(length = 34) {
  const flange = new Mesh();
  const sq = 21;
  const s = [[-sq, -sq], [sq, -sq], [sq, sq], [-sq, sq]];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [s[i], s[(i + 1) % 4]];
    flange.quad([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], 7], [a[0], a[1], 7]);
  }
  flange.tri.push([-sq, -sq, 0], [sq, sq, 0], [sq, -sq, 0], [-sq, -sq, 0], [-sq, sq, 0], [sq, sq, 0]);
  flange.tri.push([-sq, -sq, 7], [sq, -sq, 7], [sq, sq, 7], [-sq, -sq, 7], [sq, sq, 7], [-sq, sq, 7]);
  return {
    body: flange.revolve([[0, 7], [18, 7], [18, length - 4], [15, length], [0, length]], 64),
    shaft: new Mesh().cylinder(4, length, length + 10, 24).ring(9, 12, length, length + 2, 40),
  };
}

// ---------- the drivetrain (URDF coordinates: mm, z up) ----------
const items = [];
/** One object: world frame, mesh, finish, the CAD piece whose housing holds it, explode offset (m, z up). */
const item = (id, name, f, mesh, finish, host, joint, explode) => items.push({ id, name, f, mesh, finish, host, joint, explode });

// J1: base rotation. Axis z through the origin; motor shaft at (-32.5, 103.5), pulleys at z 71.
{
  const motor = [-32.5, 103.5];
  const u = [motor[0], motor[1], 0];
  const c = Math.hypot(...motor);
  const f = frame([0, 0, 71], [0, 0, 1], u);
  const ex = [0, 0, 0.06];
  item('j1-pulley-96', 'J1 96-tooth pulley (printed)', f, pulley(96, { width: 8, bore: 18 }), 'plastic', 'shoulder', 'J1', ex);
  item('j1-pulley-15', 'J1 15-tooth pulley', frame([motor[0], motor[1], 71], [0, 0, 1], u), pulley(15, { width: 7, bore: 2.5, flange: 1.6, hub: 6, hubR: 7 }), 'alu', 'shoulder', 'J1', ex);
  item('j1-belt', 'J1 belt HTD3 396, 6 mm', f, belt(96, 15, c), 'rubber', 'shoulder', 'J1', ex);
  item('j1-thrust', 'AXK3552 thrust bearing', frame([0, 0, 61], [0, 0, 1], [1, 0, 0]), thrustBearing(35, 52), 'steel', 'shoulder', 'J1', [0, 0, 0.058]);
  item('j1-bearing-a', 'NSK HR32907J bearing', frame([0, 0, 95], [0, 0, 1], [1, 0, 0]), taperedBearing(35, 55, 14), 'steel', 'shoulder', 'J1', [0, 0, 0.06]);
  item('j1-bearing-b', 'NSK HR32907J bearing', frame([0, 0, 125], [0, 0, 1], [1, 0, 0]), taperedBearing(35, 55, 14), 'steel', 'shoulder', 'J1', [0, 0, 0.055]);
}
// J2: shoulder. Gearbox drives the axis directly (it is in the model); two bearings on the axis.
for (const [k, y] of [['a', 45], ['b', 80]]) {
  item(`j2-bearing-${k}`, 'NSK HR32907J bearing', frame([23.4, y, 110.5], [0, 1, 0], [1, 0, 0]), taperedBearing(35, 55, 14), 'steel', 'upper', 'J2', [0, -0.06, 0.2]);
}
// J3: elbow. Gearbox shaft at (x 7, z 179.5) on the upper arm, 38T → 42T on the elbow axis, belt plane y 50.
{
  const f = frame([23.4, 50, 290.5], [0, 1, 0], [7 - 23.4, 0, 179.5 - 290.5]);
  const c = Math.hypot(7 - 23.4, 179.5 - 290.5);
  const ex = [0, -0.12, 0.33];
  item('j3-pulley-42', 'J3 42-tooth pulley (printed)', f, pulley(42, { width: 8, bore: 5, flange: 1.5 }), 'plastic', 'upper', 'J3', ex);
  item('j3-pulley-38', 'J3 38-tooth pulley (printed)', frame([7, 50, 179.5], [0, 1, 0], [23.4 - 7, 0, 290.5 - 179.5]), pulley(38, { width: 8, bore: 4, flange: 1.5, hub: 8, hubR: 10 }), 'plastic', 'upper', 'J3', ex);
  item('j3-belt', 'J3 belt HTD3 342, 6 mm', f, belt(42, 38, c), 'rubber', 'upper', 'J3', ex);
  for (const [k, y] of [['a', -12], ['b', 22]]) {
    item(`j3-bearing-${k}`, 'NSK HR32906J bearing', frame([23.4, y, 290.5], [0, 1, 0], [1, 0, 0]), taperedBearing(30, 47, 12), 'steel', 'elbow', 'J3', [0, -0.06, 0.39]);
  }
}
// J4 and J5: a 40 mm NEMA 17 (17HS16-2004S1) driving 12T → 48T, the belt-length distance from the axis.
const beltDrive = (j, host, axisO, A, towards, beltLen, planeAt, ex) => {
  // centre distance from the belt's length: L = 2C + π(D1 + D2)/2 + (D2 − D1)² / 4C
  const d1 = pd(12);
  const d2 = pd(48);
  let c = 50;
  for (let i = 0; i < 60; i++) c = (beltLen - (Math.PI * (d1 + d2)) / 2 - (d2 - d1) ** 2 / (4 * c)) / 2;
  const a = norm(A);
  // the direction in the plane of the belt towards the housing's middle
  const off = sub0(towards, axisO);
  const along = off[0] * a[0] + off[1] * a[1] + off[2] * a[2];
  const u = norm(sub0(off, sc(a, along)));
  const plane = add(axisO, sc(a, planeAt));
  const f = frame(plane, a, u);
  const motorAt = add(plane, sc(u, c));
  const mf = frame(motorAt, a, u);
  item(`${j.toLowerCase()}-pulley-48`, `${j} 48-tooth pulley (printed)`, f, pulley(48, { width: 8, bore: 6, flange: 1.5 }), 'plastic', host, j, ex);
  item(`${j.toLowerCase()}-pulley-12`, `${j} 12-tooth pulley`, mf, pulley(12, { width: 7, bore: 2.5, flange: 1.4, hub: 6, hubR: 6.5 }), 'alu', host, j, ex);
  item(`${j.toLowerCase()}-belt`, `${j} belt HTD3 ${beltLen}, 6 mm`, f, belt(48, 12, c), 'rubber', host, j, ex);
  // motor behind its pulley, shaft towards the belt
  const m = nema17(40, 22);
  const motorF = frame(add(motorAt, sc(a, -12)), a, u);
  item(`${j.toLowerCase()}-motor`, `${j} motor 17HS16-2004S1 (40 mm)`, motorF, m.caps, 'motor', host, j, ex);
  item(`${j.toLowerCase()}-motor-stack`, `${j} motor stator`, motorF, m.stack, 'alu', host, j, ex);
  item(`${j.toLowerCase()}-motor-shaft`, `${j} motor shaft`, motorF, new Mesh().put(frame([0, 0, 0], [0, 0, 1], [1, 0, 0]), m.boss).put(frame([0, 0, 0], [0, 0, 1], [1, 0, 0]), m.shaft), 'steel', host, j, ex);
  return c;
};
const c4 = beltDrive('J4', 'elbow', [23.4, 0, 334], [1, 0, 0], [41.1, 8.3, 305.0], 201, 17.6, [0, -0.12, 0.39]);
const c5 = beltDrive('J5', 'forearm', [200.4, 0, 334], [0, 1, 0], [144.7, 9.6, 344.8], 246, 46, [0.09, -0.14, 0.39]);
for (const [k, x] of [['a', 55], ['b', 85]]) {
  item(`j4-bearing-${k}`, 'NSK HR32906J bearing', frame([x, 0, 334], [1, 0, 0], [0, 1, 0]), taperedBearing(30, 47, 12), 'steel', 'forearm', 'J4', [0.09, -0.09, 0.39]);
}
item('j5-bearing', 'NSK HR32906J bearing', frame([200.4, -15, 334], [0, 1, 0], [1, 0, 0]), taperedBearing(30, 47, 12), 'steel', 'wrist', 'J5', [0.18, 0, 0.47]);
// J6: a 20 mm NEMA 17 (17HS08-1004S) and an EG17 10:1 gearbox on the wrist axis, output into the flange.
{
  const m = nema17(20, 0);
  const g = gearbox(34);
  const ex = [0.18, -0.1, 0.39];
  const mf = frame([192, 0, 334], [1, 0, 0], [0, 1, 0]);
  item('j6-motor', 'J6 motor 17HS08-1004S (20 mm)', mf, m.caps, 'motor', 'wrist', 'J6', ex);
  item('j6-motor-stack', 'J6 motor stator', mf, m.stack, 'alu', 'wrist', 'J6', ex);
  item('j6-gearbox', 'J6 gearbox EG17-G10 (10:1)', mf, g.body, 'motor', 'wrist', 'J6', ex);
  item('j6-gearbox-shaft', 'J6 gearbox output', mf, g.shaft, 'steel', 'wrist', 'J6', ex);
}

// ---------- GLB (y up: x, z, −y; metres) ----------
const views = [];
const accessors = [];
const meshes = [];
const nodes = [];
const materials = [];
const chunks = [];
let offset = 0;
const FINISH = {
  plastic: [0.86, 0.87, 0.89, 0],
  alu: [0.78, 0.8, 0.82, 1],
  steel: [0.6, 0.62, 0.64, 1],
  rubber: [0.08, 0.08, 0.08, 0],
  motor: [0.09, 0.09, 0.1, 0.4],
};
const matIndex = {};
for (const [k, [r, g, b, metal]] of Object.entries(FINISH)) {
  matIndex[k] = materials.length;
  materials.push({ name: k, pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: metal, roughnessFactor: 0.5 } });
}
let triangles = 0;
for (const it of items) {
  const pos = new Float32Array(it.mesh.tri.length * 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  it.mesh.tri.forEach((p, i) => {
    const w = toWorld(it.f, p);
    const v = [w[0] / 1000, w[2] / 1000, -w[1] / 1000];
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = v[k];
      min[k] = Math.min(min[k], v[k]);
      max[k] = Math.max(max[k], v[k]);
    }
  });
  triangles += it.mesh.tri.length / 3;
  const buf = Buffer.from(pos.buffer);
  views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target: 34962 });
  chunks.push(buf);
  offset += buf.length;
  accessors.push({ bufferView: views.length - 1, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
  meshes.push({ name: it.id, primitives: [{ attributes: { POSITION: accessors.length - 1 }, material: matIndex[it.finish] }] });
  const [ex, ey, ez] = it.explode;
  nodes.push({ name: it.id, mesh: meshes.length - 1, extras: { name: it.name, explode: [ex, ez, -ey], finish: it.finish, host: it.host, joint: it.joint } });
}
const json = {
  asset: { version: '2.0', generator: 'Trace arm-cad mechanics', copyright: 'Drivetrain of the PAROL6 (Source Robotics), modelled by Trace from its BOM' },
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
fs.writeFileSync(path.join(OUT, 'parol6-mechanics.glb'), Buffer.concat([header, ch(jsonBuf.length, 0x4e4f534a), jsonBuf, ch(bin.length, 0x004e4942), bin]));

const manifestFile = path.join(OUT, 'parol6.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
manifest.mechanics = {
  glbUrl: '/models/arm-cad/parol6-mechanics.glb',
  note: 'Belts, pulleys, bearings and the J4–J6 motors are modelled by Trace from the PAROL6 parts list at their real sizes, on the joint axes of the official model; how far along each axis they sit is estimated.',
  items: items.map(i => ({ id: i.id, name: i.name, host: i.host, joint: i.joint })),
};
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
console.log(`${items.length} objects, ${triangles} triangles, ${(bin.length / 1e6).toFixed(1)} MB; J4 centre distance ${c4.toFixed(1)} mm, J5 ${c5.toFixed(1)} mm`);
