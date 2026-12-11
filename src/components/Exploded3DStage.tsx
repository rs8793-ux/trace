import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { withBase } from '../base';
import { COPY } from '../copy';
import {
  getActiveParticleRoute,
  getDiagnoseSpec,
  isPartBypassed,
  type LabState,
} from '../lab/labModel';
import type { EvidenceKind, PlateSceneItem, Teardown, WorkPart, WorkRecord } from '../types';
import { instantiateGlb, instantiateTripoAsset, instantiateTripoLedWall } from './tripoLoader';

export type CameraPreset = 'iso' | 'front' | 'side' | 'top';

interface ProjectedPin {
  id: string;
  code: string;
  name: string;
  evidence: EvidenceKind;
  x: number;
  y: number;
  visible: boolean;
  occluded: boolean;
}

interface LayerSpec {
  partId: string;
  group: THREE.Group;
  baseZ: number;
  explodeZ: number;
  baseY?: number;
  explodeY?: number;
  /** Moves and highlights with its piece but carries no pin of its own (a belt or bearing inside it). */
  noPin?: boolean;
  /** Pieces of a published arm's CAD also pull apart sideways. */
  baseX?: number;
  explodeX?: number;
  anchorLocal: THREE.Vector3;
  meshes: THREE.Mesh[];
  materials: THREE.Material[];
}

function makeSubtleGrainTexture(baseHex: string, speckAlpha = 0.045, tileGrid = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 4200; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * 512;
    const py = Math.abs(y) * 512;
    const bright = i % 2 === 0;
    ctx.fillStyle = bright
      ? `rgba(255,255,255,${speckAlpha})`
      : `rgba(0,0,0,${speckAlpha})`;
    ctx.fillRect(px, py, 2, 2);
  }

  if (tileGrid) {
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.065)';
    ctx.lineWidth = 1.5;
    for (let k = 1; k < 4; k++) {
      const p = (512 * k) / 4;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeParticleCanvasTexture(labRef: React.RefObject<LabState | undefined>) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const pts = Array.from({ length: 460 }, (_, i) => ({
    angle: (i / 460) * Math.PI * 2,
    r: Math.random(),
    phase: Math.random() * Math.PI * 2,
    speed: 0.6 + Math.random() * 1.3,
    size: 1.2 + Math.random() * 2.1,
  }));

  let opticalEnergy = 1;

  const update = (t: number) => {
    const lab = labRef.current;
    const route = lab ? getActiveParticleRoute(lab) : 'depth';
    const action = lab?.visitorAction || 'wave';
    const pcbOff = lab ? isPartBypassed(lab, 'p5') : false;
    const ledOff = lab ? isPartBypassed(lab, 'p3') : false;
    const camOff = lab ? isPartBypassed(lab, 'p4') : false;

    const targetEnergy = route === 'optical_flow' ? (action === 'wave' ? 1 : 0.06) : 1;
    opticalEnergy += (targetEnergy - opticalEnergy) * 0.1;

    ctx.fillStyle = pcbOff || ledOff ? '#0f1014' : '#14151a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = pcbOff || ledOff ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.055)';
    for (let y = 6; y < canvas.height; y += 8) {
      for (let x = 6; x < canvas.width; x += 8) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    if (pcbOff || ledOff) {
      tex.needsUpdate = true;
      return;
    }

    const hasInput = route === 'video_loop' || !camOff;
    const present = route === 'video_loop' || action !== 'step_out';
    const waving = route === 'video_loop' || action === 'wave';
    const figAlpha = !hasInput || !present ? 0 : route === 'optical_flow' ? opticalEnergy : 1;

    const grad = ctx.createRadialGradient(256, 155, 16, 256, 165, 148);
    grad.addColorStop(0, `rgba(244, 238, 255, ${(0.34 * Math.max(0.15, figAlpha)).toFixed(2)})`);
    grad.addColorStop(0.55, `rgba(182, 168, 212, ${(0.14 * Math.max(0.15, figAlpha)).toFixed(2)})`);
    grad.addColorStop(1, 'rgba(20, 21, 26, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const p of pts) {
      if (figAlpha < 0.08) {
        const ix = ((p.phase * 140 + t * 14) % (canvas.width - 24)) + 12;
        const iy = ((p.r * 280 + Math.sin(t + p.phase) * 6) % (canvas.height - 24)) + 12;
        ctx.fillStyle = 'rgba(220, 214, 232, 0.16)';
        ctx.fillRect(ix, iy, 1.5, 1.5);
        continue;
      }

      let px = 256;
      let py = 160;
      const amp = waving ? 1 : 0.08;
      const driftX = Math.sin(t * p.speed + p.phase) * (route === 'optical_flow' && !waving ? 14 : 4.2 * amp);
      const driftY = Math.cos(t * p.speed * 0.8 + p.phase) * (route === 'optical_flow' && !waving ? 12 : 3.8 * amp);

      if (p.r < 0.16) {
        const a = p.angle * 3;
        const rad = 18 * Math.sqrt(p.r / 0.16);
        px = 256 + Math.cos(a) * rad;
        py = 86 + Math.sin(a) * rad * 1.15;
      } else if (p.r < 0.78) {
        const frac = (p.r - 0.16) / 0.62;
        const widthAtY = frac < 0.45 ? 36 + Math.sin(frac * 6) * 8 : 30 + (frac - 0.45) * 18;
        px = 256 + Math.sin(p.angle * 11 + p.phase) * widthAtY;
        py = 112 + frac * 165;
      } else {
        const frac = (p.r - 0.78) / 0.22;
        px = 286 + frac * 42 + Math.sin(t * 4.0) * frac * 14 * amp;
        py = 148 - frac * 54;
      }

      const alpha = Math.min(1, (0.38 + 0.58 * (0.5 + 0.5 * Math.sin(t * p.speed * 1.5 + p.phase))) * figAlpha);
      ctx.fillStyle =
        route === 'video_loop'
          ? `rgba(255, 224, 198, ${alpha.toFixed(2)})`
          : `rgba(248, 245, 255, ${alpha.toFixed(2)})`;
      ctx.fillRect(px + driftX, py + driftY, p.size, p.size);
    }

    tex.needsUpdate = true;
  };

  update(0);
  return { tex, update };
}

function makeFluidCanvasTexture(
  labRef: React.RefObject<LabState | undefined>,
  isOverturned: boolean,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  let loadedImg: HTMLImageElement | null = null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    loadedImg = img;
  };
  img.src = withBase('/media/work-moma-photo.png');

  const droplets = Array.from({ length: 84 }, (_, i) => ({
    x: 0.24 + (Math.sin(i * 19.3) * 0.5 + 0.5) * 0.52,
    y: 0.22 + (Math.cos(i * 7.1) * 0.5 + 0.5) * 0.54,
    r: 1.7 + (i % 4) * 0.9,
    phase: i * 0.7,
    isGold: i % 2 === 0,
  }));

  const update = (t: number) => {
    const lab = labRef.current;
    if (lab && isPartBypassed(lab, 'projector')) {
      ctx.fillStyle = '#18181d';
      ctx.fillRect(0, 0, 512, 512);
      tex.needsUpdate = true;
      return;
    }
    if (loadedImg) {
      // Strictly above visitor heads (y = 0.155 .. 0.525) — 100% pure unobstructed cobalt & cadmium fluid!
      const sx = loadedImg.naturalWidth * 0.155;
      const sy = loadedImg.naturalHeight * 0.155;
      const sw = loadedImg.naturalWidth * 0.66;
      const sh = loadedImg.naturalHeight * 0.37;
      ctx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, 512, 512);
    } else {
      ctx.fillStyle = '#0f86c9';
      ctx.fillRect(0, 0, 512, 512);
    }

    const gx = 256 + Math.sin(t * 0.55) * 100;
    const gy = 256 + Math.cos(t * 0.42) * 82;
    const sheen = ctx.createRadialGradient(gx, gy, 14, gx, gy, 220);
    sheen.addColorStop(0, 'rgba(255, 240, 170, 0.15)');
    sheen.addColorStop(0.5, 'rgba(38, 178, 240, 0.06)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 512);

    for (const d of droplets) {
      const dx = (d.x + Math.sin(t * 0.85 + d.phase) * 0.014) * 512;
      const dy = (d.y + Math.cos(t * 1.05 + d.phase) * 0.014) * 512;
      const alpha = 0.42 + 0.35 * Math.sin(t * 1.3 + d.phase);
      ctx.fillStyle = d.isGold
        ? `rgba(252, 218, 76, ${alpha.toFixed(2)})`
        : `rgba(54, 198, 250, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(dx, dy, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Falsification physics on hypothesized front ceiling projector (disappears once overturned to LED wall!)
    if (!isOverturned && lab) {
      if (lab.ambientLux === 'daylight') {
        ctx.fillStyle = 'rgba(250, 248, 242, 0.34)';
        ctx.fillRect(0, 0, 512, 512);
      }
      if (lab.visitorDistanceM < 1.3) {
        const proximity = Math.min(1, (1.3 - lab.visitorDistanceM) / 0.85);
        const shadowAlpha = 0.32 + proximity * 0.44;
        const sx = 355;
        const sy = 365;
        ctx.save();
        ctx.filter = 'blur(8px)';
        ctx.fillStyle = `rgba(18, 20, 26, ${shadowAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy - 92, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(sx, sy + 28, 48, 118, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    tex.needsUpdate = true;
  };

  update(0);
  return { tex, update };
}

function makeMeshScrimCanvasTexture(labRef: React.RefObject<LabState | undefined>) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const ribbons = Array.from({ length: 22 }, (_, i) => ({
    x: 0.18 + ((i * 37) % 64) / 100,
    y: 0.2 + ((i * 23) % 58) / 100,
    hue: i % 3 === 0 ? '#58c7eb' : i % 3 === 1 ? '#f29559' : '#ebd070',
    phase: i * 0.85,
    rad: 26 + (i % 5) * 14,
  }));

  const update = (t: number) => {
    const lab = labRef.current;
    const projOff = lab ? isPartBypassed(lab, 'projector') : false;
    const camOff = lab ? isPartBypassed(lab, 'depth') : false;
    const tx = lab?.scrimTransmittance ?? 0.55;
    const vel = lab?.meshVelocity ?? 'slow';

    ctx.fillStyle = '#3a3836';
    ctx.fillRect(0, 0, 512, 384);

    // Subtle theatrical mesh weave
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 0; y < 384; y += 6) ctx.fillRect(0, y, 512, 1);
    for (let x = 0; x < 512; x += 6) ctx.fillRect(x, 0, 1, 384);

    if (projOff) {
      tex.needsUpdate = true;
      return;
    }

    const speed = camOff ? 0.45 : vel === 'snap' ? 2.4 : vel === 'slow' ? 1.0 : 0.22;
    const bloom = camOff ? 0.65 : vel === 'snap' ? 1.4 : vel === 'slow' ? 0.92 : 0.55;
    const retention = 1.2 - tx * 0.65;

    for (const rb of ribbons) {
      const rx = rb.x * 512 + Math.sin(t * speed + rb.phase) * (24 * bloom);
      const ry = rb.y * 384 + Math.cos(t * speed * 0.8 + rb.phase) * (18 * bloom);
      const r = rb.rad * bloom * retention;
      const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, r);
      g.addColorStop(0, `${rb.hue}cc`);
      g.addColorStop(0.6, `${rb.hue}44`);
      g.addColorStop(1, `${rb.hue}00`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(rx, ry, r, 0, Math.PI * 2);
      ctx.fill();
    }

    tex.needsUpdate = true;
  };

  update(0);
  return { tex, update };
}

/** The explode setting at which a drawing-based work shows exactly the drawing (the app's default). */
const PLATE_EXPLODE = 0.76;

/** Up to `max` vertices of a loaded model, in the model group's frame. */
function samplePoints(group: THREE.Object3D, max: number): THREE.Vector3[] {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const meshes: THREE.Mesh[] = [];
  let total = 0;
  group.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry?.attributes.position) {
      meshes.push(m);
      total += m.geometry.attributes.position.count;
    }
  });
  const stride = Math.max(1, Math.ceil(total / max));
  const out: THREE.Vector3[] = [];
  const toGroup = new THREE.Matrix4();
  for (const m of meshes) {
    toGroup.multiplyMatrices(inv, m.matrixWorld);
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += stride) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toGroup));
  }
  return out;
}

/**
 * How far a sculpted object is turned about the vertical, in [-45°, 45°). Tripo keeps a cut-out's
 * turn from the drawing but leaves it upright, so the turn that makes its footprint box smallest
 * undoes it.
 */
