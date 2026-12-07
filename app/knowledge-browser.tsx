import { useEffect, useState } from "react";
import { BookOpen, ChevronDown, ExternalLink, Search } from "lucide-react";
import { api } from "./shared";

export type KnowledgeEntry = {
  id: string; title: string; domain: string; topics: string[]; aliases?: string[];
  summary: string; principles: string[]; lookFor: string[]; cannotConclude: string[]; exercise: string;
  source: { title: string; url: string; organization: string }; reviewedAt: string;
  score?: number; matchedTerms?: string[]; retrievalReason?: string;
};
export type KnowledgeStatus = { entries: number; domains: { domain: string; count: number }[]; sources?: unknown[] };
export const knowledgeDomains = [
  { id: "all", name: "All" }, { id: "painting", name: "Painting" },
  { id: "sculpture", name: "Sculpture" }, { id: "graphic_design", name: "Graphic design" },
  { id: "product_design", name: "Product design" }, { id: "interaction_design", name: "Interaction & media" },
];
export function KnowledgeCard({ entry }: { entry: KnowledgeEntry }) {
  const sourceUrl = /^https:\/\//.test(entry.source?.url || "") ? entry.source.url : "";
  return <article className="knowledge-card">
    <p className="knowledge-topic">{knowledgeDomains.find(domain => domain.id === entry.domain)?.name || "Learning reference"}</p>
    <h3>{entry.title}</h3><p className="knowledge-card-summary">{entry.summary}</p>
    {(entry.retrievalReason || entry.matchedTerms?.length) && <p className="knowledge-match">{entry.retrievalReason || `Matched: ${entry.matchedTerms?.join(", ")}`}</p>}
    <details><summary>Read principles and try a study <ChevronDown size={14}/></summary>
      {!!entry.principles?.length && <section><h4>Principles</h4><ul>{entry.principles.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
      {!!entry.lookFor?.length && <section><h4>What to look for</h4><ul>{entry.lookFor.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
      {!!entry.cannotConclude?.length && <section className="knowledge-limit"><h4>What this cannot confirm</h4><ul>{entry.cannotConclude.map((item, index) => <li key={index}>{item}</li>)}</ul></section>}
      {entry.exercise && <section><h4>Try it yourself</h4><p>{entry.exercise}</p></section>}
    </details>
    <footer>{sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{entry.source.organization || entry.source.title} <ExternalLink size={12}/></a> : <span>{entry.source?.organization || "Source unavailable"}</span>}<small>Reference knowledge</small></footer>
  </article>;
}

export default function KnowledgeBrowser() {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [domain, setDomain] = useState("all");
  const [items, setItems] = useState<KnowledgeEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<KnowledgeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    api<KnowledgeStatus>("/api/knowledge/status").then(result => { if (active) setStatus(result); }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true; setBusy(true); setError(""); if (!offset) setItems([]);
    const params = new URLSearchParams({ q: query, domain, limit: "12", offset: String(offset) });
    api<{items: KnowledgeEntry[]; total: number}>(`/api/knowledge?${params}`).then(result => {
      if (!active) return;
      setItems(previous => offset ? [...previous, ...result.items] : result.items); setTotal(result.total);
    }).catch(cause => { if (active) { setError(cause.message); if (!offset) setItems([]); } }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [query, domain, offset, retry]);
  return <div className="knowledge-browser">
    <header className="page-heading"><h1>Learning knowledge</h1><p>Brushwork, light, sensors, color and type. Search the principles behind what you see.</p></header>
    <div className="knowledge-scope"><BookOpen size={18}/><p>These are sourced learning references. A reference cannot prove which tool an artist used, identify a typeface from appearance, or explain the creator’s intention.</p></div>
    {status && <p className="knowledge-count">{status.entries.toLocaleString("en-US")} knowledge entries stored locally · {status.domains?.length || 0} disciplines</p>}
    <form className="catalog-search" onSubmit={event => { event.preventDefault(); setOffset(0); setQuery(draft.trim()); setRetry(value => value + 1); }}>
      <label className="search-field"><Search size={18}/><input aria-label="Search learning knowledge" value={draft} onChange={event => setDraft(event.target.value)} maxLength={500} placeholder="Impasto, chiaroscuro, Arduino, font pairing…"/></label>
      <button className="button primary" disabled={busy}>{busy ? "Searching…" : "Search knowledge"}</button>
    </form>
    <div className="catalog-domain-strip" role="group" aria-label="Knowledge discipline">{knowledgeDomains.map(item => <button key={item.id} className={domain === item.id ? "selected" : ""} aria-pressed={domain === item.id} onClick={() => { setDomain(item.id); setOffset(0); }}>{item.name}</button>)}</div>
    <p className="knowledge-result-count" aria-live="polite">{busy && !items.length ? "Loading local references…" : `${total.toLocaleString("en-US")} ${total === 1 ? "reference" : "references"}${query ? ` for “${query}”` : ""}`}</p>
    {error && <div className="notice error" role="alert"><p>{error}</p><button className="text-button" onClick={() => setRetry(value => value + 1)}>Try again</button></div>}
    <h2 className="sr-only">Knowledge references</h2><div className="knowledge-results">{items.map(entry => <KnowledgeCard key={entry.id} entry={entry}/>)}</div>
    {!busy && !error && !items.length && <div className="empty-small"><BookOpen size={26}/><h2>No matching reference yet</h2><p>Try a shorter technical term, such as glazing, proximity sensor or typography. Unrelated entries are not added to fill the results.</p></div>}
    {items.length < total && <button className="button secondary catalog-load-more" disabled={busy} onClick={() => setOffset(items.length)}>{busy ? "Loading…" : "Load more references"}</button>}
  </div>;
}

export function ReportKnowledge({ recordId, version }: { recordId: string; version: number }) {
  const [items, setItems] = useState<KnowledgeEntry[]>([]);
  const [evidence, setEvidence] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => { setDraft(""); setQuery(""); }, [recordId]);
  useEffect(() => {
    let active = true; setBusy(true); setError(""); setItems([]); setEvidence([]);
    api<{items: KnowledgeEntry[]; retrieval?: {evidence?: string[]; query?: string}}>(`/api/records/${recordId}/knowledge?${new URLSearchParams({query})}`).then(result => {
      if (active) { setItems(result.items || []); setEvidence(result.retrieval?.evidence || []); }
    }).catch(cause => { if (active) { setError(cause.message); setItems([]); } }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [recordId, version, query, retry]);
  return <section className="report-knowledge" aria-label="Learning references">
    <div className="knowledge-section-heading"><h2>Learning references</h2><a href="#knowledge">Open knowledge library <ExternalLink size={12}/></a></div>
    <p className="knowledge-reference-note">Retrieved from supported details and your questions. These explain principles; they do not establish this work’s equipment, typeface or artistic intention.</p>
    {!!evidence.length && <details className="knowledge-retrieval-details"><summary>Why these references? <ChevronDown size={12}/></summary><ul>{evidence.map((item, index) => <li key={index}>{item}</li>)}</ul></details>}
    <form className="knowledge-question" onSubmit={event => { event.preventDefault(); setQuery(draft.trim()); setRetry(value => value + 1); }}><label htmlFor={`knowledge-query-${recordId}`}>Ask the knowledge library</label><div><input id={`knowledge-query-${recordId}`} value={draft} onChange={event => setDraft(event.target.value)} maxLength={500} placeholder="e.g. Arduino proximity sensors"/><button className="button secondary" disabled={busy}>{busy ? "Searching…" : "Find"}</button></div></form>
    {error && <p className="notice error" role="alert">{error}</p>}
    {busy && <p className="knowledge-result-count" role="status">Finding relevant learning references…</p>}
    {!busy && !error && !items.length && <p className="knowledge-empty">No supported topic has been identified yet. Add a wall label, a technical detail or a specific question. You can also browse the knowledge library.</p>}
    <div className="knowledge-results">{items.map(entry => <KnowledgeCard key={entry.id} entry={entry}/>)}</div>
  </section>;
}
