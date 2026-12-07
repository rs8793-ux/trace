// Pictures of single parts, cut from the report's exploded drawing. Pure geometry and matching here,
// so it can be tested; part-crop.tsx draws them.
import type { ExplodedView } from "@/lib/domain";

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Anchor = { id: string; x: number; y: number; box?: Box };
export type PartCrop = {
  partId: string; name: string; evidence: string;
  libraryRef?: { library: "component" | "sensor"; id: string; name: string };
  file: string; size: [number, number]; box: Box;
};

// Every drawn part that the drawing outlines.
export function partCrops(view: ExplodedView | undefined, drawing: { file: string; size?: [number, number] | null; anchors: Anchor[] } | null): PartCrop[] {
  if (!view || !drawing?.size) return [];
  const size = drawing.size;
  return drawing.anchors.flatMap(anchor => {
    const part = view.parts.find(item => item.id === anchor.id);
    return part && anchor.box ? [{ partId: part.id, name: part.name, evidence: part.evidence, libraryRef: part.libraryRef, file: drawing.file, size, box: anchor.box }] : [];
  });
}

export const cropForLibrary = (crops: PartCrop[], library: "component" | "sensor", id: string) =>
  crops.find(crop => crop.libraryRef?.library === library && crop.libraryRef.id === id);

// The drawn parts a piece of text (a build option) mentions, in the order it mentions them. A part
// counts when its library name or id appears, or its own name when that is specific (two words or more).
export function cropsIn(text: string, crops: PartCrop[]) {
  const lower = text.toLowerCase();
  const found = crops.map(crop => {
    const own = crop.name.replace(/^(possible|likely|hypothetical)\s+/i, "");
    const phrases = [crop.libraryRef?.name, crop.libraryRef?.id.replace(/_/g, " "), own.includes(" ") ? own : ""].filter((phrase): phrase is string => !!phrase);
    const at = Math.min(...phrases.map(phrase => {
      const match = new RegExp(`\\b${phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).exec(lower);
      return match ? match.index : Infinity;
    }));
    return { crop, at };
  }).filter(entry => entry.at < Infinity);
  return found.sort((a, b) => a.at - b.at).map(entry => entry.crop);
}

// Give the outline some room, inside the drawing.
export function padBox(box: Box, pad = 0.14): Box {
  const dx = Math.max(0.008, (box.x1 - box.x0) * pad), dy = Math.max(0.008, (box.y1 - box.y0) * pad);
  return { x0: Math.max(0, box.x0 - dx), y0: Math.max(0, box.y0 - dy), x1: Math.min(1, box.x1 + dx), y1: Math.min(1, box.y1 + dy) };
}

// Fit the padded outline into a tile (contained and centred). `window` is the visible piece, inside the
// tile; `image` is the whole drawing, placed inside the window so only the part shows.
export function cropFrame(box: Box, size: [number, number], tile: [number, number]) {
  const padded = padBox(box);
  const width = (padded.x1 - padded.x0) * size[0], height = (padded.y1 - padded.y0) * size[1];
  const scale = Math.min(tile[0] / width, tile[1] / height);
  const window = { width: width * scale, height: height * scale, left: (tile[0] - width * scale) / 2, top: (tile[1] - height * scale) / 2 };
  const image = { width: size[0] * scale, height: size[1] * scale, left: -padded.x0 * size[0] * scale, top: -padded.y0 * size[1] * scale };
  return { window, image };
}
