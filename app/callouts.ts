// Part-name callouts beside a drawing, like a technical exploded view: labels sit in two columns at
// the edges and a leader line joins each one to its part. Everything is in pixels.
export type Point = { id: string; x: number; y: number };
// (px, py) is the part, (lx, ly) the label's outer edge and middle, (ex, ey) where the leader meets the label.
export type Callout = { id: string; px: number; py: number; lx: number; ly: number; ex: number; ey: number; side: "left" | "right" };

type Options = { inset?: number; gap?: number; labelHeight?: number; middle?: number; widths?: Record<string, number> };
const GUESS_WIDTH = 110; // until the browser has measured the label

export function layoutCallouts(points: Point[], width: number, height: number, { inset = 10, gap = 30, labelHeight = 24, middle = width / 2, widths = {} }: Options = {}): Callout[] {
  // Each part goes to its own side; then the parts nearest the middle move across until both columns are even.
  const left = points.filter(point => point.x < middle), right = points.filter(point => point.x >= middle);
  const moveNearest = (from: Point[], to: Point[]) => {
    const nearest = [...from].sort((a, b) => Math.abs(a.x - middle) - Math.abs(b.x - middle))[0];
    if (!nearest || Math.abs(nearest.x - middle) > width * 0.22) return false;
    from.splice(from.indexOf(nearest), 1);
    to.push(nearest);
    return true;
  };
  while (Math.abs(left.length - right.length) > 1 && (left.length > right.length ? moveNearest(left, right) : moveNearest(right, left)));

  const half = labelHeight / 2;
  const column = (list: Point[], side: "left" | "right"): Callout[] => {
    const span = (id: string) => { const w = widths[id] || GUESS_WIDTH; return side === "left" ? [inset, inset + w] : [width - inset - w, width - inset]; };
    // A label that would sit on top of its own part goes just above it instead.
    const wanted = list.map(point => {
      const [x0, x1] = span(point.id);
      return { point, y: point.x > x0 - 6 && point.x < x1 + 6 ? point.y - half - 10 : point.y };
    }).sort((a, b) => a.y - b.y);
    const ys = wanted.map(item => item.y);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + gap : inset + half);
    for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i < ys.length - 1 ? ys[i + 1] - gap : height - inset - half);
    for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], inset + half);
    return wanted.map(({ point }, i) => {
      const [x0, x1] = span(point.id), ly = ys[i];
      const beside = side === "left" ? point.x > x1 + 4 : point.x < x0 - 4;
      const ex = beside ? (side === "left" ? x1 : x0) : Math.min(Math.max(point.x, x0 + 6), x1 - 6);
      const ey = beside ? ly : point.y < ly ? ly - half : ly + half;
      return { id: point.id, px: point.x, py: point.y, lx: side === "left" ? inset : width - inset, ly, ex, ey, side };
    });
  };
  return [...column(left, "left"), ...column(right, "right")];
}

// Leader-line dash pattern per evidence level, matching the rest of Trace.
export const leaderDash = (evidence: string) => evidence === "inferred" ? "4 3" : evidence === "user_provided" ? "1 3" : undefined;
