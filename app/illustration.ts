// The report's exploded drawing: its state on the server, checked until it is drawn and outlined.
import { useEffect, useState } from "react";
import { api, jsonRequest } from "./shared";
import type { Anchor } from "./part-crops";

export type Illustration =
  | { status: "none" | "unavailable" | "missing" }
  | { status: "pending"; startedAt?: string }
  | { status: "failed"; error?: string }
  | { status: "ready"; file: string; model: string; anchors: Anchor[]; size?: [number, number] | null; locating?: boolean; createdAt?: string };

export function useIllustration(recordId: string, version: number, enabled: boolean) {
  // Remember which report the state belongs to, so another report's drawing never shows while the next one loads.
  const [loaded, setLoaded] = useState<{ recordId: string; state: Illustration } | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true, timer = 0, polls = 0;
    const load = () => api<Illustration>(`/api/records/${recordId}/illustration`).then(result => {
      if (!active) return;
      setLoaded({ recordId, state: result });
      // The drawing takes up to a couple of minutes, and outlining the parts a few seconds; check back until both land.
      const waiting = result.status === "pending" || result.status === "missing" || (result.status === "ready" && result.locating);
      if (waiting && polls++ < 60) timer = window.setTimeout(load, result.status === "ready" ? 2500 : 4000);
    }).catch(() => { if (active) setLoaded({ recordId, state: { status: "unavailable" } }); });
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [recordId, version, nonce, enabled]);
  const redraw = async () => { setLoaded({ recordId, state: { status: "pending" } }); await api(`/api/records/${recordId}/illustration`, jsonRequest("POST", {})).catch(() => {}); setNonce(value => value + 1); };
  return { state: enabled && loaded?.recordId === recordId ? loaded.state : null, redraw };
}
