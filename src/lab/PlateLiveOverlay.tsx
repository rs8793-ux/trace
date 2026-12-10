import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import type { WorkRecord } from '../types';
import {
  getActiveParticleRoute,
  getDiagnoseSpec,
  getSignalEdges,
  isPartBypassed,
  type LabState,
} from './labModel';

const PW = 600;
const PH = 900;

interface Quad {
  tl: [number, number];
  tr: [number, number];
  br: [number, number];
  bl: [number, number];
}

// Pixel-verified isometric quads on 600x900 plate coordinate space
const PARTICLE_SCREEN_QUAD: Quad = {
  tl: [0.13 * PW, 0.317 * PH],
  tr: [0.525 * PW, 0.464 * PH],
  br: [0.525 * PW, 0.713 * PH],
  bl: [0.13 * PW, 0.562 * PH],
};

const MOMA_PROJ_ART_QUAD: Quad = {
  tl: [0.279 * PW, 0.382 * PH],
  tr: [0.854 * PW, 0.252 * PH],
  br: [0.854 * PW, 0.618 * PH],
  bl: [0.279 * PW, 0.75 * PH],
};

const MOMA_LED_ART_QUAD: Quad = {
  tl: [0.281 * PW, 0.47 * PH],
  tr: [0.761 * PW, 0.358 * PH],
  br: [0.761 * PW, 0.66 * PH],
  bl: [0.281 * PW, 0.768 * PH],
};

const MESH_SCRIM_QUAD: Quad = {
  tl: [0.184 * PW, 0.351 * PH],
  tr: [0.813 * PW, 0.478 * PH],
  br: [0.813 * PW, 0.848 * PH],
  bl: [0.184 * PW, 0.724 * PH],
};

const MESH_FLOOR_QUAD: Quad = {
  tl: [0.358 * PW, 0.834 * PH],
  tr: [0.812 * PW, 0.922 * PH],
  br: [0.626 * PW, 0.978 * PH],
  bl: [0.178 * PW, 0.888 * PH],
};

// Van Gogh 5 stacked isometric diamond layers (bottom=1 canvas .. top=5 hat)
const VANGOGH_LAYERS: { id: string; step: number; pts: string }[] = [
  { id: 'canvas', step: 1, pts: '117,706 577,682 395,895 28,806' },
  { id: 'bg', step: 2, pts: '161,553 577,562 393,781 28,684' },
  { id: 'jacket', step: 3, pts: '198,389 578,410 404,619 64,522' },
  { id: 'face', step: 4, pts: '244,214 581,252 413,455 99,355' },
  { id: 'hat', step: 5, pts: '339,7 584,90 443,277 143,181' },
];

function quadPoints(q: Quad): string {
  return `${q.tl[0]},${q.tl[1]} ${q.tr[0]},${q.tr[1]} ${q.br[0]},${q.br[1]} ${q.bl[0]},${q.bl[1]}`;
}

