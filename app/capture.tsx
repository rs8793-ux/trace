import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Upload, Mic, Square, FileText, CheckCircle2, X, Film, Loader2, Layers3 } from "lucide-react";
import { type Artwork, type Asset, type Profile, uiText } from "@/lib/domain";
import { api, Modal, ArtImage } from "./shared";

export type AnalysisInput = { assets: Asset[]; note: string; focus: string[]; artworkId?: string; requestId: string };
export default function Capture({ profile, onClose, onAnalyze, initialArtwork, initialFiles }: {
  profile: Profile; onClose: () => void; onAnalyze: (input: AnalysisInput) => Promise<void>; initialArtwork?: Artwork | null; initialFiles?: File[];
}) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [note, setNote] = useState("");
  const [focus, setFocus] = useState<string[]>(profile.focus.length ? profile.focus : ["怎么做出来的"]);
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [alternative, setAlternative] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const requestId = useRef(crypto.randomUUID());
  const locked = busy || analyzing || recording;

  useEffect(() => () => {
    if (recorderRef.current?.state === "recording") { recorderRef.current.onstop = null; recorderRef.current.stop(); }
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    const limit = setTimeout(() => recorderRef.current?.stop(), 60000);
    return () => { clearInterval(timer); clearTimeout(limit); };
  }, [recording]);
  useEffect(() => {
    if (!assets.length && !note.trim()) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [assets.length, note]);
  // Files dropped on the home page arrive here once, when the dialog opens.
  const receivedInitial = useRef(false);
  useEffect(() => {
    if (receivedInitial.current || !initialFiles?.length) return;
    receivedInitial.current = true;
    upload(initialFiles);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function upload(files: FileList | File[] | null) {
    if (!files?.length || locked) return;
    if (assets.length + files.length > 8) { setError("Add up to 8 files per trace. You can add more context in the report."); return; }
    setBusy(true); setError("");
    try {
      for (const [index, file] of Array.from(files).entries()) {
        if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name} is larger than 10 MB. Compress it before uploading.`);
        setStatus(`Saving file ${index + 1} of ${files.length}…`);
        const form = new FormData(); form.append("file", file);
        const asset = await api("/api/files", { method: "POST", body: form });
        setAssets(current => [...current, asset]);
      }
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); setStatus(""); }
  }
  async function remove(asset: Asset) {
    setBusy(true); setError("");
    try { await api(`/api/files/${asset.id}`, { method: "DELETE" }); setAssets(current => current.filter(item => item.id !== asset.id)); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  function close() {
    if (locked) return;
    if ((assets.length || note.trim()) && !window.confirm("This trace has not been analyzed or saved yet. Discard this upload?")) return;
    for (const asset of assets) api(`/api/files/${asset.id}`, { method: "DELETE" }).catch(() => {});
    onClose();
  }
  async function analyze() {
    if (locked || (!assets.length && !note.trim() && !initialArtwork)) return;
    setAnalyzing(true); setError(""); setStatus("Identifying your files, checking sources and building the report…");
    try { await onAnalyze({ assets, note, focus, artworkId: initialArtwork?.id, requestId: requestId.current }); }
    catch (cause) { setError((cause as Error).message); }
    finally { setAnalyzing(false); setStatus(""); }
  }
  async function recordAudio() {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("This browser does not support recording. Write a description or upload an audio file instead.");
      streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(streamRef.current); recorderRef.current = recorder; chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        setRecording(false); streamRef.current?.getTracks().forEach(track => track.stop());
        const type = recorder.mimeType.split(";")[0];
        const form = new FormData(); form.append("file", new File(chunksRef.current, `field-recording.${type.includes("mp4") ? "m4a" : "webm"}`, { type }));
        setBusy(true); setStatus("Saving recording…");
        api("/api/files", { method: "POST", body: form }).then(asset => setAssets(current => [...current, asset])).catch(cause => setError(cause.message)).finally(() => { setBusy(false); setStatus(""); });
      };
      recorder.start(); setSeconds(0); setRecording(true);
    } catch (cause) { streamRef.current?.getTracks().forEach(track => track.stop()); setError((cause as Error).message); }
  }
  return <Modal title="New trace" onClose={close} locked={locked} wide>
    <div className="capture-page">
      <div className="capture-main">
      <div className="capture-context"><span className="context-icon"><Layers3 size={20}/></span><div><strong>Capture a discovery</strong><p>Upload the whole work, details and wall label together.</p></div></div>
      <div className="capture-grid" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); upload(event.dataTransfer.files); }}>
        {initialArtwork && <div className="capture-tile"><ArtImage src={initialArtwork.localImage || initialArtwork.image} alt={initialArtwork.title}/><span className="tile-count">Source</span><span className="tile-caption">Linked collection image</span></div>}
        {assets.map((asset, index) => <div className="capture-tile" key={asset.id}>{asset.type.startsWith("image/") ? <ArtImage src={asset.previewUrl || `/api/files/${asset.id}`} alt={asset.name}/> : asset.type.startsWith("video/") ? <><video src={`/api/files/${asset.id}`} muted playsInline preload="metadata"/><Film className="media-symbol" size={30}/></> : <div className="recording-tile"><Mic size={30}/><span>{asset.name}</span></div>}<span className="tile-count">{index + 1}</span><span className="tile-caption">{asset.type.startsWith("audio/") ? "Audio note" : asset.type.startsWith("video/") ? "Video" : asset.classificationStatus === "detected" ? uiText(asset.role) : "To identify"}</span><button className="remove-file" aria-label={`Remove ${asset.name}`} disabled={locked} onClick={() => remove(asset)}><X size={14}/></button></div>)}
        {assets.length < 8 && <button className={`capture-add ${!assets.length && !initialArtwork ? "first-upload" : ""}`} disabled={locked} onClick={() => inputRef.current?.click()}><ImagePlus size={31}/><strong>{assets.length || initialArtwork ? "Add more" : "Add your photos"}</strong><span>{!assets.length && !initialArtwork ? "Choose one or more from your library" : "Whole work, detail or wall label"}</span></button>}
      </div>
      <input ref={inputRef} hidden type="file" multiple accept="image/*,video/mp4,video/webm,audio/webm,audio/mp4,audio/mpeg,audio/ogg" onChange={event => { upload(event.target.files); event.target.value = ""; }}/>
      <input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={event => { upload(event.target.files); event.target.value = ""; }}/>
      {!!assets.length && <div className="capture-group-note"><CheckCircle2 size={18}/><p>{assets.length} {assets.length === 1 ? "file" : "files"} collected. Trace will group the images, identify the work and check sources. Follow-up questions appear below the report.</p></div>}
      </div>
      <div className="capture-side">
      <fieldset className="capture-focus"><legend>Focus this trace on</legend><div className="choice-pills">{["怎么做出来的", "能不能复刻", "构图与色彩", "历史与语境"].map(value => <label key={value} className={focus.includes(value) ? "selected" : ""}><input type="checkbox" checked={focus.includes(value)} onChange={() => setFocus(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value])}/>{uiText(value)}</label>)}</div></fieldset>
      <section className="no-photo"><h3>No photos allowed?</h3><div><button disabled={locked} onClick={() => cameraRef.current?.click()}><FileText size={19}/><span>Scan label / sketch</span></button><button disabled={locked} onClick={() => setAlternative(!alternative)}><BookIcon/><span>Describe it</span></button><button disabled={busy || analyzing} onClick={() => recording ? recorderRef.current?.stop() : recordAudio()}>{recording ? <Square size={18}/> : <Mic size={19}/>}<span>{recording ? `Stop recording · ${seconds}s` : "Audio note"}</span></button></div></section>
      {alternative && <label className="field-label capture-description">Describe what you see<textarea value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={10000} placeholder="What the work looks like, what the label says, or a question you have…"/></label>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {status && <div className="analysis-progress" role="status"><Loader2 size={18} className="spinning"/><p>{status}</p></div>}
      <p className="upload-limits">Up to 10 MB per file. Uncertain matches stay open for you to confirm.</p>
      <footer className="capture-footer"><button className="button primary" disabled={locked || (!assets.length && !note.trim() && !initialArtwork)} onClick={analyze}>{locked ? <><Loader2 size={18} className="spinning"/>{analyzing ? "Analyzing…" : recording ? "Recording…" : "Uploading…"}</> : `Analyze ${assets.length ? `${assets.length} ${assets.length === 1 ? "file" : "files"}` : initialArtwork ? "this work" : "description"}`}</button></footer>
      </div>
    </div>
  </Modal>;
}
function BookIcon() { return <FileText size={19}/>; }
