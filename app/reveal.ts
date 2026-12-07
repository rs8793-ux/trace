// The opening of a report: the student's photo hands over to the exploded drawing as they scroll.
// Pure timing and geometry here, so it can be tested; the stage in reveal-stage.tsx applies it.
export type Band = { y0: number; y1: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const span = (p: number, from: number, to: number) => clamp((p - from) / (to - from));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// The drawing is cut into one band per part (parts at about the same height share a band). Each cut
// goes through the emptiest row between two parts, so no part is sliced in two; without an ink
// profile it falls halfway between them. `ink` is the amount of ink in each row, top to bottom.
export function bandsFor(anchors: { y: number }[], ink?: number[]): Band[] {
  const groups: number[][] = [];
  for (const y of anchors.map(anchor => anchor.y).sort((a, b) => a - b)) {
    const last = groups[groups.length - 1];
    if (last && y - last[last.length - 1] < 0.07) last.push(y); else groups.push([y]);
  }
  if (groups.length < 2) return [0, 0.25, 0.5, 0.75].map(y0 => ({ y0, y1: y0 + 0.25 }));
  const cuts = groups.slice(1).map((group, index) => cutBetween(groups[index][groups[index].length - 1], group[0], ink));
  const edges = [0, ...cuts, 1];
  return edges.slice(1).map((end, index) => ({ y0: edges[index], y1: end }));
}

function cutBetween(above: number, below: number, ink?: number[]) {
  const middle = (above + below) / 2;
  if (!ink?.length) return middle;
  const rows = ink.length, margin = (below - above) * 0.15;
  let best = -1;
  for (let row = Math.ceil((above + margin) * rows); row <= Math.floor((below - margin) * rows); row++) {
    const better = best < 0 || ink[row] < ink[best] - 1e-6 || (Math.abs(ink[row] - ink[best]) <= 1e-6 && Math.abs((row + 0.5) / rows - middle) < Math.abs((best + 0.5) / rows - middle));
    if (better) best = row;
  }
  return best < 0 ? middle : (best + 0.5) / rows;
}

// How far each band starts from its place (as a fraction of the drawing's height): every band is
// pulled toward the middle, so the parts begin pressed together, as if assembled.
export const PRESS = 0.38;
export const bandOffset = (band: Band) => (0.5 - (band.y0 + band.y1) / 2) * PRESS;

// Scroll progress (0 at the top of the runway, 1 at the end) → what every layer shows.
// Order: photo holds, then fades into the drawing, the drawing pulls apart, then the labels arrive.
export function revealFrame(p: number) {
  const photoOut = easeOut(span(p, 0.08, 0.38));
  return {
    photoOpacity: 1 - photoOut,
    photoScale: 1 - 0.06 * photoOut,
    photoBlur: 12 * photoOut * (1 - photoOut), // peaks at 3px mid-handover, masking the crossfade
    drawingOpacity: span(p, 0.14, 0.4),
    explode: easeInOut(span(p, 0.36, 0.84)),
    photoCaption: 1 - span(p, 0.02, 0.16),
    drawingCaption: span(p, 0.74, 0.88),
  };
}

// Labels come in near the end and leave a little earlier on the way back, so they don't flicker at the edge.
export const labelsShown = (p: number, shown: boolean) => shown ? p >= 0.84 : p >= 0.88;
