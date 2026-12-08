import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BookOpen, Grid2X2, UserRound, Plus, Search, ChevronLeft, ChevronRight, Download, Settings2, Loader2, Check, Star, ExternalLink, ImagePlus, ShieldCheck } from "lucide-react";
import { type StudyRecord, type Profile, type Artwork, defaultProfile, matchesRecord, displayTitle, uiText, displayTags, workKey } from "@/lib/domain";
import { api, jsonRequest, Modal, ArtImage, formatDate, download } from "./shared";
import ProfileForm from "./profile-form";
import Capture, { type AnalysisInput } from "./capture";
import CatalogBrowser from "./catalog-browser";
import ReportView from "./report-view";
import SourcesView from "./sources-view";
import KnowledgeBrowser from "./knowledge-browser";
import { SHOWCASE, SOURCE_URL, setOwnerToken } from "./hosting";

function recordTitle(record: StudyRecord) {
  return record.artwork && [record.artwork.title, record.artwork.titleZh].includes(record.title) ? displayTitle(record.artwork) : record.title;
}
const archiveFilters = ["全部", "产品", "交互", "视觉", "收藏"];
// Questions Trace asked that the student has not answered yet.
function openQuestions(record: StudyRecord) { return record.questions.filter(question => !question.answer && question.id !== "focus").length; }
function traceStatus(record: StudyRecord) {
  const open = openQuestions(record);
  if (open) return { label: `${open} to confirm`, kind: "open" };
  if (record.artwork && record.analysis?.status === "matched") return { label: "Matched", kind: "matched" };
  return null;
}
function recordImage(record: StudyRecord) {
  const asset = record.assets.find(item => item.type.startsWith("image/") && item.role === "整体") || record.assets.find(item => item.type.startsWith("image/") || !!item.previewUrl);
  return asset ? asset.previewUrl || `/api/files/${asset.id}` : record.artwork?.localImage || record.artwork?.image;
}
function discipline(record: StudyRecord) {
  const domain = record.analysis?.semanticDomain;
  if (domain === "interaction_design") return "交互";
  if (domain === "product_design") return "产品";
  if (domain === "graphic_design") return "视觉";
  const text = [record.artwork?.medium, record.artwork?.title, ...record.tags].join(" ");
  if (/Kinect|TouchDesigner|交互|深度摄像|传感|投影|互动|sensor|interactive/i.test(text)) return "交互";
  if (/product|industrial|产品|工业设计|家具|furniture|device|灯具/i.test(text)) return "产品";
  if (/graphic|字体|平面|版式|海报|视觉|poster|typograph/i.test(text)) return "视觉";
  return "其他";
}
// On the shared server: whether this browser holds the owner key, and which traces it made (and so may change).
type Access = { public: boolean; owner: boolean; editable: string[]; dailyAnalyses: number };

