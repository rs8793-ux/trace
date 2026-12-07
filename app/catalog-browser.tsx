import { useEffect, useRef, useState } from "react";
import { Search, LibraryBig, RefreshCw, ChevronDown } from "lucide-react";
import { type Artwork, uiText } from "@/lib/domain";
import { api, ArtworkCard } from "./shared";

const domains = [{ id: "all", name: "All" }, { id: "painting", name: "Painting" }, { id: "sculpture", name: "Sculpture" }, { id: "graphic_design", name: "Graphic" }, { id: "product_design", name: "Product" }, { id: "interaction_design", name: "Interaction" }];
const sourceNames: Record<string, string> = { met: "The Met", aic: "Art Institute of Chicago", cleveland: "Cleveland Museum of Art", moma: "MoMA", cooper_hewitt: "Cooper Hewitt", cooperhewitt: "Cooper Hewitt", rijksmuseum: "Rijksmuseum", va: "V&A", smithsonian: "Smithsonian", ars: "Ars Electronica", ars_electronica: "Ars Electronica", mak: "MAK Vienna", tmw: "Technisches Museum Wien", designmuseumgent: "Design Museum Gent", madb: "Japan Media Arts Database", whitney: "Whitney Museum", rhizome: "Rhizome ArtBase", wikidata: "Wikidata" };
export default function CatalogBrowser({ onChoose, selected, compact = false }: { onChoose: (artwork: Artwork) => void; selected?: Artwork | null; compact?: boolean }) {
  const [items, setItems] = useState<Artwork[]>([]);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [domain, setDomain] = useState("all");
  const [sources, setSources] = useState<{ source: string; count: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [mode, setMode] = useState("local");
  const [hasMore, setHasMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const activeRequest = useRef(0);
  async function search(live = false) {
    const request = ++activeRequest.current;
    setBusy(true); setError(""); setWarning("");
    try {
      const params = new URLSearchParams({ q: query, source, domain: domain === "all" ? "" : domain, mode: live ? "live" : "local", limit: "24" });
      const data = await api(`/api/catalog?${params}`);
      if (request !== activeRequest.current) return;
      setItems(data.items || []); setMode(live ? "live" : "local"); setHasMore((data.items || []).length === 24 && !live);
      if (data.warnings?.length) setWarning(data.warnings.map((item: any) => `${sourceNames[item.source] || item.source || "Some sources"}: ${uiText(item.error || item.message || "Temporarily unavailable")}`).join("; "));
    } catch (cause) { if (request === activeRequest.current) setError((cause as Error).message); }
    finally { if (request === activeRequest.current) setBusy(false); }
  }
  async function loadMore() {
    setMoreBusy(true); setError("");
    try {
      const data = await api(`/api/catalog?${new URLSearchParams({ q: query, source, domain: domain === "all" ? "" : domain, mode: "local", offset: String(items.length), limit: "24" })}`);
      setItems(current => [...new Map([...current, ...(data.items || [])].map(item => [item.id, item])).values()]);
      setHasMore((data.items || []).length === 24);
    } catch (cause) { setError((cause as Error).message); }
    finally { setMoreBusy(false); }
  }
  useEffect(() => { search(); }, [domain, source]);
  useEffect(() => { api("/api/database").then(data => setSources(data.sources || [])).catch(() => {}); }, []);
  return <div className={`catalog-browser ${compact ? "compact" : ""}`}>
    <form className="catalog-search" onSubmit={event => { event.preventDefault(); search(); }}><label className="search-field"><Search size={18}/><input type="search" aria-label="Search the local library" placeholder="Work, artist, material or technology…" value={query} onChange={event => setQuery(event.target.value)}/></label><button className="button primary" disabled={busy}>{busy ? "Searching…" : "Search"}</button></form>
    <div className="catalog-domain-strip" role="group" aria-label="Filter by discipline">{domains.map(item => <button key={item.id} className={domain === item.id ? "selected" : ""} aria-pressed={domain === item.id} onClick={() => setDomain(item.id)}>{item.name}</button>)}</div>
    <details className="catalog-options"><summary>Sources and online search <ChevronDown size={13}/></summary><div><label>Source<select value={source} onChange={event => setSource(event.target.value)}><option value="all">All sources</option>{sources.map(item => <option key={item.source} value={item.source}>{sourceNames[item.source] || item.source} ({new Intl.NumberFormat("en-US").format(item.count)})</option>)}</select></label><button className="button secondary" disabled={busy || !query.trim()} onClick={() => search(true)}>Search online</button></div><p>Search the Trace library by default. Online search checks museum sources and keeps available results.</p></details>
    <div className="catalog-info"><span><LibraryBig size={15}/>{mode === "live" ? "Online results" : "Trace library"}{` · ${items.length} shown`}</span>{mode === "live" && <button className="text-button" disabled={busy} onClick={() => search()}><RefreshCw size={13}/>Back to local results</button>}</div>
    {error && <div role="alert" className="notice error">{uiText(error)}<button className="text-button" onClick={() => search(mode === "live")}>Try again</button></div>}{warning && <p className="notice">{warning}</p>}
    <div className="art-grid" aria-busy={busy}>{items.map(artwork => <ArtworkCard key={artwork.id} artwork={artwork} onClick={() => onChoose(artwork)} selected={selected?.id === artwork.id}/>)}</div>
    {hasMore && items.length > 0 && <button className="button secondary catalog-load-more" disabled={busy || moreBusy} onClick={loadMore}>{moreBusy ? "Loading…" : "Load more"}</button>}
    {!items.length && !busy && !error && <div className="empty-small"><Search size={26}/><h3>No matching records</h3><p>Try an artist, artwork title or shorter keyword. You can also change the discipline or search online.</p></div>}
  </div>;
}
