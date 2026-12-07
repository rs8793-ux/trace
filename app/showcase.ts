/// <reference types="vite/client" />
// The read-only showcase build (GitHub Pages): reports come from a saved snapshot instead of the Trace server.
// Build it with `npm run showcase`; the normal app never sets VITE_TRACE_SHOWCASE and is unaffected.
export const SHOWCASE = import.meta.env.VITE_TRACE_SHOWCASE === "1";
export const SOURCE_URL = "https://github.com/rs8793-ux/trace";
export const READ_ONLY_MESSAGE = "This is a read-only showcase of Trace. Run Trace on your own computer to add or change traces.";

const base = import.meta.env.BASE_URL;
// Maps each server path the app asks for (with its query) to a file in the snapshot folder.
let snapshot: Record<string, string> = {};

export async function loadSnapshot() {
  if (!SHOWCASE) return;
  const response = await fetch(`${base}snapshot/index.json`);
  if (response.ok) snapshot = await response.json();
}
export function snapshotUrl(path: string) {
  const file = snapshot[path];
  return file ? `${base}snapshot/${file}` : undefined;
}
// Photos and drawings are referenced by server paths; in the showcase they point at the saved copies.
export function assetUrl(path?: string) {
  if (!SHOWCASE || !path?.startsWith("/")) return path;
  return snapshotUrl(path) || path;
}
