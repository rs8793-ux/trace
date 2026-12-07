// The labels and leader lines drawn over the exploded illustration.
// Labels are measured after each render so every leader ends exactly at its label.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ExplodedPart } from "@/lib/domain";
import { layoutCallouts, leaderDash, type Point } from "./callouts";

export function CalloutLayer({ points, width, height, middle, parts, selected, onSelect }: {
  points: Point[]; width: number; height: number; middle?: number; parts: ExplodedPart[]; selected: string | null; onSelect: (id: string) => void;
}) {
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const [widths, setWidths] = useState<Record<string, number>>({});
  const callouts = useMemo(() => width && height ? layoutCallouts(points, width, height, { middle, widths }) : [], [points, width, height, middle, widths]);
  const byId = new Map(parts.map(part => [part.id, part]));
  // When labels enter together (the report opening), they arrive top to bottom with shrinking gaps.
  const order = new Map([...callouts].sort((a, b) => a.ly - b.ly).map((callout, index) => [callout.id, Math.round(170 * (1 - Math.pow(0.8, index)))]));

  useLayoutEffect(() => {
    const measured: Record<string, number> = {};
    let changed = false;
    for (const [id, label] of labels.current) {
      measured[id] = label.offsetWidth;
      if (Math.abs((widths[id] ?? -10) - label.offsetWidth) > 1) changed = true;
    }
    if (changed) setWidths(measured);
  });

  return <>
    <svg className="callout-lines" aria-hidden="true">
      {callouts.map(callout => <line key={callout.id} x1={callout.px} y1={callout.py} x2={callout.ex} y2={callout.ey} strokeDasharray={leaderDash(byId.get(callout.id)?.evidence || "")} className={selected === callout.id ? "active" : ""}/>)}
      {callouts.map(callout => <circle key={`${callout.id}-dot`} cx={callout.px} cy={callout.py} r={2.5} className={selected === callout.id ? "active" : ""}/>)}
    </svg>
    {callouts.map(callout => {
      const part = byId.get(callout.id);
      return <button key={callout.id} type="button" ref={element => { if (element) labels.current.set(callout.id, element); else labels.current.delete(callout.id); }}
        className={`callout-label ${callout.side} ${part?.evidence || ""} ${selected === callout.id ? "active" : ""}`} style={{ left: callout.lx, top: callout.ly, ["--delay" as string]: `${order.get(callout.id) || 0}ms` }}
        onClick={() => onSelect(callout.id)} aria-pressed={selected === callout.id} title={part?.name}>{part?.name}</button>;
    })}
  </>;
}
