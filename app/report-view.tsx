import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronLeft, Star, Share2, ArrowUp, Camera, Mic, Check, ExternalLink, Download, X, Info } from "lucide-react";
import { type StudyRecord, type Profile, type Artwork, relatedRecords, makeReport, displayTitle, displayRecordTitle, uiText, noteText, displayTags, sharedTags, getLearningDomain, learningGuidance } from "@/lib/domain";
import { EvidenceBadge, Modal, api, jsonRequest, exportOutline, download } from "./shared";
import IdentifyForm, { type TypedDetails } from "./identify-form";
import SensorMatches from "./sensor-matches";
import BuildOptions from "./build-options";
import TechniqueMatches from "./technique-matches";
import ComponentMatches from "./component-matches";
import { useIllustration } from "./illustration";
import { partCrops } from "./part-crops";
import { SHOWCASE, assetUrl } from "./hosting";
// Loaded only when a report has an exploded view.
const ExplodedView = lazy(() => import("./exploded-view"));

export default function ReportView({ record, records, profile, onSave, onRecordChange, onBack, onOpen, canEdit = true }: {
  record: StudyRecord; records: StudyRecord[]; profile: Profile; canEdit?: boolean;
  onSave: (record: StudyRecord) => Promise<boolean>; onRecordChange: (record: StudyRecord) => void;
  onBack: () => void; onOpen: (id: string) => void;
}) {
  // The showcase never changes anything; on the shared server only the trace's maker (or the owner) can.
  const readOnly = SHOWCASE || !canEdit;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [identify, setIdentify] = useState(false);
  const [custom, setCustom] = useState("");
  // Answers picked on the question cards wait here until the student presses Send once.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [answerText, setAnswerText] = useState("");
  const [activePin, setActivePin] = useState<number | null>(null);
  const [share, setShare] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [selectedImage, setSelectedImage] = useState("");
  const [aspect, setAspect] = useState(1.25);
  const [cloudAvailable, setCloudAvailable] = useState<boolean | null>(null);
  // The exploded drawing is shared: the reveal shows it, and the cards below show parts cut from it.
  const illustration = useIllustration(record.id, record.version, !!record.exploded);
  const drawing = illustration.state?.status === "ready" ? illustration.state : null;
  const crops = partCrops(record.exploded, drawing);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const images = record.assets.filter(asset => asset.type.startsWith("image/") || (asset.type.startsWith("video/") && !!asset.previewUrl));
  const initialImage = images.find(asset => asset.role === "整体") || images[0];
  const catalogImage = record.artwork?.localImage || record.artwork?.image;
  const usesReferenceImage = !!record.analysis?.referenceImage && !!catalogImage;
  const imageId = selectedImage || (usesReferenceImage ? "catalog" : initialImage?.id || "catalog");
  const currentImage = images.find(asset => asset.id === imageId);
  const image = assetUrl(currentImage ? currentImage.previewUrl || `/api/files/${currentImage.id}` : catalogImage);
  const imageIndex = currentImage ? images.findIndex(asset => asset.id === currentImage.id) : -1;
  const analysis = record.analysis;
  const knownDomain = record.artwork ? getLearningDomain(record.artwork, { major: "" }) : "general";
  const roomDomain = knownDomain !== "general" ? knownDomain : analysis?.semanticStatus === "grounded" && analysis.semanticDomain && analysis.semanticDomain !== "general" ? analysis.semanticDomain : "general";
  const localOnly = !analysis?.engine?.includes("openai");
  const pixelLabels = ["主要色块", "较亮的区域", "细节密集处", "较深的色块", "Main color", "Lighter area", "Detail-rich area", "Darker area"];
  const hasLegacyPixelStats = localOnly && record.annotations.some(annotation => pixelLabels.includes(annotation.label || ""));
  const pins = record.annotations.filter(annotation => !(localOnly && pixelLabels.includes(annotation.label || "")) && (annotation.assetId === imageId || (!annotation.assetId && annotation.imageIndex === imageIndex))).slice(0, 4);
  const related = relatedRecords(record, records);
  const builds = record.sections.filter(section => section.id.startsWith("build-"));
  const visibleSections = record.sections.filter(section => !section.id.startsWith("build-") && !(hasLegacyPixelStats && ["summary", "visual"].includes(section.id)));
  const summary = visibleSections.find(section => section.id === "summary") || visibleSections.find(section => section.id === "visual") || visibleSections.find(section => section.evidence === "observed" && section.id !== "ocr") || visibleSections.find(section => section.id === "field-note") || (!hasLegacyPixelStats ? visibleSections.find(section => section.id === "learning") || visibleSections.find(section => section.id !== "catalog" && section.id !== "identity") : undefined);
  const additions = record.sections.filter(section => section.id.startsWith("note-") || section.id.startsWith("update-") || section.id === "followup");
  const imageWidth = pins.length ? Math.min(510, 490 * aspect) : Math.min(850, 650 * aspect);
  const imageHeight = imageWidth / aspect;
  const imageX = (1000 - imageWidth) / 2;
  const imageY = (820 - imageHeight) / 2;
  const endpoints = [{ x: 220, y: 125 }, { x: 780, y: 145 }, { x: 220, y: 665 }, { x: 780, y: 665 }];

  useEffect(() => { let active = true; api("/api/recognition").then(result => { if (active) setCloudAvailable(!!result.cloudAnalysis); }).catch(() => { if (active) setCloudAvailable(null); }); return () => { active = false; }; }, []);
  useEffect(() => { setSelectedImage(""); setActivePin(null); setNote(""); setExpanded(false); setFeedback(""); setError(""); }, [record.id]);
  useEffect(() => {
    if (!image) return;
    let active = true;
    const element = new Image();
    element.onload = () => { if (active && element.naturalWidth && element.naturalHeight) setAspect(element.naturalWidth / element.naturalHeight); };
    element.src = image;
    return () => { active = false; };
  }, [image]);
  async function save(next: StudyRecord, message: string) {
    setBusy(true); setError("");
    try { const ok = await onSave(next); if (ok) setFeedback(message); return ok; }
    catch (cause) { setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function sendSupplement(text: string, questionId?: string, answer?: string, assets?: unknown[]) {
    setBusy(true); setError("");
    try {
      const response = await api(`/api/records/${record.id}/supplement`, jsonRequest("POST", { text, questionId, answer, assets }));
      onRecordChange(response.record); setFeedback("Your notes are saved. Related analysis and tags have been updated."); return true;
    } catch (cause) { setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function reanalyze() {
    setBusy(true); setReanalyzing(true); setError("");
    try {
      const response = await api(`/api/records/${record.id}/reanalyze`, jsonRequest("POST", {}));
      onRecordChange(response.record);
      for (const extra of response.records || []) if (extra.id !== response.record.id) onRecordChange(extra);
      setSelectedImage(""); setActivePin(null);
      setFeedback("Your uploads have been analyzed again and this trace has been updated.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); setReanalyzing(false); }
  }
  const draftCount = Object.keys(drafts).length;
  // One request for every selected answer plus the typed note; the server regenerates the report once.
  async function supplement() {
    if (!note.trim() && !draftCount) return;
    const answers = Object.entries(drafts).map(([questionId, value]) => ({ questionId, answer: uiText(value), question: uiText(record.questions.find(item => item.id === questionId)?.question || "") }));
    setBusy(true); setError("");
    try {
      const response = await api(`/api/records/${record.id}/supplement`, jsonRequest("POST", { text: note.trim() || undefined, answers: answers.length ? answers : undefined }));
      onRecordChange(response.record); setNote(""); setDrafts({}); setCustom("");
      setFeedback(answers.length ? "Report updated with your answers." : "Your note is saved and the report is updated.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  function answer(id: string, value: string) {
    setDrafts(current => { const next = { ...current }; if (next[id] === value || !value.trim()) delete next[id]; else next[id] = value; return next; });
    setCustom(""); setAnswerText("");
  }
  async function keepTyped(details: TypedDetails) {
    const text = [details.title && `Title: ${details.title}`, details.artist && `Artist: ${details.artist}`, details.year && `Year: ${details.year}`].filter(Boolean).join("\n");
    if (!text) return;
    if (await sendSupplement(`From the wall label:\n${text}`)) setIdentify(false);
  }
  async function selectArtwork(artwork: Artwork) {
    const generated = makeReport({ artwork, assets: record.assets, title: record.title, exhibition: record.exhibition, note: "", profile });
    if (await save({ ...record, artwork, title: displayTitle(artwork), sections: [generated.sections[0], ...record.sections.filter(section => !["catalog", "identity"].includes(section.id))], tags: [...new Set([...record.tags, ...generated.tags])].slice(0, 40) }, "Artwork details updated. Your existing field notes are preserved.")) setIdentify(false);
  }
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    if (list.length + record.assets.length > 8) { setError("A trace can hold up to 8 files."); return; }
    setBusy(true); setError("");
    const assets = [];
    try {
      for (const file of Array.from(list)) { const form = new FormData(); form.append("file", file); assets.push(await api("/api/files", { method: "POST", body: form })); }
      await sendSupplement("New field material added. Update the relevant analysis using these files.", undefined, undefined, assets);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <article className="sketch-report">
    <div className="report-main">
    <header className="sketch-toolbar"><button className="round-control" aria-label="Back to your traces" onClick={onBack}><ChevronLeft size={19}/></button><span>{/(openai|anthropic|model)\+/.test(analysis?.engine || "") ? "AI analysis" : "Learning report"}</span><div>{!readOnly && <button className={`round-control ${record.favorite ? "favorited" : ""}`} aria-label={record.favorite ? "Remove bookmark" : "Bookmark report"} aria-pressed={record.favorite} disabled={busy} onClick={() => save({ ...record, favorite: !record.favorite }, record.favorite ? "Bookmark removed" : "Report bookmarked")}><Star size={17} fill={record.favorite ? "currentColor" : "none"}/></button>}<button className="round-control" aria-label="Export report" onClick={() => setShare(true)}><Share2 size={17}/></button></div></header>
    {/* With an exploded view, the labelled drawing replaces the annotated photo. */}
    {!record.exploded && <>
    <div className={`sketch-figure ${!pins.length ? "no-pins" : ""}`} aria-label="Artwork and analysis annotations">
      {image ? <><svg className="art-diagram" viewBox="0 0 1000 820" role="img" aria-label={`Annotated analysis of ${displayRecordTitle(record)}`}><rect x={imageX - 6} y={imageY - 6} width={imageWidth + 12} height={imageHeight + 12} rx="3" fill="#fff" stroke="#cfd4cc" strokeWidth="2"/><image href={image} x={imageX} y={imageY} width={imageWidth} height={imageHeight} preserveAspectRatio="xMidYMid meet"/>{pins.map((annotation, index) => { const x = imageX + annotation.x * imageWidth, y = imageY + annotation.y * imageHeight, end = endpoints[index]; return <g key={annotation.id}><line x1={x} y1={y} x2={end.x} y2={end.y} stroke="#6c43d6" strokeWidth="2.5"/><circle cx={x} cy={y} r="12" fill="#fff" stroke="#6c43d6" strokeWidth="5"/></g>; })}</svg>{pins.map((annotation, index) => <button key={annotation.id} className={`sketch-callout callout-${index + 1} ${activePin === index ? "active" : ""}`} onClick={() => setActivePin(activePin === index ? null : index)} aria-expanded={activePin === index}><strong>{annotation.evidence === "user_provided" ? annotation.label || `Visual observation ${index + 1}` : uiText(annotation.label || `Visual observation ${index + 1}`)}</strong><span>{annotation.evidence === "user_provided" ? annotation.short || annotation.note : uiText(annotation.short || annotation.note)}</span><EvidenceBadge kind={annotation.evidence}/></button>)}{!pins.length && <div className="pending-analysis"><span>{usesReferenceImage && imageId !== "catalog" ? "Original field material" : analysis?.status === "pending" ? "Your photos are saved" : "Artwork analysis needs more evidence"}</span><p>{usesReferenceImage && imageId !== "catalog" ? "Switch to the collection reference image to see the annotations." : "This photo is saved. Add a label or a specific observation; image statistics do not establish artistic technique."}</p></div>}</> : <div className="sketch-no-image"><Camera size={28}/><p>Your description is saved. You can add a photo or sketch below.</p></div>}
    </div>
    {usesReferenceImage && <p className="reference-image-note"><Info size={13}/><span>{pins.length ? "Annotations use the collection reference image. Switch images to view your original label." : imageId === "catalog" ? "Showing the collection reference image. Original uploads remain available." : "Showing your original upload. The collection reference image remains available."}</span></p>}
    {(images.length > 1 || (usesReferenceImage && images.length > 0)) && <div className="report-image-strip" aria-label="Switch between the reference image and your uploads">{usesReferenceImage && <button className={imageId === "catalog" ? "selected" : ""} aria-pressed={imageId === "catalog"} onClick={() => { setSelectedImage("catalog"); setActivePin(null); }}><img src={assetUrl(catalogImage)} alt="Collection reference"/><span>Collection reference</span></button>}{images.map(asset => <button className={imageId === asset.id ? "selected" : ""} aria-pressed={imageId === asset.id} key={asset.id} onClick={() => { setSelectedImage(asset.id); setActivePin(null); }}><img src={assetUrl(asset.previewUrl || `/api/files/${asset.id}`)} alt={asset.name}/><span>{usesReferenceImage && asset.role === "展签" ? "Original label" : uiText(asset.role)}</span></button>)}</div>}
    {activePin !== null && pins[activePin] && <div className="pin-explanation"><div><p>{pins[activePin].evidence === "user_provided" ? pins[activePin].note : uiText(pins[activePin].note)}</p>{pins[activePin].reason && <small>{uiText(pins[activePin].reason || "")}</small>}{pins[activePin].sourceUrl && <a href={pins[activePin].sourceUrl} target="_blank" rel="noreferrer">View annotation source <ExternalLink size={12}/></a>}</div><button className="icon-button" aria-label="Close annotation details" onClick={() => setActivePin(null)}><X size={15}/></button></div>}
    </>}
    {/* With an exploded view the report opens on the photo, which comes apart as the student scrolls. */}
    {record.exploded && <Suspense fallback={<div className="exploded exploded-loading" aria-busy="true">Preparing the exploded view…</div>}><ExplodedView view={record.exploded} illustration={readOnly ? { state: illustration.state } : illustration} crops={crops} photo={image || undefined} title={displayRecordTitle(record)}/></Suspense>}
    <header className="sketch-heading"><h1>{displayRecordTitle(record)}</h1><p>{record.artwork ? [record.artwork.artist, record.artwork.date, record.artwork.medium].filter(Boolean).join(", ") : "Artwork identity unconfirmed"}</p>{(record.title.length > 80 || (record.artwork?.artist.length || 0) > 100) && <details className="long-work-details"><summary>Show full title and artist</summary><strong>{displayRecordTitle(record)}</strong>{record.artwork?.artist && <p>{record.artwork.artist}</p>}</details>}</header>
    <div className="sketch-summary"><p>{hasLegacyPixelStats && !summary ? "Your photo is preserved. The earlier color and edge statistics were withdrawn because they do not explain the artwork’s technique or technology." : summary ? summary.evidence === "user_provided" ? noteText(summary.body) : summary.id === "ocr" ? summary.body : uiText(summary.body) : "Your field material is saved in this trace. Questions about the artwork and its making are collected below."}</p></div>
    <BuildOptions builds={builds} crops={crops}/>
    <SensorMatches recordId={record.id} version={record.version} crops={crops} interactive={record.analysis?.semanticDomain === "interaction_design"} onDescribe={readOnly ? undefined : text => { setNote(current => current.includes(text) ? current : [current.trim(), text].filter(Boolean).join(" ")); inputRef.current?.focus(); }}/>
    <ComponentMatches recordId={record.id} version={record.version} crops={crops} show={record.analysis?.semanticDomain === "product_design"} onDescribe={readOnly ? undefined : text => { setNote(current => current.includes(text) ? current : [current.trim(), text].filter(Boolean).join(" ")); inputRef.current?.focus(); }}/>
    <TechniqueMatches recordId={record.id} version={record.version} show={!["interaction_design", "product_design"].includes(record.analysis?.semanticDomain || "")} onDescribe={readOnly ? undefined : text => { setNote(current => current.includes(text) ? current : [current.trim(), text].filter(Boolean).join(" ")); inputRef.current?.focus(); }}/>
    {cloudAvailable === false && <p className="visual-capability-note"><Info size={15}/><span>Local matching and OCR only. General visual analysis requires a configured model. References below explain knowledge; they do not identify this work’s tools or the creator’s intention.</span></p>}
    <div className="analysis-note"><button onClick={() => setShowAnalysis(!showAnalysis)} aria-expanded={showAnalysis}><Info size={13}/>{!analysis ? "Analysis details and reanalysis" : analysis.status === "matched" ? "Matched to the collection" : analysis.status === "needs_confirmation" ? "Confirm the artwork match" : analysis.status === "pending" ? "Uploads awaiting analysis" : "Artwork identity unconfirmed"}</button>{showAnalysis && <div>{analysis ? <><p>Identification method: {analysis.matchingMethod || analysis.engine || "Field material analysis"}</p>{analysis.warnings?.map((warning, index) => <p key={index}>{uiText(warning)}</p>)}{analysis.ocrText && <details><summary>Text read from the label</summary><p>{analysis.ocrText}</p></details>}</> : <p>You can analyze the saved uploads again to update this report.</p>}{!readOnly && <button className="button secondary reanalyze-button" disabled={busy || !record.assets.some(asset => asset.type.startsWith("image/") || asset.type.startsWith("video/"))} onClick={reanalyze}>{reanalyzing ? "Analyzing again…" : "Analyze uploads again"}</button>}{!readOnly && !record.assets.some(asset => asset.type.startsWith("image/") || asset.type.startsWith("video/")) && <p className="reanalyze-help">Add a photo or video below before analyzing again.</p>}</div>}</div>
    <button className="breakdown-link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? "Hide full breakdown" : "Full breakdown and learning path"}</button>
    {expanded && <div className="sketch-breakdown">{visibleSections.filter(section => section.id !== summary?.id && !additions.some(addition => addition.id === section.id)).map(section => <section key={section.id}><div><h2>{uiText(section.title)}</h2><EvidenceBadge kind={section.evidence}/></div><p>{section.evidence === "user_provided" ? noteText(section.body) : section.id === "ocr" ? section.body : uiText(section.body)}</p>{section.reason && <small>{uiText(section.reason)}</small>}{section.sourceUrl && <a href={section.sourceUrl} target="_blank" rel="noreferrer">View source <ExternalLink size={12}/></a>}</section>)}<div className="tags">{displayTags(record.tags).map(tag => <span className="tag" key={tag}>{tag}</span>)}</div></div>}
    </div>
    <section className="sketch-conversation" aria-labelledby="conversation-title">
      <header className="conversation-head"><span className="brand-orb" aria-hidden="true"/><h2 id="conversation-title">Look a little closer</h2></header>
      <div className="question-card-strip">{record.questions.map(question => <div className={`followup-card ${question.answer ? "is-answered" : ""}`} key={question.id}><small>{question.id.includes("identity") ? "Not sure, can you check?" : question.id.includes("focus") ? "Explore what interests you" : "Add a field detail"}</small><p>{uiText(question.question)}</p>{question.answer ? <div className="answered"><Check size={14}/><span>{question.options.some(option => uiText(option) === uiText(question.answer)) ? uiText(question.answer) : question.answer}</span></div> : readOnly ? null : <><div className="response-chips">{question.options.map(option => <button disabled={busy} key={option} className={drafts[question.id] === option ? "selected" : ""} aria-pressed={drafts[question.id] === option} onClick={() => answer(question.id, option)}>{uiText(option)}</button>)}{drafts[question.id] && !question.options.includes(drafts[question.id]) && <button className="selected" aria-pressed="true" disabled={busy} onClick={() => answer(question.id, drafts[question.id])}>{drafts[question.id]}</button>}</div><button className="custom-answer-link" onClick={() => { setCustom(custom === question.id ? "" : question.id); setAnswerText(""); }}>Add my own answer</button>{custom === question.id && <form onSubmit={event => { event.preventDefault(); answer(question.id, answerText); }}><input aria-label="Your answer" value={answerText} onChange={event => setAnswerText(event.target.value)} maxLength={2000}/><button className="send-button" disabled={busy || !answerText.trim()} aria-label="Send answer"><ArrowUp size={17}/></button></form>}</>}</div>)}{record.questions.length < 3 && <div className="followup-card observation-card"><small>Try it in the room</small><p>{learningGuidance[roomDomain].roomQuestion}</p>{!readOnly && <button className="custom-answer-link" onClick={() => inputRef.current?.focus()}>Add my observation</button>}</div>}</div>
      {additions.length > 0 && <div className="conversation-updates">{additions.map(section => <section key={section.id}><div><h2>{uiText(section.title)}</h2><EvidenceBadge kind={section.evidence}/></div><p>{section.evidence === "user_provided" ? noteText(section.body) : section.id === "ocr" ? section.body : uiText(section.body)}</p>{section.reason && <small>{uiText(section.reason)}</small>}</section>)}</div>}
      {record.assets.filter(asset => asset.type.startsWith("audio/")).map(asset => <div className="audio-note" key={asset.id}><p>{asset.name}</p><audio controls src={assetUrl(`/api/files/${asset.id}`)}/><small>Field recording; not automatically transcribed</small></div>)}
      {record.assets.filter(asset => asset.type.startsWith("video/")).map(asset => <div className="video-note" key={asset.id}><video src={assetUrl(`/api/files/${asset.id}`)} controls playsInline preload="metadata"/><small>{asset.name}</small></div>)}
      <div className="report-secondary-actions">{!readOnly && <button onClick={() => setIdentify(true)}>Correct artwork details</button>}{record.artwork?.url && <a href={record.artwork.url} target="_blank" rel="noreferrer">Collection source <ExternalLink size={11}/></a>}</div>
      {related.length > 0 && <div className="sketch-related"><strong>Connect it to earlier traces</strong>{related.map(item => <button key={item.id} onClick={() => onOpen(item.id)}>{displayRecordTitle(item)}<small>Shared tags: {sharedTags(record, item).slice(0, 2).join(", ")}</small></button>)}</div>}
      {(draftCount > 0 || busy) && <p className="batch-status" role="status">{busy ? "Updating the report…" : `${draftCount} ${draftCount === 1 ? "answer" : "answers"} selected. Add anything else, then send once to update the report.`}</p>}
      {readOnly && !SHOWCASE && <p className="readonly-note">Someone else made this trace, so only they can add to it. Start your own trace to ask Trace about a work.</p>}{!readOnly && <><div className="chat-composer"><label className="sr-only" htmlFor="report-chat">Add a note or ask a question</label><textarea id="report-chat" ref={inputRef} value={note} onChange={event => setNote(event.target.value)} maxLength={10000} rows={1} placeholder="Add what you know, e.g. what the guide said…" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); supplement(); } }}/><div><button className="composer-tool" aria-label="Add an audio recording" disabled={busy} onClick={() => { if (fileRef.current) { fileRef.current.accept = "audio/webm,audio/mp4,audio/mpeg,audio/ogg"; fileRef.current.click(); } }}><Mic size={17}/></button><button className="composer-tool" aria-label="Add a photo or video" disabled={busy} onClick={() => { if (fileRef.current) { fileRef.current.accept = "image/*,video/mp4,video/webm"; fileRef.current.click(); } }}><Camera size={17}/></button><button className="send-button" aria-label={draftCount ? `Send ${draftCount} answers${note.trim() ? " and your note" : ""}` : "Send note"} disabled={busy || (!note.trim() && !draftCount)} onClick={supplement}><ArrowUp size={20}/></button></div></div>
      <input ref={fileRef} hidden type="file" multiple onChange={event => { attach(event.target.files); event.target.value = ""; }}/></>}
      {error && <p className="report-feedback error" role="alert">{error}</p>}{feedback && <p className="report-feedback" role="status"><Check size={14}/>{feedback}</p>}
    </section>
    {identify && <Modal title="Correct artwork details" locked={busy} onClose={() => setIdentify(false)}><div className="modal-content"><IdentifyForm busy={busy} onLink={selectArtwork} onKeepTyped={keepTyped}/></div></Modal>}
    {share && <Modal title="Export learning report" onClose={() => setShare(false)}><div className="export-options"><button className="button secondary" onClick={() => { setShare(false); setExpanded(true); setTimeout(() => window.print(), 150); }}><Share2 size={17}/>Save as PDF</button><button className="button secondary" onClick={() => exportOutline(record)}><Download size={17}/>Export study outline</button><button className="text-button" onClick={() => download(`Trace-${record.id}.json`, JSON.stringify(record, null, 2), "application/json")}>Export full trace as JSON</button></div></Modal>}
  </article>;
}
