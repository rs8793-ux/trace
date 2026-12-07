import { useEffect, useState } from "react";
import { Database, BookOpen, RefreshCw, ExternalLink, CheckCircle2, Clock, Unplug, Search, ShieldCheck, HardDrive, ChevronDown } from "lucide-react";
import { api } from "./shared";
import { uiText } from "@/lib/domain";
import { type KnowledgeStatus, knowledgeDomains } from "./knowledge-browser";

type Source = { id: string; docsUrl?: string; name: string; kind?: string; url: string; license: string; status: string; latency?: number; detail?: string; checkedAt?: string; count?: number; imageCount?: number; ttl?: string | number; coverage?: string; note?: string; connectionMode?: string; notes?: string | string[]; domains?: string[]; importedCount?: number; cachedCount?: number; cacheExpiresAt?: string; lastCheckedAt?: string };
type Term = { id: string; label: string; description: string; url: string; source: string };
type DatabaseInfo = { artworks: number; artists: number; terms: number; uploads: number; database: string; sources: { source: string; count: number; imageCount: number }[]; domains: { domain: string; count: number }[] };
const domainNames: Record<string, string> = { painting: "Painting", sculpture: "Sculpture", graphic_design: "Graphic design", product_design: "Product design", interaction_design: "Interaction & media" };
const sourceNames: Record<string, string> = { met: "The Met", aic: "Art Institute of Chicago", cleveland: "Cleveland Museum of Art", moma: "MoMA", cooper_hewitt: "Cooper Hewitt", cooperhewitt: "Cooper Hewitt", rijksmuseum: "Rijksmuseum", va: "V&A (temporary cache)", wikidata: "Wikidata", getty: "Getty AAT", ars: "Ars Electronica", ars_electronica: "Ars Electronica", mak: "MAK Vienna", tmw: "Technisches Museum Wien", designmuseumgent: "Design Museum Gent", madb: "Japan Media Arts Database", whitney: "Whitney Museum", rhizome: "Rhizome ArtBase" };
const statusNames: Record<string, string> = { available: "Available when checked", unavailable: "Unavailable when checked", unchecked: "Not checked", sample_imported: "Sample imported", subset_imported: "Selected records imported", full_metadata_snapshot_imported: "Full metadata snapshot", live_api_with_expiring_cache: "Temporary cache", live_api_available: "Live API available", external_only: "External reference only", key_required: "API key required" };
const modeNames: Record<string, string> = { local_snapshot_and_live_api: "Local sample + online search", live_api_configured: "Online API configured", local_sample_and_linked_art_api: "Local sample + linked data", local_csv_and_normalized_jsonl: "Local CSV and normalized data", local_official_github_snapshot: "Official local snapshot", live_api_ttl_28d: "Online API with a 28-day cache", local_terms_and_sparql: "Local terms + SPARQL", local_sample_linked_ids_and_sparql: "Local records + linked queries", local_terms_and_json_api: "Local terms + JSON API", local_technology_terms_and_live_api: "Local technology terms + online API", external_reference: "External references", external_reference_sparql_candidate: "External sources and unverified queries", on_demand_source_research: "On-demand source research", public_repository_api_and_external_reference: "Public repository API and external references" };
const number = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat("en-US").format(value) : "—";
const checkedDate = (value: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
export default function SourcesView() {
  const [database, setDatabase] = useState<DatabaseInfo | null>(null);
  const [databaseError, setDatabaseError] = useState("");
  const [knowledge, setKnowledge] = useState<KnowledgeStatus | null>(null);
  const [knowledgeError, setKnowledgeError] = useState("");
  const [recognition, setRecognition] = useState<{localRecognition?: boolean; ocr?: boolean; video?: string; heic?: boolean; cloudAnalysis?: boolean; databaseImages?: number} | null>(null);
  const [items, setItems] = useState<Source[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("wikidata");
  const [terms, setTerms] = useState<Term[]>([]);
  const [termBusy, setTermBusy] = useState(false);
  const [termError, setTermError] = useState("");
  const [searched, setSearched] = useState(false);
  async function load(check = false) {
    setBusy(true); setError(""); setDatabaseError(""); setKnowledgeError("");
    const results = await Promise.allSettled([api("/api/database"), api(`/api/sources${check ? "?check=1" : ""}`), api("/api/recognition"), api("/api/knowledge/status")]);
    if (results[0].status === "fulfilled") setDatabase(results[0].value);
    else setDatabaseError(results[0].reason?.message || "Could not read the local library status.");
    if (results[1].status === "fulfilled") setItems(results[1].value.items || []);
    else setError(results[1].reason?.message || "Could not read source status.");
    if (results[2].status === "fulfilled") setRecognition(results[2].value);
    if (results[3].status === "fulfilled") setKnowledge(results[3].value);
    else setKnowledgeError("Could not read the learning knowledge status.");
    setBusy(false);
  }
  useEffect(() => { load(); }, []);
  return <div className="sources-view"><header className="page-heading"><div><p className="subtle">Sources and storage</p><h1>Trace library</h1><p>Trace stores and retrieves collection records, terms and uploads in its own local database.</p></div><button className="button secondary" disabled={busy} onClick={() => load(true)}><RefreshCw size={16} className={busy ? "spinning" : ""}/>{busy ? "Checking…" : "Refresh status"}</button></header>
    {databaseError && <p className="notice error" role="alert">{uiText(databaseError)}</p>}
    {database && <section className="database-overview" aria-label="Local database status"><div className="database-title"><HardDrive size={21}/><h2>Our local database</h2><span>Live counts</span></div><dl className="database-stats">{[{ name: "Works", value: database.artworks }, { name: "Artists", value: database.artists }, { name: "Terms", value: database.terms }, { name: "Uploads", value: database.uploads }].map(item => <div key={item.name}><dt>{item.name}</dt><dd>{number(item.value)}</dd></div>)}</dl><div className="database-file"><span>Database file</span><code>{database.database}</code></div>{database.domains?.length > 0 && <div className="database-domains"><h3>Five disciplines</h3><div>{database.domains.map(item => <span key={item.domain}><strong>{domainNames[item.domain] || item.domain}</strong><small>{number(item.count)} records</small></span>)}</div></div>}<details className="database-coverage"><summary>Local records by source <ChevronDown size={13}/></summary><div className="coverage-table-wrap"><table><thead><tr><th scope="col">Source</th><th scope="col">Works</th><th scope="col">Local images</th></tr></thead><tbody>{database.sources.map(item => <tr key={item.source}><th scope="row">{sourceNames[item.source] || item.source}</th><td>{number(item.count)}</td><td>{number(item.imageCount || 0)}</td></tr>)}</tbody></table></div></details></section>}
    {knowledgeError && <p className="notice error" role="alert">{knowledgeError}</p>}
    {knowledge && <section className="knowledge-storage"><div><BookOpen size={20}/><h2>Learning knowledge base</h2></div><p><strong>{number(knowledge.entries)}</strong> locally stored references for techniques, light, sensors, color and typography.</p><div className="knowledge-storage-domains">{knowledge.domains?.map(item => <span key={item.domain}>{knowledgeDomains.find(domain => domain.id === item.domain)?.name || item.domain}<small>{number(item.count)}</small></span>)}</div><p>Separate from museum metadata. Each entry includes principles, practice prompts, limits and its original source.</p><a href="#knowledge">Search learning knowledge <ExternalLink size={13}/></a></section>}
    {recognition && <section className="recognition-capabilities"><h2>Recognition and analysis</h2><div>{recognition.localRecognition && <span>Local image matching</span>}{recognition.ocr && <span>Chinese & English OCR</span>}{recognition.video && <span>Video frame sampling</span>}{recognition.heic && <span>HEIC previews</span>}</div><p>Images available for local matching: {typeof recognition.databaseImages === "number" ? number(recognition.databaseImages) : "—"}</p><p>Cloud analysis: <strong>{recognition.cloudAnalysis ? "Configured" : "Not configured"}</strong></p>{!recognition.cloudAnalysis && <small>Local matching and OCR can identify known records and read labels. General visual analysis requires a configured model. Knowledge retrieval alone cannot confirm a work’s tools or techniques.</small>}</section>}
    {error && <p role="alert" className="notice error">{uiText(error)}</p>}
    <h2 className="sources-section-title">Sources and access</h2>
    <div className="source-list">{items.map(item => <section className="source-row" key={item.id}>
      <span className="source-icon"><Database size={22}/></span>
      <div className="source-description"><h2>{uiText(item.name)}</h2>
        <p>{item.domains?.length ? item.domains.map(domain => domainNames[domain] || domain).join(", ") : uiText(item.kind || (item.connectionMode ? modeNames[item.connectionMode] || item.connectionMode : "Source"))}</p>
        <div className="source-storage-facts">{typeof item.importedCount === "number" && item.importedCount > 0 && <span>Local records {number(item.importedCount)}</span>}{typeof item.cachedCount === "number" && item.cachedCount > 0 && <span>Temporary cache {number(item.cachedCount)}</span>}{typeof item.imageCount === "number" && <span>Local images {number(item.imageCount)}</span>}</div>
        {item.notes && <p className="source-notes">{Array.isArray(item.notes) ? item.notes.map(uiText).join("; ") : uiText(item.notes)}</p>}
        {item.note && <small>{uiText(item.note)}</small>}
        {item.cacheExpiresAt && <small>Cache expires: {checkedDate(item.cacheExpiresAt)}</small>}
        {item.coverage && <p className="source-coverage">{uiText(item.coverage)}</p>}
        <details className="source-method-details"><summary>Licensing and access details <ChevronDown size={12}/></summary><small>{uiText(item.license)}</small>{item.connectionMode && <code>{item.connectionMode}</code>}{item.lastCheckedAt && <small>Last checked: {checkedDate(item.lastCheckedAt)}</small>}<a href={item.docsUrl || item.url} target="_blank" rel="noreferrer">Official documentation <ExternalLink size={12}/></a></details>
      </div>
      <div className={`source-state ${item.status}`}>{["available", "sample_imported", "subset_imported", "full_metadata_snapshot_imported", "live_api_available"].includes(item.status) ? <CheckCircle2 size={16}/> : item.status === "unavailable" ? <Unplug size={16}/> : <Clock size={16}/>}<span>{statusNames[item.status] || item.status}</span>{item.latency && <small>{item.latency} ms</small>}{item.detail && <small>{uiText(item.detail)}</small>}{item.ttl && <small>Cache TTL: {item.ttl}</small>}</div>
    </section>)}</div>
    <section className="term-panel"><div className="section-intro"><h2>Look up a term or technology</h2><p>Try Kinect, pointillism or oil painting. Results retain their original records and sources.</p></div><form className="catalog-search" onSubmit={async event => { event.preventDefault(); setTermBusy(true); setTermError(""); setTerms([]); setSearched(false); try { const data = await api(`/api/terms?${new URLSearchParams({ q: query, source })}`); setTerms(data.items || []); setSearched(true); } catch (cause) { setTermError((cause as Error).message); } finally { setTermBusy(false); } }}><label className="search-field"><Search size={18}/><input aria-label="Term or device name" value={query} onChange={event => setQuery(event.target.value)} placeholder="Material, technique or device…"/></label><select aria-label="Term source" value={source} onChange={event => setSource(event.target.value)}><option value="wikidata">Wikidata</option><option value="getty">Getty AAT</option></select><button className="button primary" disabled={termBusy || !query.trim()}>{termBusy ? "Searching…" : "Search"}</button></form>{termError && <p className="notice error" role="alert">{uiText(termError)}</p>}<div className="term-results">{terms.map(term => <a href={term.url} target="_blank" rel="noreferrer" key={term.id}><div><h3>{uiText(term.label)}</h3><p>{uiText(term.description || "Open the record to check its details and references.")}</p><small>{term.source} · {term.id}</small></div><ExternalLink size={17}/></a>)}</div>{searched && !terms.length && <p className="subtle">No matching terms. Try an English name or a shorter keyword.</p>}</section>
    <div className="source-footnote"><ShieldCheck size={20}/><p>Your uploads stay in the Trace folder. Collection records retain their sources, licenses and cache details. Metadata counts differ from the number of local images available for recognition.</p></div>
  </div>;
}