export function PlateLiveOverlay({
  work,
  lab,
  activePartId,
  hoveredPartId,
  visible,
  onPatchLab,
}: {
  work: WorkRecord;
  lab: LabState;
  activePartId: string | null;
  hoveredPartId: string | null;
  visible: boolean;
  onPatchLab: (patch: Partial<LabState>) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vgImgRef = useRef<HTMLImageElement | null>(null);
  const labRef = useRef(lab);
  labRef.current = lab;

  const isMomaLed =
    work.id === 'moma-unsupervised' &&
    work.parts.find(p => p.id === 'projector')?.verdict === 'refuted';

  // Load Van Gogh plate image for live optical viewing-distance loupe
  useEffect(() => {
    if (work.id !== 'vangogh-straw-hat') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = work.plateUrl;
    img.onload = () => {
      vgImgRef.current = img;
    };
  }, [work.id, work.plateUrl]);

  // Live 60fps Canvas 2D physics for Particle Mirror & Suspended Mesh
  useEffect(() => {
    if (!visible) return;
    if (work.id !== 'particle-mirror' && work.id !== 'mesh-projection') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = PW * dpr;
    canvas.height = PH * dpr;

    // Seeded particle swarm for Particle Mirror
    const particles = Array.from({ length: 340 }, (_, i) => {
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const s2 = Math.sin(i * 78.233) * 43758.5453;
      const r2 = s2 - Math.floor(s2);
      return {
        angle: (i / 340) * Math.PI * 2,
        r: r1,
        phase: r2 * Math.PI * 2,
        speed: 0.7 + r1 * 1.4,
        size: 1.4 + r2 * 2.1,
      };
    });

    // Seeded ribbons for Suspended Mesh feedback trails
    const ribbons = Array.from({ length: 18 }, (_, i) => ({
      x: 0.2 + ((i * 37) % 62) / 100,
      y: 0.24 + ((i * 23) % 52) / 100,
      hue: i % 3 === 0 ? '#55c6e8' : i % 3 === 1 ? '#f29559' : '#e8c568',
      phase: i * 0.9,
      rad: 14 + (i % 5) * 9,
    }));

    let raf = 0;
    let opticalEnergy = 1;
    let prevAction = labRef.current.visitorAction;
    let freezeTimer = 0;

    const render = (now: number) => {
      const t = reducedMotion ? 1.2 : now * 0.001;
      const cur = labRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, PW, PH);

      if (work.id === 'particle-mirror') {
        const route = getActiveParticleRoute(cur);
        const pcbOff = isPartBypassed(cur, 'p5');
        const ledOff = isPartBypassed(cur, 'p3');
        const camOff = isPartBypassed(cur, 'p4');

        if (cur.visitorAction !== prevAction) {
          if (cur.visitorAction === 'freeze') freezeTimer = 0;
          prevAction = cur.visitorAction;
        }
        if (cur.visitorAction === 'freeze') {
          freezeTimer = Math.min(1, freezeTimer + 0.025);
        } else {
          freezeTimer = Math.max(0, freezeTimer - 0.06);
        }

        // Compute target optical-flow visibility
        const targetEnergy =
          route === 'optical_flow'
            ? cur.visitorAction === 'wave'
              ? 1
              : 0.06
            : 1;
        opticalEnergy += (targetEnergy - opticalEnergy) * 0.08;

        // Affine transform directly onto isometric A1 screen bezel opening!
        const sw = 260;
        const sh = 220;
        const q = PARTICLE_SCREEN_QUAD;
        const ux = q.tr[0] - q.tl[0];
        const uy = q.tr[1] - q.tl[1];
        const vx = q.bl[0] - q.tl[0];
        const vy = q.bl[1] - q.tl[1];

        ctx.save();
        ctx.transform(ux / sw, uy / sw, vx / sh, vy / sh, q.tl[0], q.tl[1]);

        // Base matte LED cabinet surface
        ctx.fillStyle = pcbOff || ledOff ? '#111115' : '#17161c';
        ctx.fillRect(0, 0, sw, sh);

        // Micro dot grid
        ctx.fillStyle = pcbOff || ledOff ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.065)';
        for (let gy = 5; gy < sh; gy += 7) {
          for (let gx = 5; gx < sw; gx += 7) {
            ctx.fillRect(gx, gy, 1.8, 1.8);
          }
        }

        if (pcbOff || ledOff) {
          // Hardware power/signal loss state
          ctx.strokeStyle = 'rgba(0, 112, 243, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(10, 10, sw - 20, sh - 20);
          ctx.setLineDash([]);
        } else {
          // Determine whether figure is visible & waving
          const hasSensorInput = route === 'video_loop' || !camOff;
          const visitorPresent = route === 'video_loop' || cur.visitorAction !== 'step_out';
          const isWaving = route === 'video_loop' || cur.visitorAction === 'wave';
          const figureAlpha =
            !hasSensorInput || !visitorPresent
              ? 0
              : route === 'optical_flow'
                ? opticalEnergy
                : 1;

          // Subtle ambient floor light reflection inside bezel
          const bgGrad = ctx.createRadialGradient(132, 130, 8, 132, 130, 118);
          bgGrad.addColorStop(0, `rgba(218, 205, 240, ${(0.24 * Math.max(0.18, figureAlpha)).toFixed(2)})`);
          bgGrad.addColorStop(1, 'rgba(23, 22, 28, 0)');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, sw, sh);

          for (const p of particles) {
            if (figureAlpha < 0.08) {
              // Idle ambient grain when no visitor or unplugged camera
              const ix = ((p.phase * 97 + t * 8) % (sw - 16)) + 8;
              const iy = ((p.r * 190 + Math.sin(t + p.phase) * 5) % (sh - 16)) + 8;
              ctx.fillStyle = 'rgba(214, 208, 228, 0.16)';
              ctx.fillRect(ix, iy, 1.4, 1.4);
              continue;
            }

            let px = 132;
            let py = 115;
            const waveAmp = isWaving ? 1 : 0.06;
            const armLift = isWaving ? Math.sin(t * 4.4) * 14 : 0;
            const jitter = route === 'optical_flow' && !isWaving ? 16 : 3.2 * waveAmp;
            const dx = Math.sin(t * p.speed * 1.4 + p.phase) * jitter;
            const dy = Math.cos(t * p.speed + p.phase) * jitter;

            let edgeWeight = 1;
            if (p.r < 0.16) {
              // Head
              const a = p.angle * 3;
              const rad = 14 * Math.sqrt(p.r / 0.16);
              px = 132 + Math.cos(a) * rad;
              py = 52 + Math.sin(a) * rad * 1.15;
              edgeWeight = route === 'optical_flow' ? 0.55 : 1;
            } else if (p.r < 0.74) {
              // Torso & skirt
              const frac = (p.r - 0.16) / 0.58;
              const w = frac < 0.45 ? 25 + Math.sin(frac * 5) * 6 : 22 + (frac - 0.45) * 16;
              const sideFactor = Math.sin(p.angle * 11 + p.phase);
              px = 132 + sideFactor * w;
              py = 70 + frac * 115;
              // Optical flow emphasizes silhouette rim & dim static core
              edgeWeight = route === 'optical_flow' ? 0.35 + Math.abs(sideFactor) * 0.65 : 1;
            } else {
              // Raised waving right arm
              const frac = (p.r - 0.74) / 0.26;
              px = 152 + frac * 36 + armLift * frac * 0.65;
              py = 96 - frac * 44 + Math.cos(t * 4.4) * 5 * waveAmp * frac;
              edgeWeight = route === 'optical_flow' ? 1.25 : 1;
            }

            const a = Math.min(1, (0.36 + 0.62 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.phase))) * figureAlpha * edgeWeight);
            ctx.fillStyle =
              route === 'video_loop'
                ? `rgba(255, 224, 198, ${a.toFixed(2)})`
                : `rgba(248, 244, 255, ${a.toFixed(2)})`;
            ctx.fillRect(px + dx, py + dy, p.size, p.size);
          }
        }

        ctx.restore();
      } else if (work.id === 'mesh-projection') {
        const projOff = isPartBypassed(cur, 'projector');
        const camOff = isPartBypassed(cur, 'depth-cam');
        const tx = cur.scrimTransmittance;
        const speedMult = camOff
          ? 0.45
          : cur.meshVelocity === 'snap'
            ? 2.2
            : cur.meshVelocity === 'slow'
              ? 1
              : 0.2;

        // 1. Scrim feedback trails affine-mapped onto A2 hanging mesh
        const sw = 320;
        const sh = 240;
        const q = MESH_SCRIM_QUAD;
        const ux = q.tr[0] - q.tl[0];
        const uy = q.tr[1] - q.tl[1];
        const vx = q.bl[0] - q.tl[0];
        const vy = q.bl[1] - q.tl[1];

        ctx.save();
        ctx.transform(ux / sw, uy / sw, vx / sh, vy / sh, q.tl[0], q.tl[1]);

        if (projOff) {
          ctx.fillStyle = 'rgba(28, 27, 25, 0.72)';
          ctx.fillRect(0, 0, sw, sh);
        } else {
          // Dense scrim catches stronger image; sheer scrim passes more light through
          const imgRetention = 1.15 - tx * 0.75;
          const bloom = camOff ? 0.55 : cur.meshVelocity === 'snap' ? 1.35 : cur.meshVelocity === 'slow' ? 0.85 : 0.45;
          for (const rb of ribbons) {
            const rx = rb.x * sw + Math.sin(t * speedMult + rb.phase) * (14 * bloom);
            const ry = rb.y * sh + Math.cos(t * speedMult * 0.85 + rb.phase) * (10 * bloom);
            const r = rb.rad * bloom * imgRetention;
            const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, r);
            g.addColorStop(0, `${rb.hue}88`);
            g.addColorStop(1, `${rb.hue}00`);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(rx, ry, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        // 2. Transmitted luminous floor pool on A3 proportional to scrim transmittance
        ctx.save();
        const fq = MESH_FLOOR_QUAD;
        ctx.beginPath();
        ctx.moveTo(fq.tl[0], fq.tl[1]);
        ctx.lineTo(fq.tr[0], fq.tr[1]);
        ctx.lineTo(fq.br[0], fq.br[1]);
        ctx.lineTo(fq.bl[0], fq.bl[1]);
        ctx.closePath();
        ctx.clip();
        if (projOff) {
          ctx.fillStyle = 'rgba(30, 29, 27, 0.65)';
          ctx.fillRect(0, 0, PW, PH);
        } else {
          // Extra glow when sheer (>0.45), dimmed when dense (<0.45)
          const delta = (tx - 0.5) * 1.4;
          if (delta >= 0) {
            const g = ctx.createRadialGradient(300, 815, 18, 300, 815, 220);
            g.addColorStop(0, `rgba(255, 212, 145, ${(delta * 0.52).toFixed(2)})`);
            g.addColorStop(0.55, `rgba(110, 198, 228, ${(delta * 0.36).toFixed(2)})`);
            g.addColorStop(1, 'rgba(110, 198, 228, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 740, PW, 160);
          } else {
            ctx.fillStyle = `rgba(0, 0, 0, ${(Math.abs(delta) * 0.55).toFixed(2)})`;
            ctx.fillRect(0, 740, PW, 160);
          }
        }
        ctx.restore();
      }

      if (!reducedMotion) {
        raf = requestAnimationFrame(render);
      }
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [visible, work.id]);

  // Van Gogh optical viewing-distance loupe canvas renderer
  useEffect(() => {
    if (!visible || work.id !== 'vangogh-straw-hat') return;
    const canvas = loupeCanvasRef.current;
    const img = vgImgRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 112;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const drawLoupe = (source: HTMLImageElement) => {
      const distNorm = Math.max(0, Math.min(1, (lab.viewDistanceCm - 30) / 220));
      // Dramatic optical contrast: 4.4x crisp unblended macro at 30cm -> 1.35x soft optical fusion at 2.5m
      const zoomFactor = 4.4 - distNorm * 3.05;
      const blurPx = distNorm * 5.2;

      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#ededed';
      ctx.fillRect(0, 0, size, size);

      const srcW = source.naturalWidth / zoomFactor;
      const srcH = srcW;
      const sx = Math.max(0, Math.min(source.naturalWidth - srcW, lab.loupePos.x * source.naturalWidth - srcW / 2));
      const sy = Math.max(0, Math.min(source.naturalHeight - srcH, lab.loupePos.y * source.naturalHeight - srcH / 2));

      ctx.filter =
        blurPx > 0.15
          ? `blur(${blurPx.toFixed(2)}px) saturate(${(1 + distNorm * 0.14).toFixed(2)})`
          : 'contrast(1.16) saturate(1.12)';
      ctx.drawImage(source, sx, sy, srcW, srcH, 0, 0, size, size);
      ctx.filter = 'none';

      // At macro distance (<= 75cm), overlay subtle directional impasto stroke ticks
      if (lab.viewDistanceCm <= 80) {
        const tickAlpha = ((80 - lab.viewDistanceCm) / 50) * 0.55;
        ctx.strokeStyle = `rgba(0, 0, 0, ${tickAlpha.toFixed(2)})`;
        ctx.lineWidth = 1.1;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(size / 2 - 18 + i * 7, size / 2 + 12 + i * 3);
          ctx.lineTo(size / 2 - 8 + i * 7, size / 2 - 6 + i * 3);
          ctx.stroke();
        }
      }

      // Fine optical reticle crosshair
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(size / 2 - 8, size / 2);
      ctx.lineTo(size / 2 + 8, size / 2);
      ctx.moveTo(size / 2, size / 2 - 8);
      ctx.lineTo(size / 2, size / 2 + 8);
      ctx.stroke();
      ctx.restore();
    };

    if (img && img.complete && img.naturalWidth > 0) {
      drawLoupe(img);
    } else {
      const loader = new Image();
      loader.crossOrigin = 'anonymous';
      loader.src = work.plateUrl;
      loader.onload = () => {
        vgImgRef.current = loader;
        drawLoupe(loader);
      };
    }
  }, [visible, work.id, work.plateUrl, lab.viewDistanceCm, lab.loupePos.x, lab.loupePos.y]);

  // Universal signal dependency edges
  const partMap = useMemo(
    () => new Map(work.parts.map(p => [p.id, p])),
    [work.parts],
  );
  const edges = useMemo(() => getSignalEdges(work, lab), [work, lab]);
  const focusId = hoveredPartId || activePartId;

  // Direct manipulation: drag visitor distance right on MoMA floor slab
  const handleMomaDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const updateFromClient = (clientX: number, clientY: number) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;
      const nx = (clientX - box.left) / box.width;
      const ny = (clientY - box.top) / box.height;
      // Project pointer onto isometric normal vector: near (0.575, 0.722) -> far (0.790, 0.858)
      const ax = 0.575;
      const ay = 0.722;
      const dx = 0.79 - ax;
      const dy = 0.858 - ay;
      const lenSq = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((nx - ax) * dx + (ny - ay) * dy) / lenSq));
      const dist = Number((0.4 + t * 3.1).toFixed(1));
      onPatchLab({ visitorDistanceM: dist });
    };

    updateFromClient(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateFromClient(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Direct manipulation: drag Van Gogh optical viewing loupe across canvas
  const handleLoupeDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const updateFromClient = (clientX: number, clientY: number) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;
      const nx = Math.max(0.24, Math.min(0.78, (clientX - box.left) / box.width));
      const ny = Math.max(0.09, Math.min(0.72, (clientY - box.top) / box.height));
      onPatchLab({ loupePos: { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) } });
    };

    const onMove = (ev: PointerEvent) => updateFromClient(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (!visible) return null;

  // MoMA visitor floor coordinates along normal track
  const momaT = Math.max(0, Math.min(1, (lab.visitorDistanceM - 0.4) / 3.1));
  const momaFootX = 0.575 + momaT * (0.79 - 0.575);
  const momaFootY = 0.722 + momaT * (0.858 - 0.722);
  const momaShadowSeverity =
    !isMomaLed && !isPartBypassed(lab, 'projector') && lab.visitorDistanceM < 1.35
      ? Math.min(1, (1.35 - lab.visitorDistanceM) / 0.95)
      : 0;
  const momaArtQuad = isMomaLed ? MOMA_LED_ART_QUAD : MOMA_PROJ_ART_QUAD;
  const maskedPartId =
    lab.diagnoseMode && !lab.diagnoseSolved
      ? getDiagnoseSpec(work)?.maskedPartId || null
      : null;
  const maskedPart = maskedPartId ? partMap.get(maskedPartId) || null : null;

  return (
    <div ref={containerRef} className="plate-live-overlay">
      {/* Live Canvas 2D layer for isometric screens (Particle Mirror / Suspended Mesh) */}
      {(work.id === 'particle-mirror' || work.id === 'mesh-projection') && (
        <canvas ref={canvasRef} className="plate-live-canvas" aria-hidden="true" />
      )}

      {/* Technical architectural SVG layer (optical beams, shadows, peel masks, signal pulses) */}
      <svg
        data-non-icon="true"
        className="plate-live-svg"
        viewBox={`0 0 ${PW} ${PH}`}
        aria-hidden="true"
      >
        <defs>
          <clipPath id={`art-clip-${work.id}`}>
            <polygon points={quadPoints(momaArtQuad)} />
          </clipPath>
          <filter id="moma-shadow-soft" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
          <linearGradient id="moma-beam-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#171717" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#171717" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="mesh-beam-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#171717" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#55c6e8" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        {/* PLATE 01: Neutral architectural IR sensing cone (hidden during Diagnose to prevent spoiler!) */}
        {work.id === 'particle-mirror' && (
          <g>
            {!maskedPartId && getActiveParticleRoute(lab) !== 'video_loop' && !isPartBypassed(lab, 'p4') && (
              <polygon
                points="363,238 118,572 192,612"
                fill="rgba(0, 0, 0, 0.065)"
                stroke="rgba(0, 0, 0, 0.3)"
                strokeWidth="1.15"
                strokeDasharray="4 4"
              />
            )}
            {lab.visitorAction === 'step_out' && (
              <g>
                <rect
                  x="22"
                  y="550"
                  width="96"
                  height="245"
                  rx="8"
                  fill="rgba(243, 241, 234, 0.88)"
                />
                <ellipse
                  cx="64"
                  cy="778"
                  rx="26"
                  ry="11"
                  fill="none"
                  stroke="#a35200"
                  strokeWidth="1.4"
                  strokeDasharray="3 3"
                />
              </g>
            )}
          </g>
        )}

        {/* PLATE 02: MoMA projection cone, daylight wash, physically accurate lower-wall shadow, or LED alcove glow */}
        {work.id === 'moma-unsupervised' && (
          <g>
            {isPartBypassed(lab, 'projector') && (
              <polygon
                points={quadPoints(momaArtQuad)}
                fill={isMomaLed ? 'rgba(22, 22, 26, 0.88)' : 'rgba(235, 232, 224, 0.9)'}
              />
            )}

            {/* Projector hypothesis optical cone & daylight washout (neutral warm-ink rays, zero vermilion misuse) */}
            {!isMomaLed && !isPartBypassed(lab, 'projector') && (
              <g>
                {!maskedPartId && (
                  <>
                    <polygon
                      points={`277,212 ${momaArtQuad.tl[0]},${momaArtQuad.tl[1]} ${momaArtQuad.tr[0]},${momaArtQuad.tr[1]}`}
                      fill="url(#moma-beam-grad)"
                    />
                    <line x1="277" y1="212" x2={momaArtQuad.tl[0]} y2={momaArtQuad.tl[1]} stroke="rgba(0, 0, 0,0.3)" strokeWidth="1.1" strokeDasharray="4 4" />
                    <line x1="277" y1="212" x2={momaArtQuad.tr[0]} y2={momaArtQuad.tr[1]} stroke="rgba(0, 0, 0,0.3)" strokeWidth="1.1" strokeDasharray="4 4" />
                  </>
                )}

                {lab.ambientLux === 'daylight' && (
                  <polygon points={quadPoints(momaArtQuad)} fill="rgba(248, 247, 243, 0.34)" />
                )}

                {/* Physically accurate downward-cast shadow falling onto the LOWER portion of the artwork */}
                {momaShadowSeverity > 0 && (
                  <g clipPath={`url(#art-clip-${work.id})`}>
                    <g
                      transform={`translate(${momaFootX * PW - 18}, ${644 - momaShadowSeverity * 26}) scale(${0.66 + momaShadowSeverity * 0.24})`}
                      opacity={0.38 + momaShadowSeverity * 0.42}
                      filter="url(#moma-shadow-soft)"
                    >
                      <path
                        d="M0,-148 C13,-148 21,-136 20,-121 C20,-112 15,-105 11,-101 C22,-97 32,-88 35,-72 C38,-50 38,-14 42,26 C44,48 47,70 49,92 L-49,92 C-47,70 -44,48 -42,26 C-38,-14 -38,-50 -35,-72 C-32,-88 -22,-97 -11,-101 C-15,-105 -20,-112 -20,-121 C-21,-136 -13,-148 0,-148 Z"
                        fill="#0a0a0a"
                      />
                    </g>
                    {!maskedPartId && (
                      <line
                        x1="277"
                        y1="212"
                        x2={momaFootX * PW - 12}
                        y2={momaFootY * PH - 96}
                        stroke="rgba(0, 0, 0, 0.48)"
                        strokeWidth="1.3"
                        strokeDasharray="3 3"
                      />
                    )}
                  </g>
                )}
              </g>
            )}

            {/* Verified LED wall: self-emissive inner alcove bounce + zero shadow */}
            {isMomaLed && !isPartBypassed(lab, 'projector') && (
              <g>
                <polygon
                  points="80,180 398,74 398,386 80,504"
                  fill="rgba(72, 165, 224, 0.08)"
                />
                <line
                  x1="209"
                  y1="200"
                  x2="429"
                  y2="277"
                  stroke="#107d32"
                  strokeWidth="1.7"
                  strokeDasharray="5 4"
                  className="signal-pulse-line"
                />
              </g>
            )}

            {/* Floor distance caliper rail & live visitor position indicator */}
            <g>
              <line
                x1={0.575 * PW}
                y1={0.722 * PH}
                x2={0.79 * PW}
                y2={0.858 * PH}
                stroke="rgba(0, 0, 0, 0.34)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <circle
                cx={(0.575 + ((1.35 - 0.4) / 3.1) * (0.79 - 0.575)) * PW}
                cy={(0.722 + ((1.35 - 0.4) / 3.1) * (0.858 - 0.722)) * PH}
                r="3.2"
                fill={isMomaLed ? '#107d32' : '#0070f3'}
              />
              {Math.abs(lab.visitorDistanceM - 2.3) > 0.25 && (
                <g opacity="0.86">
                  <line
                    x1={momaFootX * PW}
                    y1={momaFootY * PH}
                    x2={momaFootX * PW}
                    y2={momaFootY * PH - 96}
                    stroke={momaShadowSeverity > 0 ? '#0070f3' : '#107d32'}
                    strokeWidth="1.8"
                  />
                  <circle
                    cx={momaFootX * PW}
                    cy={momaFootY * PH - 103}
                    r="6.5"
                    fill={momaShadowSeverity > 0 ? '#0070f3' : '#107d32'}
                  />
                </g>
              )}
            </g>
          </g>
        )}

        {/* PLATE 03: Suspended Mesh angled projection & clean downward transmitted spill */}
        {work.id === 'mesh-projection' && !isPartBypassed(lab, 'projector') && (
          <g>
            <polygon
              points={`251,95 ${MESH_SCRIM_QUAD.tl[0]},${MESH_SCRIM_QUAD.tl[1]} ${MESH_SCRIM_QUAD.tr[0]},${MESH_SCRIM_QUAD.tr[1]}`}
              fill="url(#mesh-beam-grad)"
            />
            <polygon
              points={`${MESH_SCRIM_QUAD.bl[0]},${MESH_SCRIM_QUAD.bl[1]} ${MESH_SCRIM_QUAD.br[0]},${MESH_SCRIM_QUAD.br[1]} ${MESH_FLOOR_QUAD.tr[0]},${MESH_FLOOR_QUAD.tr[1]} ${MESH_FLOOR_QUAD.bl[0]},${MESH_FLOOR_QUAD.bl[1]}`}
              fill={`rgba(235, 198, 128, ${(lab.scrimTransmittance * 0.2).toFixed(2)})`}
            />
          </g>
        )}

        {/* PLATE 04: Van Gogh interactive build-order layer peels */}
        {work.id === 'vangogh-straw-hat' && (
          <g>
            {VANGOGH_LAYERS.map(layer => {
              const hidden =
                layer.step > lab.layerStep ||
                lab.hiddenLayers.includes(layer.id) ||
                isPartBypassed(lab, layer.id);
              if (!hidden) return null;
              return (
                <polygon
                  key={layer.id}
                  points={layer.pts}
                  fill="rgba(243, 241, 234, 0.9)"
                  stroke="rgba(0, 0, 0, 0.22)"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
              );
            })}
          </g>
        )}

        {/* Universal Signal & Functional Dependency Flow Lines (hidden for masked Diagnose parts) */}
        <g className="signal-flow-group">
          {edges.map(edge => {
            if (maskedPartId && (edge.from === maskedPartId || edge.to === maskedPartId)) return null;
            const a = partMap.get(edge.from);
            const b = partMap.get(edge.to);
            if (!a || !b) return null;
            const x1 = a.anchor.x * PW;
            const y1 = a.anchor.y * PH;
            const x2 = b.anchor.x * PW;
            const y2 = b.anchor.y * PH;
            const broken = isPartBypassed(lab, edge.from) || isPartBypassed(lab, edge.to);
            const related = !focusId || focusId === edge.from || focusId === edge.to;
            if (!related && !broken) return null;
            const col = broken
              ? '#cb2a2f'
              : edge.kind === 'layer'
                ? '#107d32'
                : '#171717';
            return (
              <g key={`${edge.from}-${edge.to}`} opacity={broken ? 0.85 : focusId ? 0.56 : 0.26}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={col}
                  strokeWidth={broken ? 1.8 : 1.35}
                  strokeDasharray={broken ? '2 5' : '6 5'}
                  className={broken ? '' : 'signal-pulse-line'}
                />
                {broken && (
                  <g transform={`translate(${(x1 + x2) / 2}, ${(y1 + y2) / 2})`}>
                    <circle r="8" fill="#ffffff" stroke="#cb2a2f" strokeWidth="1.5" />
                    <line x1="-3.5" y1="-3.5" x2="3.5" y2="3.5" stroke="#cb2a2f" strokeWidth="1.6" />
                    <line x1="3.5" y1="-3.5" x2="-3.5" y2="3.5" stroke="#cb2a2f" strokeWidth="1.6" />
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Blocker #1 Fix: Opaque architectural Mystery Blind-Box Mask covering masked hardware in Diagnose mode! */}
        {maskedPart && work.category !== 'Painting' && (
          <g>
            <rect
              x={Math.max(10, maskedPart.anchor.box.x0 * PW - 10)}
              y={Math.max(10, maskedPart.anchor.box.y0 * PH - 10)}
              width={Math.max(76, (maskedPart.anchor.box.x1 - maskedPart.anchor.box.x0) * PW + 20)}
              height={Math.max(66, (maskedPart.anchor.box.y1 - maskedPart.anchor.box.y0) * PH + 20)}
              rx="10"
              fill="#ededed"
              stroke="#171717"
              strokeWidth="1.6"
              strokeDasharray="5 4"
            />
            <circle
              cx={((maskedPart.anchor.box.x0 + maskedPart.anchor.box.x1) / 2) * PW}
              cy={((maskedPart.anchor.box.y0 + maskedPart.anchor.box.y1) / 2) * PH}
              r="18"
              fill="#171717"
            />
            <text
              x={((maskedPart.anchor.box.x0 + maskedPart.anchor.box.x1) / 2) * PW}
              y={((maskedPart.anchor.box.y0 + maskedPart.anchor.box.y1) / 2) * PH + 6}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="19"
              fontWeight="600"
              fontFamily="ui-monospace, monospace"
            >
              ?
            </text>
          </g>
        )}

        {/* Bypassed part markers right on the plate */}
        {lab.bypassedParts.map(pid => {
          const p = partMap.get(pid);
          if (!p) return null;
          const cx = p.anchor.x * PW;
          const cy = p.anchor.y * PH;
          return (
            <g key={`off-${pid}`} transform={`translate(${cx}, ${cy})`}>
              <circle r="14" fill="rgba(255, 255, 255, 0.9)" stroke="#cb2a2f" strokeWidth="1.8" strokeDasharray="3 2" />
              <line x1="-5" y1="-5" x2="5" y2="5" stroke="#cb2a2f" strokeWidth="1.8" />
              <line x1="5" y1="-5" x2="-5" y2="5" stroke="#cb2a2f" strokeWidth="1.8" />
            </g>
          );
        })}
      </svg>

      {/* Interactive direct-manipulation handle on MoMA floor slab */}
      {work.id === 'moma-unsupervised' && (
        <button
          type="button"
          className={`plate-drag-handle is-moma ${momaShadowSeverity > 0 ? 'is-warning' : ''}`}
          style={{
            left: `${momaFootX * 100}%`,
            top: `${momaFootY * 100}%`,
          }}
          aria-label={`Drag visitor distance: ${lab.visitorDistanceM.toFixed(1)} meters`}
          onPointerDown={handleMomaDragStart}
        >
          <span className="plate-drag-dot" />
          <span className="plate-drag-readout">{lab.visitorDistanceM.toFixed(1)} m</span>
        </button>
      )}

      {/* Interactive draggable Optical Viewing-Distance Loupe on Van Gogh */}
      {work.id === 'vangogh-straw-hat' && (
        <div
          className="plate-loupe"
          role="slider"
          tabIndex={0}
          aria-label={`Optical viewing loupe at ${lab.viewDistanceCm} centimeters`}
          aria-valuemin={30}
          aria-valuemax={250}
          aria-valuenow={lab.viewDistanceCm}
          style={{
            left: `${lab.loupePos.x * 100}%`,
            top: `${lab.loupePos.y * 100}%`,
          }}
          onPointerDown={handleLoupeDragStart}
        >
          <canvas ref={loupeCanvasRef} className="plate-loupe-canvas" />
          <span className="plate-loupe-tag">
            {lab.viewDistanceCm < 100 ? `${lab.viewDistanceCm} cm` : `${(lab.viewDistanceCm / 100).toFixed(1)} m`}
            {' · '}
            {lab.viewDistanceCm <= 75 ? 'Strokes' : lab.viewDistanceCm >= 175 ? 'Fused' : 'Blending'}
          </span>
        </div>
      )}
    </div>
  );
}