function uprightTurn(pts: THREE.Vector3[]): number {
  let best = 0;
  let bestArea = Infinity;
  for (let d = -45; d < 45; d += 0.5) {
    const a = THREE.MathUtils.degToRad(d);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) {
      const x = p.x * c + p.z * sn;
      const z = -p.x * sn + p.z * c;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const area = (x1 - x0) * (z1 - z0);
    if (area < bestArea) {
      bestArea = area;
      best = a;
    }
  }
  return -best;
}

/**
 * How far the drawing looks down: the tilt at which the upright objects, seen from the drawing's
 * side, have the same height-to-width shape as their boxes on the drawing (a flat stage settles it).
 */
function drawingTilt(items: { pts: THREE.Vector3[]; ratio: number }[], yaw: number): number {
  const deg = THREE.MathUtils.degToRad;
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new THREE.Vector3();
  let best = deg(28);
  let bestErr = Infinity;
  for (let d = 10; d <= 50; d += 0.5) {
    const e = deg(d);
    up.set(-Math.sin(yaw) * Math.sin(e), Math.cos(e), -Math.cos(yaw) * Math.sin(e));
    let err = 0;
    for (const it of items) {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const p of it.pts) {
        const u = p.dot(right);
        const v = p.dot(up);
        if (u < u0) u0 = u;
        if (u > u1) u1 = u;
        if (v < v0) v0 = v;
        if (v > v1) v1 = v;
      }
      const diff = Math.log(Math.max(1e-4, v1 - v0) / Math.max(1e-4, u1 - u0)) - Math.log(it.ratio);
      err += diff * diff;
    }
    if (err < bestErr) {
      bestErr = err;
      best = e;
    }
  }
  return best;
}

/**
 * The turn Tripo gave a model to face it the way its picture does. `align_image` stores it as a
 * turn of the mesh node about the vertical (the mesh itself is square to its axes), so it is read
 * from there; a model whose node is not turned at all was left in Tripo's own pose.
 */
function storedTurn(group: THREE.Object3D, baseTurn: number): { turn: number; unturned: boolean } | null {
  let mesh: THREE.Mesh | null = null;
  group.traverse(o => {
    if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
  });
  if (!mesh) return null;
  group.updateMatrixWorld(true);
  const q = group.getWorldQuaternion(new THREE.Quaternion()).invert().multiply((mesh as THREE.Mesh).getWorldQuaternion(new THREE.Quaternion()));
  const a = 2 * Math.atan2(q.y, q.w);
  const node = a - baseTurn;
  return { turn: quarterTurn(a), unturned: Math.abs(Math.atan2(Math.sin(node), Math.cos(node))) < THREE.MathUtils.degToRad(0.5) };
}

/** A turn folded into [-45°, 45°): boxes look the same every quarter turn. */
function quarterTurn(a: number): number {
  const q = Math.PI / 2;
  return a - Math.round(a / q) * q;
}

/**
 * The one turn the drawing's objects share. Each model's own turn is only known up to a quarter
 * turn, so turns 90° apart agree; the turn most of them sit near wins, and a model Tripo left
 * unturned cannot drag the rest off it.
 */
function sharedTurn(turns: number[]): number {
  const deg = THREE.MathUtils.degToRad;
  let best = 0;
  let bestScore = -1;
  for (let d = -45; d < 45; d += 0.5) {
    const t = deg(d);
    let score = 0;
    for (const a of turns) score += Math.exp(-((quarterTurn(a - t) / deg(8)) ** 2));
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

const SILHOUETTE = 24;

/** Points as a filled SILHOUETTE² grid stretched to their own bounds, grown by `grow` cells. */
function silhouetteGrid(pts: ArrayLike<number>, grow: number): Uint8Array {
  const n = SILHOUETTE;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    u0 = Math.min(u0, pts[i]);
    u1 = Math.max(u1, pts[i]);
    v0 = Math.min(v0, pts[i + 1]);
    v1 = Math.max(v1, pts[i + 1]);
  }
  let grid = new Uint8Array(n * n);
  const su = (n - 1) / Math.max(1e-6, u1 - u0);
  const sv = (n - 1) / Math.max(1e-6, v1 - v0);
  for (let i = 0; i < pts.length; i += 2) {
    grid[Math.round((pts[i + 1] - v0) * sv) * n + Math.round((pts[i] - u0) * su)] = 1;
  }
  for (let g = 0; g < grow; g++) {
    const next = grid.slice();
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!grid[y * n + x]) continue;
        if (x > 0) next[y * n + x - 1] = 1;
        if (x < n - 1) next[y * n + x + 1] = 1;
        if (y > 0) next[(y - 1) * n + x] = 1;
        if (y < n - 1) next[(y + 1) * n + x] = 1;
      }
    }
    grid = next;
  }
  return grid;
}

function silhouetteMatch(a: Uint8Array, b: Uint8Array): number {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && b[i]) both++;
    if (a[i] || b[i]) either++;
  }
  return either ? both / either : 0;
}

/** The outline of a cut-out picture (anything darker than its white ground), as a silhouette grid. */
function pictureSilhouette(url: string): Promise<Uint8Array | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const n = 128;
      const canvas = document.createElement('canvas');
      canvas.width = n;
      canvas.height = n;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, n, n);
      ctx.drawImage(img, 0, 0, n, n);
      const px = ctx.getImageData(0, 0, n, n).data;
      const pts: number[] = [];
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const i = (y * n + x) * 4;
          if (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 244) pts.push(x, n - 1 - y);
        }
      }
      resolve(pts.length > 60 ? silhouetteGrid(pts, 1) : null);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function buildScaleBaseline(width: number, zPos: number): THREE.Group {
  const grp = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color: 0xa3a3a3, transparent: true, opacity: 0.45 });
  const mainGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-width / 2, 0.008, zPos),
    new THREE.Vector3(width / 2, 0.008, zPos),
  ]);
  grp.add(new THREE.Line(mainGeo, mat));

  const ticks = 6;
  for (let i = 0; i <= ticks; i++) {
    const tx = -width / 2 + (width * i) / ticks;
    const len = i === 0 || i === ticks ? 0.14 : 0.07;
    const tGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(tx, 0.008, zPos - len / 2),
      new THREE.Vector3(tx, 0.008, zPos + len / 2),
    ]);
    grp.add(new THREE.Line(tGeo, mat));
  }
  return grp;
}

