import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COPY } from '../copy';
import { getDiagnoseSpec, isPartBypassed, type LabState } from '../lab/labModel';
import { PlateLiveOverlay } from '../lab/PlateLiveOverlay';
import type { EvidenceKind, StageMode, WorkPart, WorkRecord } from '../types';

interface LabelSlot {
  part: WorkPart;
  side: 'left' | 'right';
  labelY: number;
}

function solveLabelSlots(parts: WorkPart[]): LabelSlot[] {
  const layoutSide = (side: 'left' | 'right'): LabelSlot[] => {
    const items = parts
      .filter(p => p.anchor.side === side)
      .sort((a, b) => a.anchor.y - b.anchor.y);
    const minGap = 0.12;
    const minY = 0.08;
    const maxY = 0.92;
    const ys = items.map(p => Math.max(minY, Math.min(maxY, p.anchor.y)));

    for (let i = 1; i < ys.length; i++) {
      if (ys[i] - ys[i - 1] < minGap) {
        ys[i] = ys[i - 1] + minGap;
      }
    }
    if (ys.length > 0 && ys[ys.length - 1] > maxY) {
      const shift = ys[ys.length - 1] - maxY;
      for (let i = 0; i < ys.length; i++) ys[i] -= shift;
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i + 1] - ys[i] < minGap) ys[i] = ys[i + 1] - minGap;
      }
    }

    return items.map((part, idx) => ({
      part,
      side,
      labelY: Math.max(minY, Math.min(maxY, ys[idx])),
    }));
  };

  return [...layoutSide('left'), ...layoutSide('right')];
}

function evidenceDash(ev: EvidenceKind): string | undefined {
  if (ev === 'inferred') return '5 3.5';
  if (ev === 'user_provided') return '1.8 3.2';
  return undefined;
}

function evidenceStroke(ev: EvidenceKind): string {
  if (ev === 'inferred') return '#a35200'; // Geist Amber 900 — Inferred
  if (ev === 'user_provided') return '#107d32'; // Geist Green 900 — Verified
  return '#171717'; // Geist Gray 1000 — Observed
}

