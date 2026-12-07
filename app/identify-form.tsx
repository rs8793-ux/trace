import { useState } from "react";
import { Loader2 } from "lucide-react";
import { type Artwork, displayTitle } from "@/lib/domain";
import { api, jsonRequest, ArtImage } from "./shared";

type Candidate = { artwork: Artwork; score: number };
type Result = { status: "matched" | "choose" | "none"; candidates: Candidate[] };
export type TypedDetails = { title: string; artist: string; year: string };

// The student types what the wall label says; Trace looks up the collection record itself.
export default function IdentifyForm({ busy, onLink, onKeepTyped }: {
  busy: boolean;
  onLink: (artwork: Artwork) => void;
  onKeepTyped: (details: TypedDetails) => void;
}) {
  const [details, setDetails] = useState<TypedDetails>({ title: "", artist: "", year: "" });
  const [result, setResult] = useState<Result | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const change = (key: keyof TypedDetails) => (event: React.ChangeEvent<HTMLInputElement>) => { setDetails({ ...details, [key]: event.target.value }); setResult(null); };

  async function find(event: React.FormEvent) {
    event.preventDefault();
    setSearching(true); setError("");
    try {
      const found = await api<Result>("/api/identify", jsonRequest("POST", details));
      if (found.status === "matched") { onLink(found.candidates[0].artwork); return; }
      setResult(found);
    } catch (cause) { setError((cause as Error).message); }
    finally { setSearching(false); }
  }

  return <form className="identify-form" onSubmit={find}>
    <p className="identify-intro">Type what the wall label says. Trace checks the collection records and links the work when the title, artist or year line up.</p>
    <label className="field-label">Title<input value={details.title} onChange={change("title")} maxLength={300} placeholder="e.g. Wheat Field with Cypresses" autoFocus/></label>
    <div className="identify-row">
      <label className="field-label">Artist<input value={details.artist} onChange={change("artist")} maxLength={300} placeholder="e.g. Vincent van Gogh"/></label>
      <label className="field-label identify-year">Year<input value={details.year} onChange={change("year")} maxLength={20} inputMode="numeric" placeholder="1889"/></label>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {result?.status === "choose" && <div className="identify-results" role="status">
      <p>Is it one of these?</p>
      {result.candidates.map(({ artwork }) => <button type="button" key={artwork.id} className="identify-candidate" disabled={busy} onClick={() => onLink(artwork)}>
        <span className="identify-thumb">{(artwork.localImage || artwork.image) && <ArtImage src={artwork.localImage || artwork.image} alt=""/>}</span>
        <span><strong>{displayTitle(artwork)}</strong><small>{[artwork.artist, artwork.date].filter(Boolean).join(", ")}</small></span>
      </button>)}
      <button type="button" className="text-button" disabled={busy} onClick={() => onKeepTyped(details)}>None of these. Keep what I typed</button>
    </div>}
    {result?.status === "none" && <div className="identify-results" role="status">
      <p>This work isn’t in the collection records yet. Your details will be saved as your note, and the analysis will use them.</p>
      <button type="button" className="button primary" disabled={busy} onClick={() => onKeepTyped(details)}>Save my details</button>
    </div>}
    {!result && <button className="button primary" disabled={busy || searching || (!details.title.trim() && !details.artist.trim())}>{searching ? <><Loader2 size={17} className="spinning"/>Checking…</> : "Find this work"}</button>}
  </form>;
}
