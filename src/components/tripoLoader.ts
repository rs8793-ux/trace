import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { withBase } from '../base';

export type TripoAssetName =
  | 'visitor-moma'
  | 'visitor-wave'
  | 'depth-camera'
  | 'controller-pcb'
  | 'led-cabinet-tile'
  | 'gpu-media-server'
  | 'ceiling-projector';

const loader = new GLTFLoader();
const templateCache = new Map<string, Promise<THREE.Group>>();

function loadTemplate(url: string): Promise<THREE.Group> {
  const existing = templateCache.get(url);
  if (existing) return existing;

  const promise = new Promise<THREE.Group>((resolve, reject) => {
    loader.load(
      url,
      gltf => {
        const root = gltf.scene;
        root.traverse(obj => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        resolve(root);
      },
      undefined,
      err => {
        templateCache.delete(url);
        reject(err);
      },
    );
  });

  templateCache.set(url, promise);
  return promise;
}

export interface TripoMountOptions {
  /** Uniform target height in meters (preserves aspect ratio). Mutually exclusive with boxSize. */
  height?: number;
  /** Exact target [width, height, depth] in meters (after rotation). */
  boxSize?: [number, number, number];
  /** Largest allowed [width, height, depth] in meters; scales uniformly (combines with height as a cap). */
  fitWithin?: [number, number, number];
  /** Euler rotation applied before measuring/fitting bounds. */
  rotation?: [number, number, number];
  /** Place bottom of bounding box cleanly at y = 0 instead of centering vertically. */
  groundY?: boolean;
  /** Minimum PBR roughness clamp (prevents shiny plastic glare on wool/cloth/matte metal). */
  minRoughness?: number;
  /** Environment reflection strength. */
  envMapIntensity?: number;
  /** Clone materials so this instance can fade independently during Isolate/Unplug. */
  uniqueMaterials?: boolean;
}

/**
 * Loads a cached Tripo 3D PBR GLB asset, applies exact axis alignment and metric sizing,
 * and returns a normalized Group plus all child meshes for raycasting & opacity control.
 */
export function instantiateTripoAsset(
  name: TripoAssetName,
  opts: TripoMountOptions = {},
): Promise<{ group: THREE.Group; meshes: THREE.Mesh[] }> {
  return instantiateGlb(withBase(`/models/${name}.glb`), opts);
}

/** Same as instantiateTripoAsset, for any GLB URL (e.g. parts Tripo generated for one installation). */
export async function instantiateGlb(
  url: string,
  opts: TripoMountOptions = {},
): Promise<{ group: THREE.Group; meshes: THREE.Mesh[] }> {
  const template = await loadTemplate(url);
  const clone = template.clone(true);

  // Apply orientation inside an inner pivot before measuring bounds
  const oriented = new THREE.Group();
  if (opts.rotation) {
    clone.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
  }
  oriented.add(clone);
  oriented.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(oriented);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const sx = Math.max(size.x, 1e-4);
  const sy = Math.max(size.y, 1e-4);
  const sz = Math.max(size.z, 1e-4);

  let scaleX = 1;
  let scaleY = 1;
  let scaleZ = 1;
  if (opts.boxSize) {
    scaleX = opts.boxSize[0] / sx;
    scaleY = opts.boxSize[1] / sy;
    scaleZ = opts.boxSize[2] / sz;
  } else if (opts.height || opts.fitWithin) {
    const caps = [
      opts.height ? opts.height / sy : Infinity,
      opts.fitWithin ? opts.fitWithin[0] / sx : Infinity,
      opts.fitWithin ? opts.fitWithin[1] / sy : Infinity,
      opts.fitWithin ? opts.fitWithin[2] / sz : Infinity,
    ];
    const s = Math.min(...caps);
    scaleX = s;
    scaleY = s;
    scaleZ = s;
  }

  oriented.scale.set(scaleX, scaleY, scaleZ);
  oriented.position.set(
    -center.x * scaleX,
    opts.groundY ? -box.min.y * scaleY : -center.y * scaleY,
    -center.z * scaleZ,
  );

  const matClones = new Map<THREE.Material, THREE.Material>();
  const meshes: THREE.Mesh[] = [];
  const minRough = opts.minRoughness ?? 0.38;
  const envInt = opts.envMapIntensity ?? 0.72;

  oriented.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    meshes.push(obj);

    const processMat = (m: THREE.Material): THREE.Material => {
      let target = m;
      if (opts.uniqueMaterials) {
        const cached = matClones.get(m);
        if (cached) {
          target = cached;
        } else {
          target = m.clone();
          matClones.set(m, target);
        }
      }
      if (target instanceof THREE.MeshStandardMaterial) {
        target.roughness = Math.max(target.roughness, minRough);
        target.envMapIntensity = envInt;
        target.needsUpdate = true;
      }
      return target;
    };

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(processMat);
    } else if (obj.material) {
      obj.material = processMat(obj.material);
    }
  });

  const wrapper = new THREE.Group();
  wrapper.add(oriented);
  return { group: wrapper, meshes };
}

/**
 * Tiles a single Tripo modular LED cabinet unit across a cols x rows architectural wall,
 * sharing ONE single cloned PBR material across the whole wall so VRAM stays tiny and
 * Isolate/Unplug opacity updates smoothly at 60 fps.
 */
export async function instantiateTripoLedWall(
  cols: number,
  rows: number,
  tileW: number,
  tileH: number,
  tileDepth: number,
  gap: number,
): Promise<{ group: THREE.Group; meshes: THREE.Mesh[] }> {
  const { group: unitProto } = await instantiateTripoAsset('led-cabinet-tile', {
    boxSize: [tileW - gap, tileH - gap, tileDepth],
    rotation: [0, -Math.PI / 2, 0], // Micro-LED pixel matrix faces +Z (front), die-cast X-brace chassis faces -Z (rear)!
    minRoughness: 0.42,
    envMapIntensity: 0.82,
    uniqueMaterials: true,
  });

  const wall = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const totalW = cols * tileW;
  const totalH = rows * tileH;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Shallow clone preserves shared geometry & shared layer material (zero GPU VRAM duplication!)
      const tile = unitProto.clone(true);
      tile.position.set(
        -totalW / 2 + (c + 0.5) * tileW,
        -totalH / 2 + (r + 0.5) * tileH,
        0,
      );
      tile.traverse(obj => {
        if (obj instanceof THREE.Mesh) meshes.push(obj);
      });
      wall.add(tile);
    }
  }

  return { group: wall, meshes };
}
