import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';

const T = COPY.tutor;

export function LiveBuildPreview({ mode }: { mode: 'optical' | 'depth' | 'fluid' | 'scrim' }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean; speed: number; lastMove: number }>({
    x: 0.5,
    y: 0.5,
    active: false,
    speed: 0,
    lastMove: 0,
  });
  const [interacted, setInteracted] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 360;
    const h = 152;
    canvas.width = w;
    canvas.height = h;

    const particles = Array.from({ length: 210 }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: 0,
      vy: 0,
      ox: ((i * 37) % 100) / 100 - 0.5,
      oy: ((i * 53) % 100) / 100 - 0.5,
      r: 1.2 + (i % 3) * 0.65,
      phase: i * 0.6,
    }));

    let raf = 0;
    let t = 0;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      t += 0.025;
      const pState = pointerRef.current;
      const idleSec = (performance.now() - pState.lastMove) / 1000;
      const cx = pState.active ? pState.x * w : w * (0.5 + Math.sin(t * 0.7) * 0.2);
      const cy = pState.active ? pState.y * h : h * (0.52 + Math.cos(t * 0.9) * 0.14);

      if (mode === 'optical' || mode === 'depth') {
        ctx.fillStyle = '#141417';
        ctx.fillRect(0, 0, w, h);

        const energy =
          mode === 'depth'
            ? 1
            : pState.active
              ? Math.max(0.08, Math.min(1, 1 - Math.max(0, idleSec - 0.35) * 0.9))
              : 0.85;

        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          const isHead = i < 36;
          const tx = cx + (isHead ? pt.ox * 28 : pt.ox * 58);
          const ty = cy + (isHead ? -32 + pt.oy * 26 : 12 + pt.oy * 68);
          pt.vx = (pt.vx + (tx - pt.x) * 0.085) * 0.82;
          pt.vy = (pt.vy + (ty - pt.y) * 0.085) * 0.82;
          pt.x += pt.vx + Math.sin(t + pt.phase) * 0.35;
          pt.y += pt.vy + Math.cos(t + pt.phase) * 0.35;

          const alpha = energy * (0.45 + 0.5 * Math.sin(t * 1.6 + pt.phase));
          ctx.fillStyle = `rgba(244, 242, 236, ${Math.max(0.06, alpha).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (mode === 'fluid') {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#0f5f9e');
        bg.addColorStop(0.55, '#1988c9');
        bg.addColorStop(1, '#d8b44c');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        for (let i = 0; i < 18; i++) {
          const bx = w * (0.15 + ((i * 29) % 70) / 100) + Math.sin(t * 0.7 + i) * 28 + (cx - w / 2) * 0.22;
          const by = h * (0.2 + ((i * 41) % 60) / 100) + Math.cos(t * 0.6 + i) * 22 + (cy - h / 2) * 0.22;
          const rad = 28 + (i % 4) * 14;
          const g = ctx.createRadialGradient(bx, by, 3, bx, by, rad);
          const isGold = i % 3 === 0;
          g.addColorStop(0, isGold ? 'rgba(248, 214, 92, 0.72)' : 'rgba(22, 134, 214, 0.65)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(bx, by, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = 'rgba(20, 20, 23, 0.16)';
        ctx.fillRect(0, 0, w, h);
        const rad = 16 + Math.min(24, pState.speed * 0.8);
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        g.addColorStop(0, 'rgba(110, 212, 240, 0.85)');
        g.addColorStop(0.55, 'rgba(242, 168, 92, 0.45)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
        pState.speed *= 0.86;
      }
    };

    tick();
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const dx = (nx - pointerRef.current.x) * 360;
    const dy = (ny - pointerRef.current.y) * 152;
    pointerRef.current = {
      x: nx,
      y: ny,
      active: true,
      speed: Math.hypot(dx, dy),
      lastMove: performance.now(),
    };
    if (!interacted) setInteracted(true);
  };

  const badgeText =
    mode === 'optical'
      ? interacted
        ? T.previewOpticalActive
        : T.previewOpticalIdle
      : mode === 'depth'
        ? T.previewDepth
        : mode === 'fluid'
          ? T.previewFluid
          : T.previewScrim;

  return (
    <div className="tutor-live-preview">
      <canvas
        ref={canvasRef}
        className="tutor-live-canvas"
        onPointerMove={handleMove}
        onPointerLeave={() => {
          pointerRef.current.active = false;
        }}
      />
      <span className="tutor-live-badge">{badgeText}</span>
    </div>
  );
}
