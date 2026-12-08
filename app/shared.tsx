import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X, ImageOff, Check, Eye, Lightbulb, MessageSquare, FileText } from "lucide-react";
import { type EvidenceKind, evidenceNames, type Artwork, displayTitle, displayRecordTitle, uiText, type StudyRecord } from "@/lib/domain";
import { SHOWCASE, READ_ONLY_MESSAGE, API_ORIGIN, REMOTE, snapshotUrl, assetUrl, visitorId, ownerToken } from "./hosting";

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  if (SHOWCASE) {
    // The showcase has no server: reads come from the snapshot, and nothing can be changed.
    if ((init?.method || "GET").toUpperCase() !== "GET") throw new Error(READ_ONLY_MESSAGE);
    const saved = snapshotUrl(path);
    if (!saved) throw new Error("This part of Trace isn't included in the showcase.");
    path = saved;
  } else {
    path = API_ORIGIN + path;
    if (REMOTE) {
      // The shared server knows this browser by a random id (for editing its own traces) and the owner by their key.
      const headers = new Headers(init?.headers);
      headers.set("X-Trace-Visitor", visitorId());
      const token = ownerToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      init = { ...init, headers };
    }
  }
  const response = await fetch(path, init).catch(() => { throw new Error("Trace's server can't be reached right now. Check your connection and try again."); });
  const body: any = await response.json().catch(() => ({ error: "The service returned an invalid response. Please try again." }));
  // A long job on the shared server that fails after it started answering reports {error, failed: true}.
  if (!response.ok || body?.failed) throw new Error(uiText(body.error || "Unable to complete this action. Please try again."));
  return body as T;
}
export function jsonRequest(method: string, value: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) };
}
export function Modal({ title, children, onClose, wide = false, locked = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className={`modal ${wide ? "modal-wide" : ""}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!locked) onClose(); }}>
    <header className="dialog-head"><button className="icon-button" aria-label="Close" disabled={locked} onClick={onClose}><X size={20}/></button><h2 id={titleId}>{title}</h2><span className="header-spacer"/></header>{children}
  </dialog>;
}
export function ArtImage({ src, alt, className = "", loading = "lazy" }: { src?: string; alt: string; className?: string; loading?: "lazy" | "eager" }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return src && !broken ? <img className={className} src={assetUrl(src)} alt={alt} loading={loading} onError={() => setBroken(true)}/> : <div className={`no-image ${className}`}><ImageOff size={25}/><span>Image unavailable</span></div>;
}
export function EvidenceBadge({ kind }: { kind: EvidenceKind }) {
  const Icon = { verified: Check, observed: Eye, inferred: Lightbulb, user_provided: MessageSquare, FileText }[kind];
  return <span className={`evidence ${kind}`}><Icon size={13} aria-hidden="true"/>{evidenceNames[kind]}</span>;
}
export function ArtworkCard({ artwork, onClick, selected = false }: { artwork: Artwork; onClick: () => void; selected?: boolean }) {
  return <button className={`art-card ${selected ? "selected" : ""}`} onClick={onClick} aria-pressed={selected}><div className="art-thumb">{artwork.localImage || artwork.image ? <ArtImage src={artwork.localImage || artwork.image} alt={artwork.title}/> : <div className="catalog-metadata-thumb"><FileText size={27}/><span>Collection record</span><small>No image attached to this record</small></div>}{selected && <span className="selected-mark"><Check size={18}/></span>}</div><div className="art-caption"><h3>{displayTitle(artwork)}</h3><p>{artwork.artist || "Artist unconfirmed"}</p><small>{artwork.date} · {uiText(artwork.sourceName)}</small></div></button>;
}
export function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(value));
}
export function download(name: string, text: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function exportOutline(record: StudyRecord) {
  const references = await api<{items: {title: string; summary: string; principles: string[]; cannotConclude: string[]; source: {organization: string; url: string}}[]}>(`/api/records/${record.id}/knowledge`).catch(() => ({items: []}));
  const learning = references.items.flatMap(entry => [entry.title, entry.summary, ...entry.principles, ...entry.cannotConclude.map(limit => `Limit: ${limit}`), `${entry.source.organization}: ${entry.source.url}`, ""]);
  download(`${displayRecordTitle(record).replace(/[\\/:*?"<>|]/g, "_")}-study-outline.txt`, [displayRecordTitle(record), `Exhibition: ${record.exhibition || "Not specified"}`, `Recorded: ${new Date(record.createdAt).toLocaleDateString("en-US")}`, "", ...record.sections.flatMap(section => [`${uiText(section.title)} [${evidenceNames[section.evidence]}]`, section.evidence === "user_provided" || section.id === "ocr" ? section.body : uiText(section.body), uiText(section.reason), section.sourceUrl, ""]), "Image observations", ...record.annotations.map((annotation, index) => `${index + 1}. ${annotation.evidence === "user_provided" ? annotation.note : uiText(annotation.note)} [${evidenceNames[annotation.evidence]}]`), "", `Tags: ${record.tags.map(uiText).join(", ")}`, "", "Learning references (general knowledge, not proof of this artwork’s process)", ...learning].join("\n"));
}
