/// <reference types="vite/client" />
// Where the app's data and files come from.
// - Locally, the Trace server serves both the page and /api on the same address.
// - On GitHub Pages the page lives at rs8793-ux.github.io/trace/ and talks to the Trace server named by
//   VITE_TRACE_API (which holds the API keys; the page never sees them).
// - The read-only showcase build (VITE_TRACE_SHOWCASE=1) reads a saved snapshot instead of any server.
export const SHOWCASE = import.meta.env.VITE_TRACE_SHOWCASE === "1";
export const SOURCE_URL = "https://github.com/rs8793-ux/trace";
export const READ_ONLY_MESSAGE = "This is a read-only showcase of Trace. Run Trace on your own computer to add or change traces.";
export const API_ORIGIN = (import.meta.env.VITE_TRACE_API || "").replace(/\/$/, "");

const base = import.meta.env.BASE_URL;
// Showcase only: maps each server path the app asks for (with its query) to a file in the snapshot folder.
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
// The GitHub Pages build talks to a Trace server on another address, shared by everyone who opens the link.
export const REMOTE = !SHOWCASE && !!API_ORIGIN;
const VISITOR_KEY = "trace-visitor", OWNER_KEY = "trace-owner-token";
const stored = (key: string) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
let visitor = "";
// A random id for this browser, so the traces made here stay editable from here. It says nothing about the person.
export function visitorId() {
  if (visitor) return visitor;
  visitor = stored(VISITOR_KEY);
  if (!/^[A-Za-z0-9-]{16,80}$/.test(visitor)) {
    visitor = crypto.randomUUID();
    try { localStorage.setItem(VISITOR_KEY, visitor); } catch { /* private browsing: this id lasts until the page closes */ }
  }
  return visitor;
}
// The owner's key (set on the server as TRACE_OWNER_TOKEN) unlocks editing everything on the shared server.
export const ownerToken = () => stored(OWNER_KEY);
export function setOwnerToken(token: string) {
  try { if (token) localStorage.setItem(OWNER_KEY, token); else localStorage.removeItem(OWNER_KEY); } catch { /* storage unavailable */ }
}
// Server paths (/api/…) go to the Trace server; other root paths (/art/…) are the page's own files under its base.
export function assetUrl(path?: string) {
  if (!path?.startsWith("/") || path.startsWith("//")) return path;
  if (SHOWCASE) return snapshotUrl(path) || path;
  if (path.startsWith("/api/")) return API_ORIGIN + path;
  return base === "/" ? path : base + path.slice(1);
}