export default function Studio() {
  const [tab, setTab] = useState("archive");
  const [currentId, setCurrentId] = useState("");
  const [records, setRecords] = useState<StudyRecord[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [capture, setCapture] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [selectedArtwork, setSelectedArtwork] = useState<Artwork | null>(null);
  const [detailArtwork, setDetailArtwork] = useState<Artwork | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const [tag, setTag] = useState("");
  const [toast, setToast] = useState("");
  const [access, setAccess] = useState<Access | null>(null);
  const [ownerDialog, setOwnerDialog] = useState(false);
  const current = records.find(record => record.id === currentId);

  async function load() {
    setLoading(true); setError("");
    try {
      const state = await api("/api/state");
      setRecords(state.records || []); setProfile(state.profile || null); setAccess(state.access || null);
    } catch (cause) { setError((cause as Error).message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    function sync() {
      const hash = location.hash.slice(1);
      if (hash.startsWith("record/")) { setCurrentId(hash.slice(7)); setTab("archive"); }
      else { setCurrentId(""); setTab(["profile", "settings", "sources", "library", "discover", "knowledge"].includes(hash) ? hash === "settings" ? "profile" : hash === "discover" ? "library" : hash : "archive"); }
    }
    sync(); window.addEventListener("hashchange", sync); return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 4500); return () => clearTimeout(timer); }, [toast]);
  const isOwner = !access || access.owner;
  const canEdit = (id: string) => !access || access.owner || access.editable.includes(id);
  function go(destination: string) { location.hash = destination; window.scrollTo({ top: 0 }); }
  function updateRecord(record: StudyRecord) {
    setRecords(existing => [record, ...existing.filter(item => item.id !== record.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  }
  async function saveProfile(next: Profile) {
    await api("/api/state", jsonRequest("PUT", next)); setProfile(next); setEditingProfile(false); setToast("Learning profile saved"); return true;
  }
  async function persist(record: StudyRecord) {
    const response = await api(`/api/records/${record.id}`, jsonRequest("PUT", record)); updateRecord(response.record); return true;
  }
  async function analyze(input: AnalysisInput) {
    const response = await api("/api/analyze", jsonRequest("POST", { ...input, profile: profile || defaultProfile }));
    const generated: StudyRecord[] = response.records || (response.record ? [response.record] : []);
    if (!generated.length) throw new Error("No report was returned. Your files are saved; please try again.");
    setRecords(existing => [...generated, ...existing.filter(item => !generated.some(newRecord => newRecord.id === item.id))]);
    setAccess(current => current && { ...current, editable: [...current.editable, ...generated.map(item => item.id)] });
    setCapture(false); setSelectedArtwork(null); go(`record/${generated[0].id}`);
    setToast(generated.length > 1 ? `Created ${generated.length} work records` : "Report created and added to your traces");
  }
  function start(artwork: Artwork | null = null, files: File[] = []) { setSelectedArtwork(artwork); setDetailArtwork(null); setDroppedFiles(files); setCapture(true); }
  const shown = records.filter(record => matchesRecord(record, query) && (!tag || record.tags.includes(tag)) && (filter === "全部" || (filter === "收藏" ? record.favorite : discipline(record) === filter)));
  const shared = useMemo(() => {
    const groups = ["深度摄像头", "TouchDesigner", "投影", "构图参考", "色彩参考", "笔触", "版画", "油画"].map(value => ({ tag: value, records: records.filter(record => record.tags.includes(value)).filter((record, index, list) => list.findIndex(other => workKey(other) === workKey(record)) === index) })).filter(group => group.records.length > 1).sort((a, b) => b.records.length - a.records.length);
    return groups[0];
  }, [records]);
  const exhibitionCount = new Set(records.map(record => record.exhibition).filter(Boolean)).size;
  const hideNavigation = !!currentId || editingProfile || !profile;
  const showSidebar = !!profile && !editingProfile && !loading && !error;
  const exhibitions = useMemo(() => [...records.reduce((map, record) => record.exhibition ? map.set(record.exhibition, (map.get(record.exhibition) || 0) + 1) : map, new Map<string, number>())].sort((a, b) => b[1] - a[1]), [records]);
  const waiting = useMemo(() => records.map(record => ({ record, open: openQuestions(record) })).filter(item => item.open > 0).slice(0, 4), [records]);

  return <div className={`trace-app ${currentId ? "reading-report" : ""} ${showSidebar ? "with-sidebar" : ""}`}>
    {showSidebar && profile && <aside className="trace-sidebar" aria-label="Trace">
      <a href="#archive" className="sidebar-brand" aria-label="Trace home"><span className="brand-orb" aria-hidden="true"/>Trace</a>
      {!SHOWCASE && <button className="sidebar-new" onClick={() => start()}><Plus size={18}/>New trace</button>}
      <nav className="sidebar-nav" aria-label="Main navigation">
        <a href="#archive" className={!currentId && tab === "archive" ? "selected" : ""} aria-current={!currentId && tab === "archive" ? "page" : undefined}><Grid2X2 size={19}/>Your traces</a>
      </nav>
      {exhibitions.length > 0 && <section className="sidebar-exhibitions" aria-labelledby="sidebar-exhibitions-title"><h2 id="sidebar-exhibitions-title">Exhibitions</h2><ul>{exhibitions.map(([name, count]) => <li key={name}><button aria-pressed={query === name} onClick={() => { setQuery(query === name ? "" : name); go("archive"); }}><span>{name}</span><small>{count}</small></button></li>)}</ul></section>}
      <a href="#profile" className={`sidebar-profile ${tab === "profile" ? "selected" : ""}`}><span className="sidebar-profile-icon"><UserRound size={18}/></span><span><strong>Your learning profile</strong><small>{uiText(profile.major)}</small></span></a>
    </aside>}
    <a className="skip-link" href="#trace-main" onClick={event => { event.preventDefault(); document.getElementById("trace-main")?.focus(); }}>Skip to main content</a>
    {!currentId && !editingProfile && profile && <header className="trace-header"><a href="#archive" className="trace-brand" aria-label="Trace home">Trace</a><button className="trace-avatar" aria-label="Open my learning profile" onClick={() => go("profile")}><UserRound size={18}/></button></header>}
    <main id="trace-main" tabIndex={-1} className="trace-main">
      {loading ? <div className="loading-page" role="status"><Loader2 className="spinning" size={26}/><p>Opening Trace…</p></div> : error ? <div className="loading-page"><p className="notice error" role="alert">{error}</p><button className="button primary" onClick={load}>Reload</button></div> : (!profile || editingProfile) ? <ProfileForm initial={profile} onSave={saveProfile} onSkip={!profile ? () => saveProfile(defaultProfile).catch(cause => setToast(cause.message)) : undefined} onBack={profile ? () => setEditingProfile(false) : undefined}/> : current ? <ReportView record={current} records={records} profile={profile} canEdit={canEdit(current.id)} onSave={persist} onRecordChange={updateRecord} onBack={() => go("archive")} onOpen={id => go(`record/${id}`)}/> : currentId ? <div className="empty-state"><h1>Trace not found</h1><p>It may not have been saved, or the link may have changed.</p><button className="button primary" onClick={() => go("archive")}>Back to traces</button></div> : tab === "archive" ? <section className="traces-page"><div className="archive-main">
        <header className="archive-heading"><h1>Your traces</h1><p>{records.length ? `${records.length} ${records.length === 1 ? "work" : "works"}${exhibitionCount ? ` from ${exhibitionCount} ${exhibitionCount === 1 ? "exhibition" : "exhibitions"}` : " · each observation, kept here"}` : "Start your collection of discoveries with one photo."}</p></header>
        {SHOWCASE ? <p className="showcase-note"><span><strong>Read-only showcase</strong> {records.length} sample {records.length === 1 ? "report" : "reports"}. Trace runs on your own computer to make new ones from your photos.</span><a href={SOURCE_URL} target="_blank" rel="noreferrer">Code on GitHub <ExternalLink size={13}/></a></p> : <label className={`home-dropzone ${dragging ? "is-dragging" : ""}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); const files = Array.from(event.dataTransfer.files); if (files.length) start(null, files); }}><input type="file" multiple accept="image/*,video/mp4,video/webm" className="sr-only" onChange={event => { const files = Array.from(event.target.files || []); event.target.value = ""; if (files.length) start(null, files); }}/><span className="dropzone-orb" aria-hidden="true"><ImagePlus size={24}/></span><span><strong>Drop photos of a work here</strong><small>The whole work, details and the wall label together. Or click to choose files.</small></span></label>}{access?.public && !SHOWCASE && <p className="shared-note">Shared Trace: photos and traces you add can be seen by anyone with this link. Each visitor gets {access.dailyAnalyses} AI analyses a day.</p>}
        <label className="archive-search"><Search size={18} aria-hidden="true"/><input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search your traces" placeholder="Installations that track the body…"/></label>
        <div className="archive-filter-strip" role="group" aria-label="Filter traces">{archiveFilters.map(item => <button key={item} className={filter === item ? "selected" : ""} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === "收藏" && <Star size={13}/>} {uiText(item)}</button>)}</div>
        {tag && <div className="active-filter"><span>Tag: {uiText(tag)}</span><button aria-label="Clear tag filter" onClick={() => setTag("")}>Clear</button></div>}
        {shared && !query && !tag && filter === "全部" && <button className="connection-banner" onClick={() => setTag(shared.tag)}><span className="connection-thumbs">{shared.records.slice(0, 3).map(record => <ArtImage key={record.id} src={recordImage(record)} alt=""/>)}</span><span><strong>{shared.records.length} works share {uiText(shared.tag).toLowerCase()}</strong><small>{shared.records.slice(0, 3).map(record => recordTitle(record)).join(", ")}</small></span><ChevronRight size={16}/></button>}
        {!records.length ? <div className="first-trace"><span className="empty-artwork"><ImagePlus size={37}/><span>+</span></span><h2>Keep a discovery</h2><p>Upload the work, a detail and its label. Trace identifies the files, annotates what it sees, then asks you about anything uncertain.</p><button className="button primary" onClick={() => start()}>Take a photo or upload</button></div> : !shown.length ? <div className="empty-state"><Search size={28}/><h2>No matching traces yet</h2><p>Try a work title, technique, device or something in your notes.</p><button className="button secondary" onClick={() => { setQuery(""); setTag(""); setFilter("全部"); }}>Clear filters</button></div> : <div className="trace-gallery">{shown.map((record, index) => <a className={`trace-work work-${index % 4}`} href={`#record/${record.id}`} key={record.id}><div className="trace-work-image">{recordImage(record) ? <ArtImage src={recordImage(record)} alt={recordTitle(record)}/> : <div className="record-text-cover"><BookOpen size={27}/><p>{(record.notes.at(-1)?.text || record.sections.find(section => section.evidence === "user_provided")?.body || record.sections[0]?.body || "A saved observation from your visit").slice(0, 85)}</p><small>{record.assets.some(asset => asset.type.startsWith("audio/")) ? "Includes an audio note" : "Notes and references"}</small></div>}<span className="trace-date">{formatDate(record.createdAt)}</span>{traceStatus(record) && <span className={`trace-status ${traceStatus(record)!.kind}`}>{traceStatus(record)!.label}</span>}{record.favorite && <span className="trace-favorite"><Star size={14} fill="currentColor"/></span>}</div><h2>{recordTitle(record)}</h2><p>{(discipline(record) === "其他" ? ["Learning note", ...displayTags(record.tags).slice(0, 2)] : [uiText(discipline(record)), ...displayTags(record.tags, [discipline(record)]).slice(0, 2)]).join(", ")}</p></a>)}</div>}
      </div>
      <aside className="archive-rail" aria-label="Waiting for you">
        <h2>Waiting for you</h2>
        {waiting.length ? <ul className="waiting-list">{waiting.map(({ record, open }) => <li key={record.id}><a href={`#record/${record.id}`}><span className="waiting-thumb">{recordImage(record) ? <ArtImage src={recordImage(record)} alt=""/> : <BookOpen size={18}/>}</span><span><strong>{recordTitle(record)}</strong><small>{open} {open === 1 ? "question" : "questions"} to confirm</small></span><ChevronRight size={16}/></a></li>)}</ul> : <p className="rail-empty">Nothing to confirm. When Trace is unsure about a work, its questions collect here.</p>}
        {shared && <button className="rail-connection" onClick={() => setTag(shared.tag)}><span className="connection-thumbs">{shared.records.slice(0, 3).map(record => <ArtImage key={record.id} src={recordImage(record)} alt=""/>)}</span><span><strong>{shared.records.length} works share {uiText(shared.tag).toLowerCase()}</strong><small>{shared.records.slice(0, 3).map(record => recordTitle(record)).join(", ")}</small></span></button>}
      </aside>
      </section> : tab === "profile" ? <section className="profile-page"><header className="page-heading"><h1>My learning profile</h1><p>Every report follows your interests.</p></header><div className="profile-summary"><span className="profile-summary-icon"><UserRound size={25}/></span><div><h2>{uiText(profile.major)}</h2><p>{uiText(profile.stage)} · {uiText(profile.depth)} reports</p></div>{!SHOWCASE && isOwner && <button className="icon-button" aria-label="Edit learning profile" onClick={() => setEditingProfile(true)}><Settings2 size={19}/></button>}</div><div className="profile-details"><section><h3>Visit goals</h3><div className="tags">{profile.goals.map(value => <span className="tag" key={value}>{uiText(value)}</span>)}</div></section><section><h3>Learning focus</h3><div className="tags">{profile.focus.map(value => <span className="tag" key={value}>{uiText(value)}</span>)}</div></section></div>{!SHOWCASE && isOwner && <button className="button secondary profile-edit" onClick={() => setEditingProfile(true)}>Edit learning preferences</button>}<div className="profile-menu"><button onClick={() => download("Trace-personal-archive.json", JSON.stringify({ profile, records }, null, 2), "application/json")}><Download size={20}/><span><strong>Export all traces</strong><small>Keep source files, tags and added notes</small></span><ChevronRight size={17}/></button></div><div className="privacy-note"><ShieldCheck size={19}/><p>{SHOWCASE ? "In Trace itself, records and uploads stay in a local folder on your computer. This showcase holds a fixed sample." : access?.public ? "This Trace is shared: anyone with its link can see the traces and photos here. Location and camera details are removed from photos as they are added." : "Your records and uploads stay in the local Trace folder."} Inferences and your own notes keep their evidence labels.</p></div>{access?.public && <p className="owner-line">{access.owner ? <>You’re signed in as the owner. <button className="text-button" onClick={() => { setOwnerToken(""); load(); }}>Sign out</button></> : <button className="text-button" onClick={() => setOwnerDialog(true)}>Owner sign-in</button>}</p>}</section> : tab === "knowledge" ? <section className="utility-page"><button className="text-button back-link" onClick={() => go("profile")}><ChevronLeft size={17}/>My profile</button><KnowledgeBrowser/></section> : tab === "sources" ? <section className="utility-page"><button className="text-button back-link" onClick={() => go("profile")}><ChevronLeft size={17}/>My profile</button><SourcesView/></section> : <section className="library-page"><button className="text-button back-link" onClick={() => go("profile")}><ChevronLeft size={17}/>My profile</button><header className="page-heading"><h1>Collection library</h1><p>Search museum works and provenance. For techniques, tools and design principles, open <a href="#knowledge">learning knowledge</a>.</p></header><CatalogBrowser onChoose={setDetailArtwork}/></section>}
    </main>
    {!hideNavigation && <nav className="trace-bottom-nav" aria-label="Main navigation"><a href="#archive" className={tab === "archive" ? "selected" : ""} aria-current={tab === "archive" ? "page" : undefined}><Grid2X2 size={22}/><span>Traces</span></a>{!SHOWCASE && <button className="new-trace-button" aria-label="New trace, take a photo or upload" onClick={() => start()}><Plus size={28}/></button>}<a href="#profile" className={tab === "profile" ? "selected" : ""} aria-current={tab === "profile" ? "page" : undefined}><UserRound size={22}/><span>Profile</span></a></nav>}
    {ownerDialog && <OwnerSignIn onClose={() => setOwnerDialog(false)} onSignedIn={() => { setOwnerDialog(false); load(); setToast("Signed in as the owner"); }}/>}
    {capture && <Capture profile={profile || defaultProfile} initialArtwork={selectedArtwork} initialFiles={droppedFiles} onClose={() => { setCapture(false); setSelectedArtwork(null); setDroppedFiles([]); }} onAnalyze={analyze}/>}
    {detailArtwork && <Modal title="Collection record" onClose={() => setDetailArtwork(null)}><div className="art-detail"><div><ArtImage src={detailArtwork.localImage || detailArtwork.image} alt={detailArtwork.title}/></div><section><p className="subtle">{uiText(detailArtwork.sourceName)}</p><h3>{displayTitle(detailArtwork)}</h3><dl><dt>Artist</dt><dd>{detailArtwork.artist}</dd><dt>Date</dt><dd>{detailArtwork.date}</dd><dt>Medium</dt><dd>{detailArtwork.medium}</dd><dt>Dimensions</dt><dd>{detailArtwork.dimensions}</dd></dl>{detailArtwork.description && <p className="art-detail-description">{detailArtwork.description}</p>}<a className="source-link" href={detailArtwork.url} target="_blank" rel="noreferrer">View original source <ExternalLink size={13}/></a><p className="subtle">{detailArtwork.license}</p>{!SHOWCASE && <button className="button primary" onClick={() => start(detailArtwork)}>Start a trace with this work</button>}</section></div></Modal>}
    {toast && <div className="toast" role="status"><Check size={16}/>{toast}</div>}
  </div>;
}

// The owner pastes the key set on the server (TRACE_OWNER_TOKEN). It stays in this browser only.
function OwnerSignIn({ onClose, onSignedIn }: { onClose: () => void; onSignedIn: () => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    setOwnerToken(key.trim());
    try {
      const state = await api("/api/state");
      if (state.access?.owner) return onSignedIn();
      setOwnerToken(""); setError("That key wasn’t accepted. Check it and try again.");
    } catch (cause) { setOwnerToken(""); setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal title="Owner sign-in" onClose={onClose}><form className="owner-form" onSubmit={submit}>
    <label htmlFor="owner-key">Owner key</label>
    <input id="owner-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)} required minLength={24}/>
    <small>The key you set on the Trace server. It is kept in this browser only.</small>
    {error && <p className="notice error" role="alert">{error}</p>}
    <button className="button primary" disabled={busy || key.trim().length < 24}>{busy ? "Checking…" : "Sign in"}</button>
  </form></Modal>;
}