export function ExplodedPlateStage({
  work,
  mode,
  reveal,
  zoom,
  calibrating,
  activePartId,
  hoveredPartId,
  lab,
  accentColor = '#0070f3',
  darkPlateFrame = false,
  onSelectPart,
  onHoverPart,
  onUpdateAnchor,
  onPatchLab,
}: {
  work: WorkRecord;
  mode: StageMode;
  reveal: number;
  zoom: number;
  calibrating: boolean;
  activePartId: string | null;
  hoveredPartId: string | null;
  lab?: LabState;
  accentColor?: string;
  darkPlateFrame?: boolean;
  onSelectPart: (partId: string) => void;
  onHoverPart: (partId: string | null) => void;
  onUpdateAnchor?: (partId: string, x: number, y: number, side: 'left' | 'right') => void;
  onPatchLab?: (patch: Partial<LabState>) => void;
}) {
  const plateRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<{
    partId: string;
    x: number;
    y: number;
    side: 'left' | 'right';
  } | null>(null);

  const effectiveReveal = mode === 'photo' ? 0 : Math.max(0, Math.min(1, reveal));

  // Preload alternate verified plate so overturning a hypothesis swaps the 2D drawing immediately
  useEffect(() => {
    const alt = work.verifiedPlateUrl && work.verifiedPlateUrl !== work.plateUrl
      ? work.verifiedPlateUrl
      : work.originalPlateUrl && work.originalPlateUrl !== work.plateUrl
        ? work.originalPlateUrl
        : null;
    if (!alt) return;
    const pre = new Image();
    pre.src = alt;
  }, [work.plateUrl, work.verifiedPlateUrl, work.originalPlateUrl]);
  const showCallouts = mode === 'exploded' && effectiveReveal >= 0.42;
  const calloutOpacity = showCallouts ? Math.min(1, (effectiveReveal - 0.42) / 0.32) : 0;

  const displayParts = useMemo(() => {
    if (!dragging) return work.parts;
    return work.parts.map(p =>
      p.id === dragging.partId
        ? { ...p, anchor: { ...p.anchor, x: dragging.x, y: dragging.y, side: dragging.side } }
        : p,
    );
  }, [work.parts, dragging]);

  const slots = useMemo(() => solveLabelSlots(displayParts), [displayParts]);
  const focusId = hoveredPartId || activePartId;
  const focusedPart = displayParts.find(p => p.id === focusId) || null;
  const maskedPartId =
    lab && lab.diagnoseMode && !lab.diagnoseSolved
      ? getDiagnoseSpec(work)?.maskedPartId || null
      : null;

  const panTransform = useMemo(() => {
    if (zoom <= 1.01 || !focusedPart || mode !== 'exploded') {
      return 'translate3d(0, 0, 0) scale(1)';
    }
    const dx = (0.5 - focusedPart.anchor.x) * 44 * (zoom - 1);
    const dy = (0.5 - focusedPart.anchor.y) * 44 * (zoom - 1);
    return `translate3d(${dx.toFixed(2)}%, ${dy.toFixed(2)}%, 0) scale(${zoom})`;
  }, [zoom, focusedPart, mode]);

  const pointFromEvent = useCallback((e: React.PointerEvent) => {
    const el = plateRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.04, Math.min(0.96, (e.clientY - rect.top) / rect.height));
    return { x, y, side: (x < 0.5 ? 'left' : 'right') as 'left' | 'right' };
  }, []);

  const handlePinPointerDown = (e: React.PointerEvent, part: WorkPart) => {
    if (!calibrating) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDragging({
      partId: part.id,
      x: part.anchor.x,
      y: part.anchor.y,
      side: part.anchor.side,
    });
    onSelectPart(part.id);
  };

  const handlePinPointerMove = (e: React.PointerEvent) => {
    if (!dragging || !calibrating) return;
    const pt = pointFromEvent(e);
    if (!pt) return;
    setDragging(prev => (prev ? { ...prev, ...pt } : null));
  };

  const handlePinPointerUp = () => {
    if (!dragging || !calibrating) return;
    const done = dragging;
    setDragging(null);
    onUpdateAnchor?.(done.partId, Number(done.x.toFixed(3)), Number(done.y.toFixed(3)), done.side);
  };

  const PW = 600;
  const PH = 900;
  const MARGIN = 230;

  return (
    <div
      className={`plate-stage ${darkPlateFrame ? 'plate-stage--framed-dark' : ''} ${calibrating ? 'is-calibrating-grid' : ''}`}
      onPointerMove={handlePinPointerMove}
      onPointerUp={handlePinPointerUp}
    >
      <div className="plate-stage-viewport" style={{ transform: panTransform }}>
        {/* Original Photograph Layer */}
        <div
          className="plate-photo-layer"
          style={{
            opacity: mode === 'photo' ? 1 : Math.max(0, 1 - effectiveReveal * 1.45),
            pointerEvents: mode === 'photo' ? 'auto' : 'none',
            transform: `scale(${1 - effectiveReveal * 0.025})`,
          }}
        >
          <div className="plate-photo-frame">
            <img src={work.photoUrl} alt={work.title} className="plate-photo-img" draggable={false} />
            {work.photoAnnotations.map(ann => {
              const isFocus = focusId === ann.partId;
              return (
                <button
                  key={ann.id}
                  type="button"
                  className={`photo-pin ${isFocus ? 'is-active' : ''} is-${ann.evidence}`}
                  style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}
                  onClick={() => onSelectPart(ann.partId)}
                  onMouseEnter={() => onHoverPart(ann.partId)}
                  onMouseLeave={() => onHoverPart(null)}
                  aria-label={ann.label}
                >
                  <span className="photo-pin-dot" />
                  <span className="photo-pin-tag">{ann.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Seamless Print-Merged Architectural Plate + Three-Tier Vector Leaders */}
        <div
          className="plate-exploded-layer"
          style={{
            opacity: mode === 'photo' ? 0 : Math.min(1, effectiveReveal * 1.35),
            pointerEvents: mode === 'exploded' ? 'auto' : 'none',
            transform: `translateY(${(1 - effectiveReveal) * 12}px) scale(${0.975 + effectiveReveal * 0.025})`,
          }}
        >
          <div className="plate-canvas-wrap">
            <div ref={plateRef} className="plate-img-box">
              <img
                src={work.plateUrl}
                alt={work.explodedTitle}
                className="plate-drawing-img"
                draggable={false}
              />

              {/* Live Explorable Physics, Optical Beams, Signal Flow & Direct Manipulation */}
              {lab && onPatchLab && (
                <PlateLiveOverlay
                  work={work}
                  lab={lab}
                  activePartId={activePartId}
                  hoveredPartId={hoveredPartId}
                  visible={mode === 'exploded' && effectiveReveal >= 0.48}
                  onPatchLab={onPatchLab}
                />
              )}

              {/* Calibration bounding box shown ONLY during Edit anchors mode (strict Vermilion discipline!) */}
              {calibrating && focusedPart && showCallouts && (
                <div
                  className="plate-part-highlight"
                  style={{
                    left: `${focusedPart.anchor.box.x0 * 100}%`,
                    top: `${focusedPart.anchor.box.y0 * 100}%`,
                    width: `${(focusedPart.anchor.box.x1 - focusedPart.anchor.box.x0) * 100}%`,
                    height: `${(focusedPart.anchor.box.y1 - focusedPart.anchor.box.y0) * 100}%`,
                    borderColor: accentColor,
                  }}
                  aria-hidden="true"
                />
              )}
            </div>

            {/* Crisp SVG leader overlay (non-icon technical diagram) */}
            <svg
              data-non-icon="true"
              className="plate-callouts-svg"
              viewBox={`${-MARGIN} 0 ${PW + MARGIN * 2} ${PH}`}
              style={{ opacity: calloutOpacity }}
              aria-hidden="true"
            >
              {slots.map(({ part, side, labelY }) => {
                const ax = part.anchor.x * PW;
                const ay = part.anchor.y * PH;
                const ly = labelY * PH;
                const edgeX = side === 'left' ? -14 : PW + 14;
                const kneeX = side === 'left' ? Math.min(ax - 24, 16) : Math.max(ax + 24, PW - 16);
                const isActive = focusId === part.id;
                const isSecondaryContext = part.id === 'floor' || part.id === 'p6' || part.id === 'canvas';
                // 3-tier hierarchy: Active = 1.0, Related sibling = 0.74, Secondary spatial ref = 0.54
                const tierOpacity = isActive ? 1 : focusId ? (isSecondaryContext ? 0.54 : 0.74) : 0.9;

                // Unified color grammar matching 3D: Verified stays jade even when active
                const evCol = evidenceStroke(part.evidence);
                const strokeCol =
                  part.evidence === 'user_provided' ? evCol : isActive ? accentColor : evCol;
                const dash = evidenceDash(part.evidence);

                return (
                  <g
                    key={part.id}
                    className={`callout-group ${isActive ? 'is-active' : ''}`}
                    style={{ opacity: tierOpacity }}
                  >
                    <polyline
                      points={`${ax},${ay} ${kneeX},${ly} ${edgeX},${ly}`}
                      fill="none"
                      stroke={strokeCol}
                      strokeWidth={isActive ? 2.1 : 1.3}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle
                      cx={ax}
                      cy={ay}
                      r={isActive ? 9 : 6.2}
                      fill="#fafafa"
                      fillOpacity={0.95}
                    />
                    <circle
                      cx={ax}
                      cy={ay}
                      r={isActive ? 5.2 : 3.8}
                      fill={part.evidence === 'inferred' && !isActive ? '#fafafa' : strokeCol}
                      stroke={strokeCol}
                      strokeWidth={1.9}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Accessible interactive pins + aligned callout labels */}
            {showCallouts && (
              <div className="plate-interactive-layer" style={{ opacity: calloutOpacity }}>
                <div className="plate-pins-overlay">
                  {displayParts.map(part => {
                    const isActive = focusId === part.id;
                    return (
                      <button
                        key={part.id}
                        type="button"
                        className={`plate-pin-hit ${isActive ? 'is-active' : ''} ${calibrating ? 'is-calibrating' : ''}`}
                        style={{
                          left: `${part.anchor.x * 100}%`,
                          top: `${part.anchor.y * 100}%`,
                        }}
                        aria-label={`${part.code} ${part.name}`}
                        onPointerDown={e => handlePinPointerDown(e, part)}
                        onClick={() => onSelectPart(part.id)}
                        onMouseEnter={() => onHoverPart(part.id)}
                        onMouseLeave={() => onHoverPart(null)}
                      >
                        <span className="plate-pin-mobile-code">{part.code}</span>
                      </button>
                    );
                  })}
                </div>

                {slots.map(({ part, side, labelY }) => {
                  const isActive = focusId === part.id;
                  const isSecondaryContext = part.id === 'floor' || part.id === 'p6' || part.id === 'canvas';
                  const tierClass = isActive
                    ? 'is-active'
                    : focusId
                      ? isSecondaryContext
                        ? 'is-tier-low'
                        : 'is-tier-mid'
                      : '';
                  const isBypassed = Boolean(lab && isPartBypassed(lab, part.id));
                  const isMasked = maskedPartId === part.id;
                  const displayName = isMasked ? COPY.lab.diagnoseMaskedName : part.name;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      className={`plate-callout-btn is-${side} is-${part.evidence} ${tierClass} ${isBypassed ? 'is-bypassed' : ''} ${isMasked ? 'is-masked' : ''}`}
                      style={{ top: `${labelY * 100}%` }}
                      onClick={() => onSelectPart(part.id)}
                      onMouseEnter={() => onHoverPart(part.id)}
                      onMouseLeave={() => onHoverPart(null)}
                    >
                      <span className="callout-ev-dot" aria-hidden="true" />
                      <span className="callout-code">{part.code}</span>
                      <span className="callout-name">{displayName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live drag coordinate pill — ONLY shown during Edit anchors mode */}
      {calibrating && (dragging || focusedPart) && (
        <div className="plate-coord-readout" aria-live="polite">
          <span>{dragging ? work.parts.find(p => p.id === dragging.partId)?.code : focusedPart?.code}</span>
          <span>
            x {(dragging ? dragging.x : focusedPart!.anchor.x).toFixed(3)} · y{' '}
            {(dragging ? dragging.y : focusedPart!.anchor.y).toFixed(3)}
          </span>
        </div>
      )}
    </div>
  );
}
