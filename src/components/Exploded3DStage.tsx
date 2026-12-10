import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { withBase } from '../base';
import { COPY } from '../copy';
import {
  getActiveParticleRoute,
  getDiagnoseSpec,
  isPartBypassed,
  type LabState,
} from '../lab/labModel';
import type { EvidenceKind, WorkPart, WorkRecord } from '../types';
import { instantiateTripoAsset, instantiateTripoLedWall } from './tripoLoader';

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
  onSelectPart,
  onHoverPart,
}: {
  work: WorkRecord;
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

    const trackLayerMeshes = (layer: LayerSpec, meshes: THREE.Mesh[]) => {
      const seenMats = new Set<THREE.Material>(layer.materials);
      for (const m of meshes) {
        m.castShadow = true;
        m.receiveShadow = true;
        layer.meshes.push(m);
        clickableMeshes.push({ mesh: m, partId: layer.partId });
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
    const modelId = work.model3dId || 'particle-mirror';

    const loadPromises: Promise<void>[] = [];

    if (modelId === 'particle-mirror') {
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
      if (!disposed) setAssetsLoading(false);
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
            if (targetOpacity < 1) {
              mat.transparent = true;
              mat.opacity = targetOpacity;
            } else if (mat.opacity < 0.99) {
              mat.opacity = 1;
              mat.transparent = false;
            }
          } else if (mat instanceof THREE.MeshBasicMaterial) {
            mat.transparent = targetOpacity < 1;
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
        camLerp = new THREE.Vector3(...presetCoords[lastPreset]);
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
          if (!part) continue;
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
        for (let i = 1; i < sorted.length; i++) {
          const prev = sorted[i - 1];
          const cur = sorted[i];
          const minXDist = !isNarrow && (cur.id === activeIdNow || prev.id === activeIdNow) ? 185 : 58;
          const minYDist = isNarrow ? 30 : 34;
          if (Math.abs(cur.x - prev.x) < minXDist && cur.y - prev.y < minYDist) {
            if (isNarrow) {
              // Stagger horizontally first on mobile so pins spread cleanly around the hardware
              const shift = i % 2 === 0 ? 44 : -44;
              const nextX = cur.x + shift;
              if (nextX > 16 && nextX < cw - 66 && Math.abs(nextX - prev.x) >= 54) {
                cur.x = nextX;
              } else {
                cur.y = Math.min(ch - 56, prev.y + minYDist);
              }
            } else {
              cur.y = Math.min(ch - 26, prev.y + minYDist);
            }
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
  }, [work.id, work.model3dId, momaOverturned, darkTheme, accentColor]);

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