export function Exploded3DStage({
  work,
  explode,
  preset,
  isolate = false,
  activePartId,
  hoveredPartId,
  lab,
  darkTheme = false,
  accentColor = '#0070f3',
  useOwnParts = true,
  teardown,
  teardownHeightM,
  onSelectPart,
  onHoverPart,
}: {
  work: WorkRecord;
  /** One component taken apart: its pieces are shown instead of the installation. */
  teardown?: Teardown;
  /** The component's real height, so the assembled pieces stand at its size. */
  teardownHeightM?: number;
  /** Assemble the installation's own sculpted parts (when any are imported) instead of the reference assembly. */
  useOwnParts?: boolean;
  explode: number;
  preset: CameraPreset;
  isolate?: boolean;
  activePartId: string | null;
  hoveredPartId: string | null;
  lab?: LabState;
  darkTheme?: boolean;
  accentColor?: string;
  onSelectPart: (partId: string) => void;
  onHoverPart: (partId: string | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const explodeTargetRef = useRef(explode);
  const activePartRef = useRef<string | null>(hoveredPartId || activePartId);
  const presetTargetRef = useRef<CameraPreset>(preset);
  const isolateRef = useRef<boolean>(isolate);
  const labRef = useRef<LabState | undefined>(lab);
  const partsRef = useRef<WorkPart[]>(work.parts);
  const [pins, setPins] = useState<ProjectedPin[]>([]);
  const [narrowStage, setNarrowStage] = useState(false);
  const [assetsLoading, setAssetsLoading] = useState(true);

  const momaOverturned = Boolean(
    work.model3dId === 'moma-unsupervised' &&
      work.parts.find(p => p.id === 'projector')?.verdict === 'refuted',
  );
  // A work read from an upload (it has its own curriculum) always shows its own parts, drawn
  // as outlines and pictures until Tripo finishes them; the samples switch once a part is ready.
  const ownParts =
    work.customModel &&
    (work.curriculum || (useOwnParts && work.customModel.parts.some(p => p.status === 'ready' && p.glbUrl)))
      ? work.customModel.parts
      : [];
  // A work whose parts were cut out of its exploded drawing is rebuilt from Claude's reading of it
  const plateScene =
    ownParts.length && work.customModel?.fromPlate && work.customModel.scene?.status === 'ready' && work.plateUrl
      ? work.customModel.scene
      : null;
  const ownPartsKey =
    ownParts.map(p => `${p.partId}:${p.imageUrl || ''}:${p.glbUrl || ''}`).join('|') +
    (plateScene ? `|scene:${plateScene.items?.length || 0}:${(work.plateSize || []).join('x')}` : '');
  const teardownPieces = teardown?.status === 'ready' ? teardown.parts : [];
  const teardownKey = teardownPieces
    .map(p => `${p.id}:${teardown?.models?.[p.id]?.imageUrl || ''}:${teardown?.models?.[p.id]?.glbUrl || ''}`)
    .join('|') + (teardown?.cad && teardown.view3d === 'cad' ? `|cad:${teardown.cad.glbUrl}` : '');

  explodeTargetRef.current = explode;
  activePartRef.current = activePartId;
  presetTargetRef.current = preset;
  isolateRef.current = isolate;
  labRef.current = lab;
  partsRef.current = work.parts;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let disposed = false;
    setAssetsLoading(true);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(darkTheme ? 0x0a0a0a : 0xfafafa);

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 540;

    const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);
    camera.position.set(6.25, 3.6, 7.05);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // True PBR studio IBL via Three.js RoomEnvironment (brings Tripo metals & optics alive!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.8;
    controls.maxDistance = 12.5;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 1.32, 0);

    // Museum studio softbox lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xe5e5e5, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.32);
    keyLight.position.set(5.4, 9.2, 6.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.radius = 4;
    keyLight.shadow.bias = -0.00035;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xeef3fa, 0.55);
    fillLight.position.set(-5.8, 4.4, -4.5);
    scene.add(fillLight);

    const layers: LayerSpec[] = [];
    const clickableMeshes: { mesh: THREE.Mesh; partId: string }[] = [];
    const animUpdates: ((t: number) => void)[] = [];
    let fovCone: THREE.Mesh | null = null;
    let meshSpillMat: THREE.MeshBasicMaterial | null = null;
    let meshScrimMat: THREE.MeshStandardMaterial | null = null;
    let meshProjConeMat: THREE.MeshBasicMaterial | null = null;
    let primaryVisitor: THREE.Group | null = null;
    const guideLines: {
      line: THREE.Line;
      pA: THREE.Vector3;
      pB: THREE.Vector3;
      layerA: LayerSpec;
      layerB: LayerSpec;
    }[] = [];

    const registerLayer = (
      partId: string,
      baseZ: number,
      explodeZ: number,
      anchorLocal: THREE.Vector3,
      baseY = 0,
      explodeY = 0,
    ) => {
      const group = new THREE.Group();
      group.position.set(0, baseY, baseZ);
      scene.add(group);
      const spec: LayerSpec = {
        partId,
        group,
        baseZ,
        explodeZ,
        baseY,
        explodeY,
        anchorLocal,
        meshes: [],
        materials: [],
      };
      layers.push(spec);
      return spec;
    };

    const trackLayerMeshes = (layer: LayerSpec, meshes: THREE.Mesh[], clickable = true) => {
      const seenMats = new Set<THREE.Material>(layer.materials);
      for (const m of meshes) {
        m.castShadow = true;
        m.receiveShadow = true;
        layer.meshes.push(m);
        if (clickable) clickableMeshes.push({ mesh: m, partId: layer.partId });
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !seenMats.has(mat)) {
            seenMats.add(mat);
            layer.materials.push(mat);
          }
        }
      }
    };

    const addMesh = (layer: LayerSpec, mesh: THREE.Mesh) => {
      layer.group.add(mesh);
      trackLayerMeshes(layer, [mesh]);
    };

    const terrazzoTex = makeSubtleGrainTexture('#e6e6e6', 0.04, true);
    const plasterTex = makeSubtleGrainTexture('#e2e2e2', 0.032, false);
    const modelId: string = teardownPieces.length
      ? 'teardown'
      : ownParts.length && plateScene
        ? 'plate-scene'
        : ownParts.length
          ? 'own-parts'
          : work.model3dId || 'particle-mirror';

    const loadPromises: Promise<void>[] = [];

    // Own-parts framing: the scale visitor and how far the camera pulls back (set once parts load)
    let ownVisitor: THREE.Object3D | null = null;
    let ownFloor: THREE.Mesh | null = null;
    let ownRoomPartId: string | undefined;
    let viewScale = 1;
    const viewShift = new THREE.Vector3();

    // Teardown framing: the column's height when fully pulled apart
    let teardownSpan = 0;

    // Drawing-based works: placed once every object has loaded
    let layoutPlateScene: (() => void) | null = null;

    if (modelId === 'teardown' && teardown?.cad && teardown.view3d === 'cad') {
      // === A PUBLISHED ARM'S OWN CAD: every piece is the maker's geometry, assembled where the
      // model puts it; Explode pulls each one out along its own direction (stored in the GLB).
      const cad = teardown.cad;
      const k = THREE.MathUtils.clamp(teardownHeightM || 2, 1.4, 2.4) / Math.max(0.2, cad.heightM || 0.42);
      // CAD piece → the first teardown piece that names it (that piece's pin, selection and isolate)
      const owner = new Map<string, string>();
      for (const piece of teardownPieces) {
        const id = cad.pieces[piece.id];
        if (id && !owner.has(id)) owner.set(id, piece.id);
      }
      // Studio light with real shading: less flat fill, a stronger key, so printed housings read as solid plastic
      hemi.intensity = 0.22;
      hemi.groundColor.set(0x8c8c8c);
      keyLight.intensity = 1.25;
      fillLight.intensity = 0.22;
      const cadFinish = {
        // 3D-printed PETG: warm off-white, satin, a faint sheen on the layers
        plastic: new THREE.MeshPhysicalMaterial({
          // darker than it looks: the stage's room light is bright, and a true white burns out to paper
          color: 0x8a8984,
          roughness: 0.5,
          metalness: 0,
          clearcoat: 0.12,
          clearcoatRoughness: 0.5,
          envMapIntensity: 0.35,
          side: THREE.DoubleSide,
        }),
        // NEMA 17 stepper cans and gearboxes: black powder-coat over steel
        motor: new THREE.MeshPhysicalMaterial({
          color: 0x1a1a1c,
          roughness: 0.42,
          metalness: 0.45,
          clearcoat: 0.3,
          clearcoatRoughness: 0.35,
          envMapIntensity: 1.1,
          side: THREE.DoubleSide,
        }),
        // Machined aluminium flange
        metal: new THREE.MeshStandardMaterial({
          color: 0xcfd2d6,
          roughness: 0.26,
          metalness: 1,
          envMapIntensity: 1.2,
          side: THREE.DoubleSide,
        }),
        // Bought aluminium pulleys and motor stators: bead-blasted aluminium
        alu: new THREE.MeshStandardMaterial({ color: 0xbfc3c8, roughness: 0.38, metalness: 1, envMapIntensity: 1, side: THREE.DoubleSide }),
        // Bearing races, shafts: polished steel
        steel: new THREE.MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.2, metalness: 1, envMapIntensity: 1.25, side: THREE.DoubleSide }),
        // Timing belts: black neoprene
        rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.82, metalness: 0, envMapIntensity: 0.4, side: THREE.DoubleSide }),
      };
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.07, 1.8),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, roughness: 0.9, metalness: 0.0 }),
      );
      floorMesh.position.set(0, -0.035, 0);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);
      loadPromises.push(
        Promise.all([
          new GLTFLoader().loadAsync(withBase(cad.glbUrl)),
          // the drivetrain inside the housings (belts, pulleys, bearings, wrist motors), when there is one
          cad.mechanics ? new GLTFLoader().loadAsync(withBase(cad.mechanics.glbUrl)).catch(() => null) : Promise.resolve(null),
        ]).then(([gltf, mech]) => {
          if (disposed) return;
          const nodes = [...gltf.scene.children, ...(mech?.scene.children || [])].filter(o => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
          // centre the pulled-apart arm on the plinth
          const spread = new THREE.Box3();
          for (const m of nodes) {
            const e = (m.userData.explode as number[] | undefined) || [0, 0, 0];
            const b = new THREE.Box3().setFromObject(m);
            spread.union(b.clone().translate(new THREE.Vector3(e[0], e[1], e[2])));
          }
          const shiftX = -((spread.min.x + spread.max.x) / 2) * k;
          const shiftZ = -((spread.min.z + spread.max.z) / 2) * k;
          floorMesh.position.x = 0;
          for (const mesh of nodes) {
            const e = (mesh.userData.explode as number[] | undefined) || [0, 0, 0];
            // a drivetrain part belongs to the housing that holds it
            const hostId = (mesh.userData.host as string | undefined) || mesh.name;
            const partId = owner.get(hostId) || `cad:${hostId}`;
            const box = new THREE.Box3().setFromObject(mesh);
            const centre = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
            const layer = registerLayer(partId, shiftZ, shiftZ + e[2] * k, centre, 0, e[1] * k);
            layer.noPin = Boolean(mesh.userData.host);
            layer.baseX = shiftX;
            layer.explodeX = shiftX + e[0] * k;
            layer.group.position.x = shiftX;
            mesh.scale.setScalar(k);
            // CAD meshes carry no normals: crease them so flat faces stay crisp and fillets stay smooth
            mesh.geometry = toCreasedNormals(mesh.geometry, THREE.MathUtils.degToRad(32));
            // Real finishes: the CAD colour says what the piece is (printed plastic, black motor, machined metal)
            const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
            const named = mesh.userData.finish as keyof typeof cadFinish | undefined;
            const finish =
              named && cadFinish[named]
                ? cadFinish[named]
                : src.metalness > 0.3
                  ? cadFinish.metal
                  : src.color.r < 0.3
                    ? cadFinish.motor
                    : cadFinish.plastic;
            mesh.material = finish.clone();
            src.dispose();
            layer.group.add(mesh);
            trackLayerMeshes(layer, [mesh], owner.has(hostId));
            teardownSpan = Math.max(teardownSpan, (box.max.y + e[1]) * k);
          }
        }),
      );
    } else if (modelId === 'teardown' && teardown) {
      // === ONE COMPONENT TAKEN APART: its pieces stacked from base to tip at the component's real
      // height, pulled apart along that axis by the Explode slider. Sizes come from where each piece
      // sits on the teardown drawing, so pieces keep their proportions to each other.
      const [pw, ph] = teardown.plateSize || [1024, 1536];
      const dims = teardownPieces.map(p => {
        const b = p.anchor.box;
        return { w: Math.max(0.03, b.x1 - b.x0) * pw, h: Math.max(0.02, b.y1 - b.y0) * ph };
      });
      const assembledH = THREE.MathUtils.clamp(teardownHeightM || 2, 1.2, 2.6);
      const unit = assembledH / dims.reduce((sum, d) => sum + d.h, 0);
      const gap = 0.16;
      teardownSpan = assembledH + (teardownPieces.length - 1) * gap;

      // A plinth just wider than the widest piece
      const slab = Math.max(0.9, Math.min(1.6, Math.max(...dims.map(d => d.w)) * unit) + 0.7);
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(slab, 0.07, slab),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, roughness: 0.9, metalness: 0.0 }),
      );
      floorMesh.position.set(0, -0.035, 0);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);

      const texLoader = new THREE.TextureLoader();
      let stackY = 0;
      teardownPieces.forEach((piece, i) => {
        const w = Math.min(1.6, Math.max(0.08, dims[i].w * unit));
        const h = Math.min(1.4, Math.max(0.05, dims[i].h * unit));
        const restY = stackY;
        stackY += h;
        const layer = registerLayer(piece.id, 0, 0, new THREE.Vector3(w * 0.3, h * 0.6, w * 0.3), restY, restY + i * gap);
        const model = teardown.models?.[piece.id];

        if (model?.status !== 'ready' || !model.glbUrl) {
          // Not sculpted yet: a dashed outline at the piece's size, holding its picture once drawn
          const blockGeo = new THREE.BoxGeometry(w, h, w * 0.6);
          const fill = new THREE.Mesh(
            blockGeo,
            new THREE.MeshBasicMaterial({ color: 0x737373, transparent: true, opacity: 0.05, depthWrite: false }),
          );
          fill.position.set(0, h / 2, 0);
          layer.group.add(fill);
          clickableMeshes.push({ mesh: fill, partId: piece.id });
          const outline = new THREE.LineSegments(
            new THREE.EdgesGeometry(blockGeo),
            new THREE.LineDashedMaterial({ color: 0x8f8f8f, dashSize: 0.05, gapSize: 0.04 }),
          );
          outline.computeLineDistances();
          outline.position.copy(fill.position);
          layer.group.add(outline);
          if (model?.imageUrl) {
            const side = Math.min(w, h) * 0.96;
            const card = new THREE.Mesh(
              new THREE.PlaneGeometry(side, side),
              new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }),
            );
            card.position.set(0, h / 2, w * 0.3 + 0.01);
            layer.group.add(card);
            texLoader.load(withBase(model.imageUrl), tex => {
              if (disposed) {
                tex.dispose();
                return;
              }
              tex.colorSpace = THREE.SRGBColorSpace;
              const mat = card.material as THREE.MeshBasicMaterial;
              mat.map = tex;
              mat.needsUpdate = true;
            });
          }
          return;
        }

        loadPromises.push(
          instantiateGlb(withBase(model.glbUrl), {
            fitWithin: [w, h, w],
            groundY: true,
            minRoughness: 0.3,
            envMapIntensity: 0.85,
            uniqueMaterials: true,
          }).then(({ group, meshes }) => {
            if (disposed) return;
            layer.group.add(group);
            trackLayerMeshes(layer, meshes);
            const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
            layer.anchorLocal.set(size.x * 0.3, size.y * 0.6, size.z * 0.4);
          }),
        );
      });
    } else if (modelId === 'plate-scene' && plateScene?.items?.length) {
      // === THE EXPLODED DRAWING REBUILT IN 3D ===
      // Every object was cut out of the drawing and sculpted from the drawing's viewpoint, so one
      // turn by the drawing's camera stands them all upright. Claude's reading of the dashed lines
      // says what each object sits on; from where its lines land the stage works out how far back
      // it stands, puts it exactly where the drawing shows it, and Explode slides it down its
      // dashed lines into place.
      const [PW, PH] = work.plateSize || [1024, 1536];
      const partById = new Map(ownParts.map(p => [p.partId, p]));
      type SceneNode = {
        item: PlateSceneItem;
        layer: LayerSpec;
        holder: THREE.Group;
        imageUrl?: string;
        points: THREE.Vector3[];
        /** The cut-out picture's outline, to tell a model's quarter turns apart */
        outline: Uint8Array | null;
        /** The turn that sets this model on the drawing's grid */
        turn: THREE.Quaternion;
        /** Tripo's own turn for it, if it stored one */
        stored: { turn: number; unturned: boolean } | null;
        /** The loaded model, and the box of its points in their own frame */
        model: THREE.Object3D | null;
        ownBox: THREE.Box3;
        /** Points of its base, as (across, towards the viewer) from its base centre */
        foot: [number, number][];
        ready: boolean;
        size: THREE.Vector3;
        cu: number;
        cv: number;
      };
      const nodes: SceneNode[] = [];
      // A component Claude did not find on the drawing still stands where its 2D label box is
      const sceneItems: PlateSceneItem[] = [...plateScene.items];
      for (const part of ownParts) {
        const wp = work.parts.find(p => p.id === part.partId);
        if (part.extra || !wp?.anchor.box || sceneItems.some(i => i.id === part.partId)) continue;
        const b = wp.anchor.box;
        sceneItems.push({ id: part.partId, name: part.name, box: b, on: null, seat: 'floor', land: { x: (b.x0 + b.x1) / 2, y: b.y1 } });
      }
      for (const item of sceneItems) {
        const part = partById.get(item.id);
        const layer = registerLayer(item.id, 0, 0, new THREE.Vector3(), 0, 0);
        layer.group.visible = false;
        const holder = new THREE.Group();
        layer.group.add(holder);
        const node: SceneNode = {
          item,
          layer,
          holder,
          imageUrl: part?.imageUrl,
          points: [],
          outline: null,
          turn: new THREE.Quaternion(),
          stored: null,
          model: null,
          ownBox: new THREE.Box3(),
          foot: [],
          ready: false,
          size: new THREE.Vector3(),
          cu: 0,
          cv: 0,
        };
        nodes.push(node);
        if (part?.status === 'ready' && part.glbUrl) {
          loadPromises.push(
            instantiateGlb(withBase(part.glbUrl), {
              // Tripo exports face +X; this puts the drawing's view on +Z
              rotation: [0, -Math.PI / 2, 0],
              minRoughness: 0.6,
              envMapIntensity: 0.45,
              uniqueMaterials: true,
            }).then(({ group, meshes }) => {
              if (disposed) return;
              holder.add(group);
              // A stage or cabinet the drawing adds is not a report part: it fades, but is not clickable
              trackLayerMeshes(layer, meshes, !item.extra);
              node.points = samplePoints(group, 1500);
              node.stored = storedTurn(group, -Math.PI / 2);
              node.model = group;
              node.ownBox.setFromPoints(node.points);
              node.ready = node.points.length > 20;
            }),
          );
          if (part.imageUrl) {
            loadPromises.push(
              pictureSilhouette(withBase(part.imageUrl)).then(outline => {
                node.outline = outline;
              }),
            );
          }
        }
      }

      let sceneVisitor: THREE.Group | null = null;
      if (plateScene.person) {
        loadPromises.push(
          instantiateTripoAsset('visitor-moma', {
            height: 1.68,
            rotation: [0, Math.PI / 2, 0],
            groundY: true,
            minRoughness: 0.82,
            envMapIntensity: 0.34,
            uniqueMaterials: true,
          }).then(({ group }) => {
            if (disposed) return;
            group.visible = false;
            scene.add(group);
            sceneVisitor = group;
          }),
        );
      }

      // A soft contact shadow is the only ground: the drawing has none
      const shadowCatcher = new THREE.Mesh(
        new THREE.PlaneGeometry(80, 80),
        new THREE.ShadowMaterial({ opacity: darkTheme ? 0.25 : 0.07 }),
      );
      shadowCatcher.rotation.x = -Math.PI / 2;
      shadowCatcher.receiveShadow = true;
      scene.add(shadowCatcher);

      layoutPlateScene = () => {
        const deg = THREE.MathUtils.degToRad;
        // Every object keeps the turn it has in the drawing; turning them all back by the typical
        // turn lines the stage, cabinet and wall up with the axes, and the camera takes that turn.
        const pxW = (b: { x0: number; x1: number }) => Math.max(1, (b.x1 - b.x0) * PW);
        const pxH = (b: { y0: number; y1: number }) => Math.max(1, (b.y1 - b.y0) * PH);
        const solid = nodes.filter(n => n.ready);
        const Y = new THREE.Vector3(0, 1, 0);
        const own = new Map(solid.map(n => [n, n.stored ? n.stored.turn : uprightTurn(n.points)]));
        const voters = solid.filter(n => !n.stored?.unturned);
        const typicalTurn = voters.length ? sharedTurn(voters.map(n => own.get(n)!)) : deg(20);
        const yaw = -typicalTurn;
        // Each model is set square on the shared grid, keeping the face Tripo turned towards the
        // drawing. A model whose own turn is far off the grid (Tripo sometimes leaves a flat stage
        // unturned) does not say which face is its front.
        const offGrid = new Set<SceneNode>();
        const snapped = new Map<SceneNode, number>();
        for (const n of solid) {
          const off = quarterTurn(own.get(n)! - typicalTurn);
          if (n.stored?.unturned || Math.abs(off) > deg(15)) offGrid.add(n);
          snapped.set(n, -(typicalTurn + off));
        }
        const fitted = solid.filter(n => !offGrid.has(n));
        const tilt = solid.length
          ? drawingTilt(
              (fitted.length ? fitted : solid).map(n => ({
                pts: n.points.map(p => p.clone().applyAxisAngle(Y, snapped.get(n)!)),
                ratio: pxH(n.item.box) / pxW(n.item.box),
              })),
              yaw,
            )
          : deg(28);
        // Choose each model's turn by how well its outline, seen from the drawing's view, matches
        // its cut-out picture and drawn box: its four quarter turns on the grid, and, for a model
        // Tripo did turn (an arm swung on its base sits off the grid), Tripo's own turn exactly.
        // Tripo's choice wins a near tie.
        {
          const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
          const u = new THREE.Vector3(-Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), -Math.cos(yaw) * Math.sin(tilt));
          const q = new THREE.Vector3();
          for (const n of solid) {
            const base = snapped.get(n)!;
            const turned = !!n.stored && !n.stored.unturned;
            const options = [0, 1, 2, 3].map(k => ({ a: base + (k * Math.PI) / 2, bonus: k === 0 && !offGrid.has(n) ? 0.08 : 0 }));
            if (turned && offGrid.has(n)) options.unshift({ a: yaw, bonus: 0.08 });
            let pick = options[0].a;
            if (n.outline) {
              const ratio = pxH(n.item.box) / pxW(n.item.box);
              let bestScore = -Infinity;
              for (const o of options) {
                const flat: number[] = [];
                let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
                for (const p of n.points) {
                  q.copy(p).applyAxisAngle(Y, o.a);
                  const pu = q.dot(r);
                  const pv = q.dot(u);
                  flat.push(pu, pv);
                  u0 = Math.min(u0, pu);
                  u1 = Math.max(u1, pu);
                  v0 = Math.min(v0, pv);
                  v1 = Math.max(v1, pv);
                }
                const shape = Math.abs(Math.log(Math.max(1e-4, v1 - v0) / Math.max(1e-4, u1 - u0) / ratio));
                const score = silhouetteMatch(silhouetteGrid(flat, 1), n.outline) - 0.3 * shape + o.bonus;
                if (score > bestScore) {
                  bestScore = score;
                  pick = o.a;
                }
              }
            }
            n.turn.setFromAxisAngle(Y, pick);
          }
        }
        container.dataset.drawingView = `${Math.round(THREE.MathUtils.radToDeg(yaw))},${Math.round(THREE.MathUtils.radToDeg(tilt))}`;
        container.dataset.drawingTurns = solid
          .map(n => `${n.item.id}:${Math.round(THREE.MathUtils.radToDeg(own.get(n)!))}>${Math.round(THREE.MathUtils.radToDeg(2 * Math.atan2(n.turn.y, n.turn.w)))}${offGrid.has(n) ? '*' : ''}`)
          .join(' ');
        const sinA = Math.sin(yaw);
        const cosA = Math.cos(yaw);
        const sinE = Math.sin(tilt);
        const cosE = Math.cos(tilt);
        const facing = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, yaw, 0, 'YXZ'));
        const right = new THREE.Vector3(cosA, 0, -sinA);
        const up = new THREE.Vector3(-sinA * sinE, cosE, -cosA * sinE);
        const toward = new THREE.Vector3(sinA * cosE, sinE, cosA * cosE);

        // Metres per drawing pixel, from the scale figure (or the tallest component)
        const person = plateScene.person;
        let k = person && pxH(person) > 24 ? (1.7 * cosE + 0.28 * sinE) / pxH(person) : 0;
        if (!k) {
          const tall = ownParts.filter(p => !p.extra).sort((a, b) => b.heightM - a.heightM)[0];
          const item = tall && plateScene.items!.find(i => i.id === tall.partId);
          k = item ? (tall.heightM * cosE) / pxH(item.box) : 6 / PH;
        }
        k = THREE.MathUtils.clamp(k, 1 / PH, 30 / PH);
        const toU = (u: number) => (u - 0.5) * PW * k;
        const toV = (v: number) => (0.5 - v) * PH * k;

        // Turn, size and ground each object; note where its drawing's centre sits from its base
        const v = new THREE.Vector3();
        for (const n of nodes) {
          const tw = pxW(n.item.box) * k;
          const th = pxH(n.item.box) * k;
          if (n.ready) {
            const pts = n.points.map(p => p.clone().applyQuaternion(n.turn));
            let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
            for (const p of pts) {
              const pu = p.dot(right);
              const pv = p.dot(up);
              u0 = Math.min(u0, pu);
              u1 = Math.max(u1, pu);
              v0 = Math.min(v0, pv);
              v1 = Math.max(v1, pv);
            }
            const sc = Math.min(tw / Math.max(1e-4, u1 - u0), th / Math.max(1e-4, v1 - v0));
            const box = new THREE.Box3();
            for (const p of pts) box.expandByPoint(v.copy(p).multiplyScalar(sc));
            const c = box.getCenter(new THREE.Vector3());
            n.holder.quaternion.copy(n.turn);
            n.holder.scale.setScalar(sc);
            n.holder.position.set(-c.x, -box.min.y, -c.z);
            box.getSize(n.size);
            n.foot = [];
            for (const p of pts) {
              v.copy(p).multiplyScalar(sc).add(n.holder.position);
              if (v.y <= n.size.y * 0.15) n.foot.push([v.dot(right), v.x * sinA + v.z * cosA]);
            }
            // Where the drawn object's centre falls, on screen, from the object's base centre
            n.cu = ((u0 + u1) / 2) * sc + n.holder.position.dot(right);
            n.cv = ((v0 + v1) / 2) * sc + n.holder.position.dot(up);
          } else {
            // Not sculpted yet: a dashed outline at its drawn size, holding its cut-out picture
            const w = Math.max(0.1, tw * 0.75);
            const h = Math.max(0.1, th * 0.75);
            const d = w * 0.6;
            n.size.set(w, h, d);
            const geo = new THREE.BoxGeometry(w, h, d);
            const fill = new THREE.Mesh(
              geo,
              new THREE.MeshBasicMaterial({ color: 0x737373, transparent: true, opacity: 0.05, depthWrite: false }),
            );
            fill.position.y = h / 2;
            n.layer.group.add(fill);
            if (!n.item.extra) clickableMeshes.push({ mesh: fill, partId: n.item.id });
            const outline = new THREE.LineSegments(
              new THREE.EdgesGeometry(geo),
              new THREE.LineDashedMaterial({ color: 0x8f8f8f, dashSize: 0.08, gapSize: 0.06 }),
            );
            outline.computeLineDistances();
            outline.position.y = h / 2;
            n.layer.group.add(outline);
            if (n.imageUrl) {
              const side = Math.max(tw, th);
              // Not tone-mapped, so the picture's white ground stays pure white and multiplies away
              const card = new THREE.Mesh(
                new THREE.PlaneGeometry(side, side),
                new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, toneMapped: false }),
              );
              card.quaternion.copy(facing);
              card.position.set(0, h / 2, 0).addScaledVector(toward, d);
              n.layer.group.add(card);
              new THREE.TextureLoader().load(withBase(n.imageUrl), tex => {
                if (disposed) {
                  tex.dispose();
                  return;
                }
                tex.colorSpace = THREE.SRGBColorSpace;
                const mat = card.material as THREE.MeshBasicMaterial;
                mat.map = tex;
                mat.blending = THREE.MultiplyBlending;
                mat.premultipliedAlpha = true;
                mat.needsUpdate = true;
              });
            }
            n.cu = 0;
            n.cv = (h / 2) * cosE;
          }
        }

        // Place supports before what they hold, from the floor up
        type Placed = { x: number; z: number; Q: number; yE: number; yA: number; h: number };
        const placed = new Map<string, Placed>();
        const byId = new Map(nodes.map(n => [n.item.id, n]));
        // Depth is measured from the largest object standing on the floor; anything Claude's lines
        // would push more than half the drawing's height in front of or behind it is held back
        const floorBase = nodes
          .filter(n => !n.item.on || n.item.seat === 'floor')
          .sort((a, b) => pxW(b.item.box) * pxH(b.item.box) - pxW(a.item.box) * pxH(a.item.box))[0];
        const Qref = floorBase ? -(toV((floorBase.item.box.y0 + floorBase.item.box.y1) / 2) - floorBase.cv) / sinE : 0;
        const maxQ = PH * k * 0.5;
        const holdDepth = (q: number) => THREE.MathUtils.clamp(q, Qref - maxQ, Qref + maxQ);
        // Put back together, an object rests on the real surface of the model under it: a ray
        // dropped through that model finds its top, a cabinet's inner floor, or the ground inside
        // open walls such as a glass enclosure. Outlines still waiting for their model use its box.
        const rayDown = new THREE.Raycaster();
        const restOn = (s: SceneNode, sp: Placed, x: number, z: number, seat: 'top' | 'inside') => {
          const rim = sp.yA + sp.h;
          if (!s.ready) return seat === 'top' ? rim : sp.yA + sp.h * 0.12;
          s.layer.group.position.set(sp.x, sp.yA, sp.z);
          s.layer.group.updateMatrixWorld(true);
          rayDown.set(new THREE.Vector3(x, rim + 1, z), new THREE.Vector3(0, -1, 0));
          const hits = rayDown.intersectObject(s.holder, true);
          if (seat === 'top') return hits.length ? hits[0].point.y : rim;
          const floor = hits.find(hit => hit.point.y < sp.yA + sp.h * 0.85);
          return floor ? floor.point.y : sp.yA;
        };
        // How far in front of its base centre an object's base reaches, at `du` across
        const frontEdge = (n: SceneNode, du: number): number | null => {
          if (!n.ready || !n.foot.length) return null;
          let u0 = Infinity, u1 = -Infinity;
          for (const [u] of n.foot) {
            u0 = Math.min(u0, u);
            u1 = Math.max(u1, u);
          }
          const tol = Math.max(0.04, (u1 - u0) * 0.06);
          let best = -Infinity;
          let any = -Infinity;
          for (const [u, q] of n.foot) {
            any = Math.max(any, q);
            if (Math.abs(u - du) < tol) best = Math.max(best, q);
          }
          return Number.isFinite(best) ? best : any;
        };
        // Set down at (x, z) in a container: how much of the object's footprint lies within the
        // container's, and what share of the container's walls at the object's height run through it
        const inner = new THREE.Box3();
        const w = new THREE.Vector3();
        const insideFit = (n: SceneNode, s: SceneNode, sp: Placed, x: number, z: number) => {
          if (!n.ready || !s.ready || !s.model) return { within: 0, cut: 0 };
          const yA = restOn(s, sp, x, z, 'inside');
          const sc = n.holder.scale.x;
          const inv = n.turn.clone().invert();
          const own = n.ownBox;
          const size = own.getSize(new THREE.Vector3());
          inner.copy(own);
          inner.min.x += size.x * 0.1;
          inner.max.x -= size.x * 0.1;
          inner.min.z += size.z * 0.1;
          inner.max.z -= size.z * 0.1;
          inner.min.y += size.y * 0.1;
          s.model.updateMatrixWorld(true);
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
          let level = 0;
          let cut = 0;
          for (const p of s.points) {
            w.copy(p).applyMatrix4(s.model.matrixWorld);
            w.x -= x + n.holder.position.x;
            w.y -= yA + n.holder.position.y;
            w.z -= z + n.holder.position.z;
            w.applyQuaternion(inv).divideScalar(sc);
            x0 = Math.min(x0, w.x);
            x1 = Math.max(x1, w.x);
            z0 = Math.min(z0, w.z);
            z1 = Math.max(z1, w.z);
            if (w.y < inner.min.y || w.y > inner.max.y) continue;
            level++;
            if (w.x > inner.min.x && w.x < inner.max.x && w.z > inner.min.z && w.z < inner.max.z) cut++;
          }
          const ox = Math.max(0, Math.min(x1, own.max.x) - Math.max(x0, own.min.x));
          const oz = Math.max(0, Math.min(z1, own.max.z) - Math.max(z0, own.min.z));
          return {
            within: (ox * oz) / Math.max(1e-6, size.x * size.z),
            cut: level > 8 ? cut / level : 0,
          };
        };
        const place = (n: SceneNode, path: Set<string>): Placed => {
          const done = placed.get(n.item.id);
          if (done) return done;
          path.add(n.item.id);
          const supNode = n.item.on ? byId.get(n.item.on) : undefined;
          const sup = supNode && !path.has(supNode.item.id) && n.item.seat !== 'floor' ? place(supNode, path) : null;
          const b = n.item.box;
          const U = toU((b.x0 + b.x1) / 2) - n.cu;
          const Vb = toV((b.y0 + b.y1) / 2) - n.cv;
          const h = n.size.y;
          let Q: number;
          let yE: number;
          let yA: number;
          if (!sup) {
            yE = 0;
            yA = 0;
            Q = holdDepth(-Vb / sinE);
          } else {
            const seat = n.item.seat;
            // Depth from where the dashed lines land on the support's top, its inner floor or its
            // underside. Lines into a container may stop at its rim or reach its floor: take
            // whichever keeps the object over the container.
            const depthAt = (surfaceY: number) => holdDepth((surfaceY * cosE - toV(n.item.land.y)) / sinE);
            if (seat === 'inside') {
              const atRim = depthAt(sup.yE + sup.h);
              const atFloor = depthAt(sup.yE + sup.h * 0.12);
              const near = Math.abs(atRim - sup.Q) <= Math.abs(atFloor - sup.Q);
              const options = [near ? atRim : atFloor];
              // Lines are drawn from an object's visible lower edge, its front: when they meet the
              // container there, the object stands behind that point, not over it
              const front = frontEdge(n, toU(n.item.land.x) - U);
              if (front !== null) options.push(holdDepth(atRim - front), holdDepth(atFloor - front));
              options.push(near ? atFloor : atRim);
              Q = options[0];
              // Keep the one that sits most within the container with none of its walls running
              // through it; the earlier option wins a near tie
              let best = -Infinity;
              options.forEach((q, i) => {
                const fit = insideFit(n, supNode!, sup, U * cosA + q * sinA, -U * sinA + q * cosA);
                const score = fit.within - 2 * fit.cut - i * 0.02;
                if (score > best) {
                  best = score;
                  Q = q;
                }
              });
            } else {
              Q = depthAt(seat === 'top' ? sup.yE + sup.h : sup.yE);
            }
            yE = (Vb + sinE * Q) / cosE;
            const x = U * cosA + Q * sinA;
            const z = -U * sinA + Q * cosA;
            yA = seat === 'under' ? sup.yA - h : restOn(supNode!, sup, x, z, seat === 'inside' ? 'inside' : 'top');
          }
          const p = { x: U * cosA + Q * sinA, z: -U * sinA + Q * cosA, Q, yE, yA, h };
          placed.set(n.item.id, p);
          path.delete(n.item.id);
          return p;
        };
        for (const n of nodes) place(n, new Set());

        const fit = new THREE.Box3();
        let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
        const corner = new THREE.Vector3();
        for (const n of nodes) {
          const p = placed.get(n.item.id)!;
          const L = n.layer;
          L.group.position.x = p.x;
          L.baseZ = p.z;
          L.explodeZ = p.z;
          L.baseY = p.yA;
          // The default explode setting shows exactly the drawing; further pulls a little more apart
          L.explodeY = p.yA + (p.yE - p.yA) / PLATE_EXPLODE || 1e-6;
          L.group.position.set(p.x, THREE.MathUtils.lerp(p.yA, L.explodeY, explodeTargetRef.current), p.z);
          L.anchorLocal.set(0, n.size.y * 0.6, 0).addScaledVector(toward, n.size.z * 0.25);
          L.group.visible = true;
          for (const sx of [-0.5, 0.5]) {
            for (const sy of [0, 1]) {
              for (const sz of [-0.5, 0.5]) {
                corner.set(p.x + sx * n.size.x, p.yE + sy * n.size.y, p.z + sz * n.size.z);
                fit.expandByPoint(corner);
                uMin = Math.min(uMin, corner.dot(right));
                uMax = Math.max(uMax, corner.dot(right));
                vMin = Math.min(vMin, corner.dot(up));
                vMax = Math.max(vMax, corner.dot(up));
              }
            }
          }
        }

        // The scale figure stands where the drawing puts it, facing the assembly
        if (sceneVisitor && person) {
          const U = toU((person.x0 + person.x1) / 2);
          const Q = holdDepth(-toV(person.y1) / sinE);
          const px = U * cosA + Q * sinA;
          const pz = -U * sinA + Q * cosA;
          const c = fit.getCenter(new THREE.Vector3());
          sceneVisitor.position.set(px, 0, pz);
          sceneVisitor.rotation.y = Math.atan2(-(c.x - px), -(c.z - pz));
          sceneVisitor.visible = true;
          fit.expandByObject(sceneVisitor);
          uMin = Math.min(uMin, U - 0.4);
          vMin = Math.min(vMin, toV(person.y1));
        }

        // Dashed alignment lines from each object's footprint to what it lands on, as in the drawing
        const lineMat = new THREE.LineDashedMaterial({
          color: darkTheme ? 0x8f8f8f : 0x9a9a9a,
          dashSize: PH * k * 0.008,
          gapSize: PH * k * 0.006,
          transparent: true,
          opacity: 0.7,
        });
        for (const n of nodes) {
          const supNode = n.item.on ? byId.get(n.item.on) : undefined;
          if (!supNode || n.item.seat === 'floor') continue;
          const sup = supNode;
          const under = n.item.seat === 'under';
          const offset = n.item.seat === 'top' ? sup.size.y : n.item.seat === 'inside' ? sup.size.y * 0.12 : 0;
          const lines = [-0.42, 0.42].flatMap(fx =>
            [-0.42, 0.42].map(fz => {
              const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
              const line = new THREE.Line(geo, lineMat);
              line.frustumCulled = false;
              scene.add(line);
              return { line, fx, fz };
            }),
          );
          animUpdates.push(() => {
            const a = n.layer.group.position;
            const yFrom = under ? a.y + n.size.y : a.y;
            const yTo = sup.layer.group.position.y + offset;
            const show = Math.abs(yFrom - yTo) > 0.05;
            for (const l of lines) {
              l.line.visible = show;
              if (!show) continue;
              const x = a.x + l.fx * n.size.x;
              const z = a.z + l.fz * n.size.z;
              const pos = l.line.geometry.attributes.position as THREE.BufferAttribute;
              pos.setXYZ(0, x, yFrom, z);
              pos.setXYZ(1, x, yTo, z);
              pos.needsUpdate = true;
              l.line.computeLineDistances();
            }
          });
        }

        // Light and shadows sized to the assembly. Less light than the samples, so top faces keep
        // the drawing's colours (pale sand stays sand) instead of washing out to white, and sides
        // shade apart the way the drawing's flat fills do.
        renderer.toneMappingExposure = 0.9;
        hemi.intensity = 0.45;
        fillLight.intensity = 0.35;
        keyLight.intensity = 1.2;
        // The drawing has no cast shadows: only what stands on the floor grounds itself with one,
        // so objects lifted apart do not throw large shapes across the floor or onto each other
        for (const n of nodes) {
          const grounded = !n.item.on || !byId.has(n.item.on) || n.item.seat === 'floor';
          n.holder.traverse(o => {
            if (!(o instanceof THREE.Mesh)) return;
            o.castShadow = grounded;
            o.receiveShadow = false;
          });
        }
        const centre = fit.getCenter(new THREE.Vector3());
        const radius = Math.max(1, fit.getSize(new THREE.Vector3()).length() / 2);
        keyLight.position.copy(centre).addScaledVector(new THREE.Vector3(5.4, 9.2, 6.8).normalize(), radius * 2.6);
        keyLight.target.position.copy(centre);
        scene.add(keyLight.target);
        const sc = keyLight.shadow.camera;
        sc.left = -radius * 1.2;
        sc.right = radius * 1.2;
        sc.top = radius * 1.2;
        sc.bottom = -radius * 1.2;
        sc.far = radius * 6;
        sc.updateProjectionMatrix();

        // The Iso view is the drawing's own view; back off until the whole drawing fits
        // A long lens keeps the view close to the drawing's parallel projection
        camera.fov = 15;
        camera.updateProjectionMatrix();
        const half = Math.tan(deg(camera.fov / 2));
        const aspect = camera.aspect || 1;
        const target = new THREE.Vector3()
          .addScaledVector(right, (uMin + uMax) / 2)
          .addScaledVector(up, (vMin + vMax) / 2)
          .addScaledVector(toward, centre.dot(toward));
        const dist = Math.max(((vMax - vMin) / 2) * 1.12 / half, ((uMax - uMin) / 2) * 1.18 / (half * aspect)) + radius * 0.3;
        const base = new THREE.Vector3(...presetCoords.iso).sub(new THREE.Vector3(0, 1.32, 0));
        const baseLen = base.length();
        presetCoords.iso = [toward.x * baseLen, 1.32 + toward.y * baseLen, toward.z * baseLen];
        viewScale = dist / baseLen;
        viewShift.copy(target).sub(new THREE.Vector3(0, 1.32 * viewScale, 0));
        controls.target.copy(target);
        controls.minDistance = Math.min(2.8, dist * 0.25);
        controls.maxDistance = Math.max(12.5, dist * 2);
        camLerp = new THREE.Vector3(...presetCoords[lastPreset]).multiplyScalar(viewScale).add(viewShift);
        camera.position.copy(camLerp);
      };
    } else if (modelId === 'own-parts') {
      // === THE INSTALLATION'S OWN PARTS: one sculpted Tripo GLB per piece, assembled like blocks ===
      const roomPartId = work.parts.find(p => p.id === 'p6' || p.id === 'floor')?.id;
      ownRoomPartId = roomPartId;
      const floorLayer = roomPartId ? registerLayer(roomPartId, 0, 0, new THREE.Vector3(0.9, 0.05, 1.7)) : null;
      const roomGroup = floorLayer ? floorLayer.group : new THREE.Group();
      if (!floorLayer) scene.add(roomGroup);
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.9, 0.07, 3.55),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, roughness: 0.9, metalness: 0.0 }),
      );
      floorMesh.position.set(0, -0.035, 0.94);
      floorMesh.receiveShadow = true;
      ownFloor = floorMesh;
      if (floorLayer) addMesh(floorLayer, floorMesh);
      else roomGroup.add(floorMesh);
      roomGroup.add(buildScaleBaseline(3.2, 2.52));

      // A stock visitor for scale, standing back from the exploded front piece
      loadPromises.push(
        instantiateTripoAsset('visitor-moma', {
          height: 1.68,
          rotation: [0, Math.PI / 2, 0],
          groundY: true,
          minRoughness: 0.82,
          envMapIntensity: 0.34,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(-1.25, 0, 2.05);
          roomGroup.add(group);
          ownVisitor = group;
          if (floorLayer) trackLayerMeshes(floorLayer, meshes);
        }),
      );

      // Claude lists the main visible pieces first: they explode toward the viewer, hidden hardware back
      const legacyParts = ownParts.filter(p => !p.extra);
      const count = legacyParts.length;
      const texLoader = new THREE.TextureLoader();
      legacyParts.forEach((part, i) => {
        const order = (count - 1) / 2 - i;
        const onCeiling = part.placement === 'ceiling';
        const x = THREE.MathUtils.clamp((part.frameX - 0.5) * 3, -1.45, 1.45);
        const baseZ = order * 0.22 + (part.placement === 'floor' ? 0.55 : 0);
        const h = part.heightM;
        const copies = Math.max(1, Math.min(6, Math.round(part.count || 1)));
        const lift = onCeiling ? 0 : Math.max(0, Math.min(2.4, part.baseHeightM || 0));
        const restY = onCeiling ? 2.95 - h : lift;
        const layer = registerLayer(
          part.partId,
          baseZ,
          baseZ + order * 0.8,
          new THREE.Vector3(x, restY + h * 0.7, 0.1),
          0,
          onCeiling ? 0.32 : lift ? 0.18 : 0,
        );

        if (part.status !== 'ready' || !part.glbUrl) {
          // Not sculpted yet: a dashed drafting outline at the size Claude estimated, holding OpenAI's
          // picture of the part once it exists. Kept out of the layer's materials so the opacity pass
          // leaves it as is; still clickable.
          const w = Math.min(2.4, Math.max(0.2, part.widthM || h * 0.7));
          const blockGeo = new THREE.BoxGeometry(w, h, 0.3);
          const fill = new THREE.Mesh(
            blockGeo,
            new THREE.MeshBasicMaterial({ color: 0x737373, transparent: true, opacity: 0.05, depthWrite: false }),
          );
          fill.position.set(x, restY + h / 2, 0);
          layer.group.add(fill);
          clickableMeshes.push({ mesh: fill, partId: part.partId });
          const outline = new THREE.LineSegments(
            new THREE.EdgesGeometry(blockGeo),
            new THREE.LineDashedMaterial({ color: 0x8f8f8f, dashSize: 0.06, gapSize: 0.045 }),
          );
          outline.computeLineDistances();
          outline.position.copy(fill.position);
          layer.group.add(outline);
          if (part.imageUrl) {
            const side = Math.min(w, h) * 0.96;
            const card = new THREE.Mesh(
              new THREE.PlaneGeometry(side, side),
              new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }),
            );
            card.position.set(x, restY + h / 2, 0.16);
            layer.group.add(card);
            texLoader.load(withBase(part.imageUrl), tex => {
              if (disposed) {
                tex.dispose();
                return;
              }
              tex.colorSpace = THREE.SRGBColorSpace;
              const mat = card.material as THREE.MeshBasicMaterial;
              mat.map = tex;
              mat.needsUpdate = true;
            });
          }
          return;
        }

        loadPromises.push(
          instantiateGlb(withBase(part.glbUrl), {
            // Claude's real footprint keeps a room-wide sand bed wide and a cabinet compact
            fitWithin: [
              Math.min(3.6, Math.max(0.2, part.widthM || 1.4)) / (copies > 1 ? copies * 0.9 : 1),
              h,
              Math.min(3.4, Math.max(0.2, part.widthM || 1.4)),
            ],
            groundY: true,
            minRoughness: 0.3,
            envMapIntensity: 0.85,
            uniqueMaterials: true,
          }).then(({ group, meshes }) => {
            if (disposed) return;
            const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
            const y = onCeiling ? 2.95 - size.y : lift;
            // Identical copies (two robot arms, a row of speakers) stand side by side
            const gap = size.x * 1.15;
            for (let c = 0; c < copies; c++) {
              const item = c === 0 ? group : group.clone(true);
              item.position.set(x + (c - (copies - 1) / 2) * gap, y, 0);
              layer.group.add(item);
              if (c === 0) trackLayerMeshes(layer, meshes);
              else {
                const cloned: THREE.Mesh[] = [];
                item.traverse(o => {
                  if ((o as THREE.Mesh).isMesh) cloned.push(o as THREE.Mesh);
                });
                trackLayerMeshes(layer, cloned);
              }
            }
            layer.anchorLocal.set(x + size.x * 0.22, y + size.y * 0.72, size.z / 2);
          }),
        );
      });
    } else if (modelId === 'particle-mirror') {
      // === PLATE 01: PARTICLE MIRROR INSTALLATION (TRIPO 3D MODULAR CUTAWAY) ===
      const { tex, update } = makeParticleCanvasTexture(labRef);
      animUpdates.push(update);

      const floorLayer = registerLayer('p6', 0, 0, new THREE.Vector3(0.45, 0.05, 1.75));
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.9, 0.07, 3.55),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, roughness: 0.9, metalness: 0.0 }),
      );
      floorMesh.position.set(0, -0.035, 0.94);
      addMesh(floorLayer, floorMesh);
      floorLayer.group.add(buildScaleBaseline(3.2, 2.52));

      // Tripo sculpted waving gallery visitor (generous clearance ahead of exploded front screen!)
      loadPromises.push(
        instantiateTripoAsset('visitor-wave', {
          height: 1.66,
          rotation: [0, Math.PI / 2, 0], // Faces -Z cleanly toward the interactive screen!
          groundY: true,
          minRoughness: 0.82,
          envMapIntensity: 0.34,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(-1.12, 0, 1.9);
          primaryVisitor = group;
          floorLayer.group.add(group);
          trackLayerMeshes(floorLayer, meshes);
        }),
      );

      // Layer 1: Matte anodized charcoal enclosure + live 60fps Canvas particle screen (p1)
      const frontLayer = registerLayer('p1', 0.14, 0.96, new THREE.Vector3(-0.78, 1.62, 0.06));
      const bezelMat = new THREE.MeshStandardMaterial({
        color: 0x26262a,
        roughness: 0.42,
        metalness: 0.38,
        envMapIntensity: 0.85,
      });
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.12, 0.14), bezelMat);
      topBar.position.set(0, 2.28, 0);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.12, 0.14), bezelMat);
      botBar.position.set(0, 0.86, 0);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.54, 0.14), bezelMat);
      leftBar.position.set(-1.23, 1.57, 0);
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.54, 0.14), bezelMat);
      rightBar.position.set(1.23, 1.57, 0);
      [topBar, botBar, leftBar, rightBar].forEach(m => addMesh(frontLayer, m));

      const screenPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.34, 1.3),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
      );
      screenPlane.position.set(0, 1.57, 0.03);
      addMesh(frontLayer, screenPlane);

      // Layer 2: Tripo sculpted die-cast modular LED matrix tiled 4x3 (p3 / B2)
      const ledLayer = registerLayer('p3', 0.02, 0.22, new THREE.Vector3(0.95, 1.38, 0.08));
      loadPromises.push(
        instantiateTripoLedWall(4, 3, 0.58, 0.43, 0.11, 0.015).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(0, 1.57, 0);
          ledLayer.group.add(group);
          trackLayerMeshes(ledLayer, meshes);
        }),
      );

      // Layer 3: Tripo industrial depth camera bar + subtle optical sensing cone (p4 / B1)
      const camLayer = registerLayer('p4', -0.06, -0.58, new THREE.Vector3(-0.34, 2.18, 0.16));
      loadPromises.push(
        instantiateTripoAsset('depth-camera', {
          boxSize: [0.54, 0.22, 0.28],
          rotation: [0, -Math.PI / 2, 0], // Triple glass lenses face +Z toward visitor!
          minRoughness: 0.28,
          envMapIntensity: 0.95,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(0, 2.1, 0);
          camLayer.group.add(group);
          trackLayerMeshes(camLayer, meshes);
        }),
      );

      const coneGeo = new THREE.ConeGeometry(1.08, 2.45, 24, 1, true);
      coneGeo.rotateX(-Math.PI / 2);
      fovCone = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({
          color: 0x171717,
          transparent: true,
          opacity: 0.055,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      fovCone.position.set(-0.2, 1.84, 1.28);
      fovCone.rotation.x = 0.22;
      fovCone.rotation.y = -0.16;
      camLayer.group.add(fovCone);

      // Layer 4: Tripo industrial controller PCB receiving board (p5 / B3)
      const pcbLayer = registerLayer('p5', -0.08, -0.66, new THREE.Vector3(0.76, 1.62, 0.12));
      loadPromises.push(
        instantiateTripoAsset('controller-pcb', {
          boxSize: [0.54, 0.44, 0.12],
          rotation: [Math.PI / 2, 0, 0], // Upright PCB facing +Z cleanly!
          minRoughness: 0.34,
          envMapIntensity: 0.9,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(0.62, 1.56, 0);
          pcbLayer.group.add(group);
          trackLayerMeshes(pcbLayer, meshes);
        }),
      );

      // Layer 5: Brushed architectural anodized aluminum support truss (p2 / B4)
      const trussLayer = registerLayer('p2', -0.18, -1.32, new THREE.Vector3(0.95, 2.28, 0.05));
      const steelMat = new THREE.MeshStandardMaterial({
        color: 0xc4c4c4,
        roughness: 0.38,
        metalness: 0.52,
        envMapIntensity: 0.9,
      });
      const struts: [number, number, number, number, number, number][] = [
        [2.56, 0.09, 0.09, 0, 2.28, 0],
        [2.56, 0.09, 0.09, 0, 0.86, 0],
        [0.09, 1.51, 0.09, -1.23, 1.57, 0],
        [0.09, 1.51, 0.09, 1.23, 1.57, 0],
        [0.06, 1.42, 0.06, -0.42, 1.57, 0],
        [0.06, 1.42, 0.06, 0.42, 1.57, 0],
        [2.46, 0.05, 0.05, 0, 1.57, 0],
      ];
      for (const [w, h, d, x, y, z] of struts) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), steelMat);
        m.position.set(x, y, z);
        addMesh(trussLayer, m);
      }

      const corners = [
        new THREE.Vector3(-1.22, 2.28, 0),
        new THREE.Vector3(1.22, 2.28, 0),
        new THREE.Vector3(-1.22, 0.86, 0),
        new THREE.Vector3(1.22, 0.86, 0),
      ];
      for (const c of corners) {
        const geo = new THREE.BufferGeometry().setFromPoints([c.clone(), c.clone()]);
        const line = new THREE.Line(
          geo,
          new THREE.LineDashedMaterial({
            color: 0x7c7870,
            dashSize: 0.07,
            gapSize: 0.055,
            transparent: true,
            opacity: 0.45,
          }),
        );
        scene.add(line);
        guideLines.push({ line, pA: c, pB: c, layerA: frontLayer, layerB: trussLayer });
      }
    } else if (modelId === 'moma-unsupervised') {
      // === PLATE 02: MoMA UNSUPERVISED — DYNAMIC HYPOTHESIS (TRIPO CEILING PROJECTOR) ↔ OVERTURNED (6×6 TRIPO LED WALL + 2U GPU SERVER) ===
      const { tex, update } = makeFluidCanvasTexture(labRef, momaOverturned);
      animUpdates.push(update);

      const floorLayer = registerLayer('floor', 0, 0, new THREE.Vector3(-0.55, 0.05, 1.95));
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 0.07, 3.6),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, roughness: 0.88, metalness: 0.02 }),
      );
      floorMesh.position.set(0, -0.035, 1.05);
      addMesh(floorLayer, floorMesh);
      floorLayer.group.add(buildScaleBaseline(3.6, 2.58));

      // Tripo sculpted contemporary MoMA gallery visitor (matte knit & leather!)
      loadPromises.push(
        instantiateTripoAsset('visitor-moma', {
          height: 1.68,
          rotation: [0, Math.PI / 2, 0], // Facing -Z straight toward Refik Anadol's artwork!
          groundY: true,
          minRoughness: 0.82,
          envMapIntensity: 0.34,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(0.76, 0, 1.98);
          primaryVisitor = group;
          floorLayer.group.add(group);
          trackLayerMeshes(floorLayer, meshes);
        }),
      );

      // Layer 1: Clean unobstructed MoMA generative fluid surface (screen / A2)
      const screenLayer = registerLayer('screen', 0.14, 1.15, new THREE.Vector3(-0.98, 1.72, 0.06));
      const sideEdge = new THREE.MeshStandardMaterial({ color: 0xe2e2e2, roughness: 0.65, metalness: 0.08 });
      const fluidMesh = new THREE.Mesh(new THREE.BoxGeometry(2.52, 2.52, 0.045), [
        sideEdge,
        sideEdge,
        sideEdge,
        sideEdge,
        new THREE.MeshBasicMaterial({ map: tex }),
        new THREE.MeshStandardMaterial({ color: 0x24252b, roughness: 0.6 }),
      ]);
      fluidMesh.position.set(0, 1.72, 0);
      addMesh(screenLayer, fluidMesh);

      if (momaOverturned) {
        // Verified reality: Tripo sculpted 6x6 modular architectural LED display wall (projector / B1)
        const ledWallLayer = registerLayer('projector', -0.04, 0.02, new THREE.Vector3(1.12, 1.38, 0.08));
        loadPromises.push(
          instantiateTripoLedWall(6, 6, 0.42, 0.42, 0.12, 0.012).then(({ group, meshes }) => {
            if (disposed) return;
            group.position.set(0, 1.72, 0);
            ledWallLayer.group.add(group);
            trackLayerMeshes(ledWallLayer, meshes);
          }),
        );
      } else {
        // Initial hypothesis: Tripo ceiling laser projector mounted overhead in front of the alcove (projector / B1)
        const hypProjLayer = registerLayer('projector', 1.32, 1.65, new THREE.Vector3(0.42, 3.06, 0.08), 0, 0.18);
        loadPromises.push(
          instantiateTripoAsset('ceiling-projector', {
            boxSize: [0.68, 0.54, 0.62],
            rotation: [0, Math.PI / 2, 0], // Glass lens barrel faces -Z straight toward A2 fluid wall!
            minRoughness: 0.36,
            envMapIntensity: 0.85,
            uniqueMaterials: true,
          }).then(({ group, meshes }) => {
            if (disposed) return;
            group.position.set(0, 2.95, 0);
            group.rotation.x = -0.32; // Pitch lens cleanly downward onto the fluid screen
            hypProjLayer.group.add(group);
            trackLayerMeshes(hypProjLayer, meshes);
          }),
        );

        const hypCone = new THREE.Mesh(
          new THREE.ConeGeometry(1.38, 2.25, 24, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xd9a85b,
            transparent: true,
            opacity: 0.085,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        hypCone.position.set(0, 2.15, -0.58);
        hypCone.rotation.x = 0.56;
        hypProjLayer.group.add(hypCone);
      }

      // Layer 3: Sculpted matte Gund Lobby architectural plaster alcove + Tripo 2U GPU media server (alcove / A1)
      const alcoveLayer = registerLayer('alcove', -0.24, -1.52, new THREE.Vector3(1.26, 2.98, 0.22));
      const wallMat = new THREE.MeshStandardMaterial({
        map: plasterTex,
        roughness: 0.92,
        metalness: 0.0,
      });
      const recessBackMat = new THREE.MeshStandardMaterial({
        map: plasterTex,
        color: 0xd4d4d4,
        roughness: 0.94,
        metalness: 0.0,
      });
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(2.56, 2.57, 0.12), recessBackMat);
      backWall.position.set(0, 1.715, -0.35);
      const topSoffit = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.2, 0.84), wallMat);
      topSoffit.position.set(0, 3.1, 0);
      const botSill = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.18, 0.84), wallMat);
      botSill.position.set(0, 0.34, 0);
      const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.57, 0.84), wallMat);
      leftJamb.position.set(-1.38, 1.715, 0);
      const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.57, 0.84), wallMat);
      rightJamb.position.set(1.38, 1.715, 0);
      [backWall, topSoffit, botSill, leftJamb, rightJamb].forEach(m => addMesh(alcoveLayer, m));

      if (momaOverturned) {
        // Rear steel mounting rails + Tripo 2U GPU media server visible clearly inside the recessed alcove!
        const railMat = new THREE.MeshStandardMaterial({ color: 0xa1a1a1, roughness: 0.38, metalness: 0.58 });
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.05), railMat);
        topRail.position.set(0, 2.24, -0.24);
        const botRail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.05), railMat);
        botRail.position.set(0, 1.38, -0.24);
        addMesh(alcoveLayer, topRail);
        addMesh(alcoveLayer, botRail);

        loadPromises.push(
          instantiateTripoAsset('gpu-media-server', {
            boxSize: [0.88, 0.34, 0.44],
            rotation: [0, -Math.PI / 2, 0], // Front ventilated intake & rack handles face +Z!
            minRoughness: 0.36,
            envMapIntensity: 0.9,
            uniqueMaterials: true,
          }).then(({ group, meshes }) => {
            if (disposed) return;
            group.position.set(0.56, 1.54, -0.05);
            alcoveLayer.group.add(group);
            trackLayerMeshes(alcoveLayer, meshes);
          }),
        );
      }

      const corners = [
        new THREE.Vector3(-1.26, 2.98, 0),
        new THREE.Vector3(1.26, 2.98, 0),
        new THREE.Vector3(-1.26, 0.46, 0),
        new THREE.Vector3(1.26, 0.46, 0),
      ];
      for (const c of corners) {
        const geo = new THREE.BufferGeometry().setFromPoints([c.clone(), c.clone()]);
        const line = new THREE.Line(
          geo,
          new THREE.LineDashedMaterial({
            color: 0x7c7870,
            dashSize: 0.07,
            gapSize: 0.055,
            transparent: true,
            opacity: 0.45,
          }),
        );
        scene.add(line);
        guideLines.push({ line, pA: c, pB: c, layerA: screenLayer, layerB: alcoveLayer });
      }
    } else {
      // === PLATE 03: SUSPENDED MESH PROJECTION — TRIPO CEILING PROJECTOR + DEPTH CAM + TRANSLUCENT SCRIM ===
      const { tex: scrimTex, update: scrimUpdate } = makeMeshScrimCanvasTexture(labRef);
      animUpdates.push(scrimUpdate);

      // Floor light spill & gallery plinth (floor / A3)
      const floorLayer = registerLayer('floor', 0, 0, new THREE.Vector3(0.45, 0.06, 0.72));
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 0.07, 3.2),
        new THREE.MeshStandardMaterial({ map: terrazzoTex, color: 0xd4d4d4, roughness: 0.92 }),
      );
      floorMesh.position.set(0, -0.035, 0.25);
      addMesh(floorLayer, floorMesh);
      floorLayer.group.add(buildScaleBaseline(3.6, 1.72));

      meshSpillMat = new THREE.MeshBasicMaterial({
        map: scrimTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const spillPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.15), meshSpillMat);
      spillPlane.rotation.x = -Math.PI / 2;
      spillPlane.position.set(0, 0.008, -0.35);
      addMesh(floorLayer, spillPlane);

      // Tripo gallery visitor standing beside the scrim
      loadPromises.push(
        instantiateTripoAsset('visitor-moma', {
          height: 1.66,
          rotation: [0, Math.PI / 2, 0],
          groundY: true,
          minRoughness: 0.82,
          envMapIntensity: 0.34,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(-1.32, 0, 0.92);
          primaryVisitor = group;
          floorLayer.group.add(group);
          trackLayerMeshes(floorLayer, meshes);
        }),
      );

      // Hanging translucent mesh scrim (mesh / A2)
      const meshLayer = registerLayer('mesh', 0, 0.32, new THREE.Vector3(-0.85, 1.48, 0.04));
      meshScrimMat = new THREE.MeshStandardMaterial({
        map: scrimTex,
        emissiveMap: scrimTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.45,
        roughness: 0.85,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const scrimMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 1.85), meshScrimMat);
      scrimMesh.position.set(0, 1.46, 0);
      addMesh(meshLayer, scrimMesh);

      const barMat = new THREE.MeshStandardMaterial({ color: 0x3b3936, roughness: 0.45, metalness: 0.5 });
      const topPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.72, 16), barMat);
      topPole.rotation.z = Math.PI / 2;
      topPole.position.set(0, 2.39, 0);
      const botPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.72, 16), barMat);
      botPole.rotation.z = Math.PI / 2;
      botPole.position.set(0, 0.53, 0);
      addMesh(meshLayer, topPole);
      addMesh(meshLayer, botPole);

      // Overhead hanging aluminum truss (frame / B2)
      const trussLayer = registerLayer('frame', 0, 0, new THREE.Vector3(1.18, 2.66, 0), 0, 0.24);
      const aluMat = new THREE.MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.38, metalness: 0.55 });
      const trussBars: [number, number, number, number, number, number][] = [
        [2.82, 0.08, 0.08, 0, 2.66, -0.45],
        [2.82, 0.08, 0.08, 0, 2.66, 0.45],
        [0.08, 0.08, 0.96, -1.37, 2.66, 0],
        [0.08, 0.08, 0.96, 1.37, 2.66, 0],
        [0.06, 0.06, 0.9, -0.45, 2.66, 0],
        [0.06, 0.06, 0.9, 0.45, 2.66, 0],
      ];
      for (const [w, h, d, x, y, z] of trussBars) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), aluMat);
        m.position.set(x, y, z);
        addMesh(trussLayer, m);
      }

      // Tripo Ceiling Laser Projector (projector / A1) — glass lens faces -Z aimed straight at the hanging scrim!
      const projLayer = registerLayer('projector', 0.94, 1.24, new THREE.Vector3(-0.32, 2.95, 0), 0, 0.28);
      loadPromises.push(
        instantiateTripoAsset('ceiling-projector', {
          boxSize: [0.68, 0.54, 0.62],
          rotation: [0, Math.PI / 2, 0], // Pure 90-deg axis align: glass lens faces -Z straight toward scrim!
          minRoughness: 0.36,
          envMapIntensity: 0.85,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(-0.32, 2.64, 0);
          group.rotation.x = -0.32; // Pitch glass lens cleanly downward onto the hanging scrim (-Z, -Y)
          projLayer.group.add(group);
          trackLayerMeshes(projLayer, meshes);
        }),
      );

      meshProjConeMat = new THREE.MeshBasicMaterial({
        color: 0xfff8e6,
        transparent: true,
        opacity: 0.085,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const projConeGeo = new THREE.ConeGeometry(1.32, 2.08, 24, 1, true);
      const projCone = new THREE.Mesh(projConeGeo, meshProjConeMat);
      projCone.position.set(-0.24, 1.82, -0.48);
      projCone.rotation.x = 0.48;
      projLayer.group.add(projCone);

      // Tripo Depth Camera (depth / B1)
      const camLayer = registerLayer('depth', 0.62, 0.88, new THREE.Vector3(0.76, 2.86, 0), 0, 0.26);
      loadPromises.push(
        instantiateTripoAsset('depth-camera', {
          boxSize: [0.5, 0.2, 0.26],
          rotation: [0, -Math.PI / 2, 0], // Pure 90-deg axis align: triple lenses face +Z toward visitor zone!
          minRoughness: 0.3,
          envMapIntensity: 0.9,
          uniqueMaterials: true,
        }).then(({ group, meshes }) => {
          if (disposed) return;
          group.position.set(0.76, 2.68, 0);
          group.rotation.x = 0.42; // Pitch lenses cleanly downward toward visitor zone (+Z, -Y)
          camLayer.group.add(group);
          trackLayerMeshes(camLayer, meshes);
        }),
      );
    }

    Promise.allSettled(loadPromises).then(() => {
      if (disposed) return;
      setAssetsLoading(false);
      if (modelId === 'teardown') {
        // Frame the fully pulled-apart column: aim at its middle and back off until it fits
        const midY = teardownSpan * 0.48;
        viewScale = THREE.MathUtils.clamp((teardownSpan + 0.5) / 5.2, 0.6, 2.2);
        viewShift.set(0, midY - 1.32, 0);
        controls.target.set(0, midY, 0);
        controls.maxDistance = 12.5 * viewScale;
        camLerp = new THREE.Vector3(...presetCoords[lastPreset]).multiplyScalar(viewScale).add(viewShift);
        return;
      }
      if (modelId === 'plate-scene') {
        layoutPlateScene?.();
        return;
      }
      if (modelId !== 'own-parts') return;
      // Parts built at their real size can outgrow the stock framing: stand the visitor beside
      // the assembly and pull the camera back until everything fits.
      const partsBox = new THREE.Box3();
      for (const l of layers) if (l.partId !== ownRoomPartId) partsBox.expandByObject(l.group);
      if (partsBox.isEmpty()) return;
      if (ownVisitor) {
        // In front of the assembly's left edge, so it never stands inside a part
        ownVisitor.position.x = partsBox.min.x + 0.35;
        ownVisitor.position.z = Math.max(2.05, partsBox.max.z + 0.4);
        partsBox.expandByObject(ownVisitor);
      }
      const center = partsBox.getCenter(new THREE.Vector3());
      const size = partsBox.getSize(new THREE.Vector3());
      if (ownFloor) {
        // The floor slab grows to hold the whole assembly and the visitor (geometry is 3.9 × 3.55)
        ownFloor.scale.set(Math.max(1, (size.x + 0.9) / 3.9), 1, Math.max(1, (size.z + 0.9) / 3.55));
        ownFloor.position.set(center.x, -0.035, center.z);
      }
      const radius = size.length() / 2;
      viewScale = THREE.MathUtils.clamp(radius / 2.9, 1, 1.9);
      viewShift.set(center.x, 0, center.z);
      controls.target.set(center.x, 1.32, center.z);
      controls.maxDistance = 12.5 * viewScale;
      camLerp = new THREE.Vector3(...presetCoords[lastPreset]).multiplyScalar(viewScale).add(viewShift);
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const pickPart = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(
        clickableMeshes.map(c => c.mesh),
        false,
      );
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const found = clickableMeshes.find(c => c.mesh === hitObj);
        return found ? found.partId : null;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return;
      const hitId = pickPart(e.clientX, e.clientY);
      if (hitId) onSelectPart(hitId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) return;
      const hitId = pickPart(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      onHoverPart(hitId);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const presetCoords: Record<CameraPreset, [number, number, number]> = {
      iso: [6.25, 3.6, 7.05],
      front: [0.0, 1.8, 7.8],
      side: [7.85, 1.95, 0.2],
      top: [0.2, 9.1, 2.2],
    };

    let currentExplode = explodeTargetRef.current;
    let lastPreset: CameraPreset = presetTargetRef.current;
    let camLerp: THREE.Vector3 | null = null;
    const tmpVec = new THREE.Vector3();
    const zeroColor = new THREE.Color(0x000000);
    const focusTint = new THREE.Color(accentColor);
    const clock = new THREE.Clock();

    let rafId = 0;
    let frameCount = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      frameCount += 1;
      const elapsed = clock.getElapsedTime();

      currentExplode += (explodeTargetRef.current - currentExplode) * 0.1;
      for (const layer of layers) {
        layer.group.position.z = THREE.MathUtils.lerp(layer.baseZ, layer.explodeZ, currentExplode);
        if (layer.explodeY) {
          layer.group.position.y = THREE.MathUtils.lerp(layer.baseY || 0, layer.explodeY, currentExplode);
        }
        if (layer.explodeX !== undefined) {
          layer.group.position.x = THREE.MathUtils.lerp(layer.baseX || 0, layer.explodeX, currentExplode);
        }
      }

      for (const g of guideLines) {
        const pos = g.line.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, g.pA.x, g.pA.y, g.layerA.group.position.z);
        pos.setXYZ(1, g.pB.x, g.pB.y, g.layerB.group.position.z);
        pos.needsUpdate = true;
        g.line.computeLineDistances();
        g.line.visible = currentExplode > 0.08;
      }

      const activeId = activePartRef.current;
      const isIsolating = isolateRef.current && Boolean(activeId);
      const curLab = labRef.current;

      for (const layer of layers) {
        const isActive = activeId === layer.partId;
        const isOff = Boolean(curLab && isPartBypassed(curLab, layer.partId));
        const targetOpacity = isOff ? 0.2 : isIsolating && !isActive ? 0.16 : 1;

        for (const mat of layer.materials) {
          // Skip live scrim material which manages its own optical opacity
          if (mat === meshScrimMat || mat === meshSpillMat) continue;

          if (mat instanceof THREE.MeshStandardMaterial) {
            if (isActive && !isOff && !isIsolating) {
              mat.emissive.copy(focusTint);
              mat.emissiveIntensity = 0.025;
            } else {
              mat.emissive.copy(zeroColor);
              mat.emissiveIntensity = 0;
            }
            // A material compiled as opaque ignores opacity until its shader is rebuilt, so
            // flipping `transparent` must also flag needsUpdate (loaded GLBs start opaque).
            if (targetOpacity < 1) {
              if (!mat.transparent) {
                mat.transparent = true;
                mat.needsUpdate = true;
              }
              mat.opacity = targetOpacity;
            } else if (mat.opacity < 0.99) {
              mat.opacity = 1;
              mat.transparent = false;
              mat.needsUpdate = true;
            }
          } else if (mat instanceof THREE.MeshBasicMaterial) {
            const wantTransparent = targetOpacity < 1;
            if (mat.transparent !== wantTransparent) {
              mat.transparent = wantTransparent;
              mat.needsUpdate = true;
            }
            mat.opacity = targetOpacity;
          }
        }
      }

      // Sync 3D visitor maquette + lighting + scrim transmittance directly to live lab state
      if (primaryVisitor && curLab) {
        if (modelId === 'particle-mirror') {
          const targetX = curLab.visitorAction === 'step_out' ? -2.45 : -1.12;
          primaryVisitor.position.x += (targetX - primaryVisitor.position.x) * 0.1;
          primaryVisitor.visible = primaryVisitor.position.x > -2.3;
        } else if (modelId === 'moma-unsupervised') {
          const screenLayerNow = layers.find(l => l.partId === 'screen');
          const minSafeZ = (screenLayerNow?.group.position.z || 0.2) + 0.44;
          const tDist = Math.max(0, Math.min(1, (curLab.visitorDistanceM - 0.4) / 3.1));
          const targetZ = Math.max(minSafeZ, 0.68 + tDist * 1.55);
          primaryVisitor.position.z += (targetZ - primaryVisitor.position.z) * 0.12;
          const targetKey = curLab.ambientLux === 'daylight' ? 1.42 : 0.68;
          keyLight.intensity += (targetKey - keyLight.intensity) * 0.08;
        }
      }

      if (modelId === 'mesh-projection' && curLab) {
        const projOff = isPartBypassed(curLab, 'projector');
        const tx = curLab.scrimTransmittance;
        if (meshScrimMat) {
          meshScrimMat.opacity = projOff ? 0.55 : Math.max(0.35, 1.02 - tx * 0.65);
          meshScrimMat.emissiveIntensity = projOff ? 0 : 0.58 - tx * 0.28;
        }
        if (meshSpillMat) {
          meshSpillMat.opacity = projOff ? 0 : Math.min(0.82, tx * 0.95);
        }
        if (meshProjConeMat) {
          meshProjConeMat.opacity = projOff ? 0 : 0.085;
        }
      }

      if (fovCone) {
        const camActive = curLab
          ? getActiveParticleRoute(curLab) !== 'video_loop' && !isPartBypassed(curLab, 'p4')
          : true;
        const hiddenByDiagnose = Boolean(curLab?.diagnoseMode && !curLab.diagnoseSolved);
        fovCone.visible = !hiddenByDiagnose && camActive && (activeId === 'p4' || curLab?.visitorAction === 'wave');
        (fovCone.material as THREE.MeshBasicMaterial).opacity = activeId === 'p4' ? 0.14 : 0.065;
      }

      if (presetTargetRef.current !== lastPreset) {
        lastPreset = presetTargetRef.current;
        camLerp = new THREE.Vector3(...presetCoords[lastPreset]).multiplyScalar(viewScale).add(viewShift);
      }
      if (camLerp) {
        camera.position.lerp(camLerp, 0.1);
        if (camera.position.distanceTo(camLerp) < 0.04) camLerp = null;
      }

      if (frameCount % 2 === 0) {
        for (const fn of animUpdates) fn(elapsed);
      }

      controls.update();
      renderer.render(scene, camera);

      // Compact anti-collision 3D pin projection at 20Hz
      if (frameCount % 3 === 0) {
        const cw = container.clientWidth || width;
        const ch = container.clientHeight || height;
        const isNarrow = cw < 520;
        setNarrowStage(prev => (prev === isNarrow ? prev : isNarrow));
        const livePartMap = new Map<string, WorkPart>(partsRef.current.map(p => [p.id, p]));
        const projected: ProjectedPin[] = [];
        for (const layer of layers) {
          const part = livePartMap.get(layer.partId);
          if (!part || layer.noPin) continue;
          tmpVec.copy(layer.anchorLocal);
          layer.group.localToWorld(tmpVec);
          tmpVec.project(camera);
          const visible = tmpVec.z < 1 && tmpVec.z > -1;
          const maskedId =
            labRef.current && labRef.current.diagnoseMode && !labRef.current.diagnoseSolved
              ? getDiagnoseSpec(work)?.maskedPartId || null
              : null;
          projected.push({
            id: part.id,
            code: part.code,
            name: maskedId === part.id ? COPY.lab.diagnoseMaskedName : part.name,
            evidence: part.evidence,
            x: Math.max(16, Math.min(cw - (isNarrow ? 66 : 196), (tmpVec.x * 0.5 + 0.5) * cw)),
            y: Math.max(isNarrow ? 44 : 26, Math.min(ch - (isNarrow ? 58 : 32), (-tmpVec.y * 0.5 + 0.5) * ch)),
            visible,
            occluded: false,
          });
        }
        const activeIdNow = activePartRef.current;
        const sorted = [...projected].sort((a, b) => a.y - b.y);
        const minYDist = isNarrow ? 30 : 34;
        // Each pin is checked against every pin already placed (not only the one above it), so a
        // tall column of pieces cannot stack a pin onto one two rows up.
        const clashWith = (cur: ProjectedPin, placed: ProjectedPin[]) =>
          placed.find(p => {
            const minXDist = !isNarrow && (cur.id === activeIdNow || p.id === activeIdNow) ? 185 : 58;
            return Math.abs(cur.x - p.x) < minXDist && Math.abs(cur.y - p.y) < minYDist;
          });
        const topY = isNarrow ? 44 : 26;
        const bottomY = isNarrow ? ch - 56 : ch - 26;
        for (let i = 1; i < sorted.length; i++) {
          const cur = sorted[i];
          const placed = sorted.slice(0, i);
          if (!clashWith(cur, placed)) continue;
          const shift = i % 2 === 0 ? 58 : -58;
          const freeX = (offsets: number[]) =>
            offsets
              .map(o => cur.x + o)
              .find(nx => nx > 16 && nx < cw - 66 && !clashWith({ ...cur, x: nx }, placed));
          // Mobile: stagger one step sideways first so pins spread cleanly around the hardware
          const near = isNarrow ? freeX([shift, -shift]) : undefined;
          if (near !== undefined) {
            cur.x = near;
            continue;
          }
          // Then push it below the pin it hits, or above it when the stage's bottom edge is in the way
          const startY = cur.y;
          for (let tries = 0; tries < 6; tries++) {
            const hit = clashWith(cur, placed);
            if (!hit) break;
            cur.y = hit.y + minYDist <= bottomY ? hit.y + minYDist : Math.max(topY, hit.y - minYDist);
          }
          // Last resort on mobile (a tall column of pieces): two steps sideways at the original height
          if (isNarrow && clashWith(cur, placed)) {
            const endY = cur.y;
            cur.y = startY;
            const far = freeX([shift * 2, -shift * 2]);
            if (far !== undefined) cur.x = far;
            else cur.y = endY;
          }
        }
        setPins(projected);
      }
    };

    animate();

    const ro = new ResizeObserver(() => {
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (!nw || !nh) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [work.id, work.model3dId, momaOverturned, darkTheme, accentColor, ownPartsKey, teardownKey]);

  const focusId = activePartId;
  const activePin = pins.find(p => p.id === focusId) || null;

  return (
    <div className={`stage-3d ${darkTheme ? 'stage-3d--dark' : ''}`}>
      <div ref={hostRef} className="stage-3d-canvas" />
      {assetsLoading && (
        <div className="stage-3d-loading" role="status">
          {COPY.dialog.busy}
        </div>
      )}
      {narrowStage && activePin && (
        <div className={`stage-3d-mobile-caption is-${activePin.evidence}`}>
          <span className="pin-3d-dot" />
          <span className="pin-3d-code">{activePin.code}</span>
          <span className="pin-3d-label">{activePin.name}</span>
        </div>
      )}
      <div className="stage-3d-pins" aria-hidden="false">
        {pins.map(pin => {
          if (!pin.visible) return null;
          const isActive = focusId === pin.id;
          const isHovered = hoveredPartId === pin.id && !isActive;
          return (
            <button
              key={pin.id}
              type="button"
              className={`pin-3d is-${pin.evidence} ${isActive ? 'is-active' : 'is-compact'} ${isHovered ? 'is-hovered' : ''} ${narrowStage ? 'is-narrow' : ''}`}
              style={{
                transform: `translate3d(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px, 0)`,
              }}
              aria-label={`${pin.code} ${pin.name}`}
              onClick={() => onSelectPart(pin.id)}
              onMouseEnter={() => onHoverPart(pin.id)}
              onMouseLeave={() => onHoverPart(null)}
            >
              <span className="pin-3d-dot" />
              <span className="pin-3d-code">{pin.code}</span>
              {isActive && !narrowStage && <span className="pin-3d-label">{pin.name}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
