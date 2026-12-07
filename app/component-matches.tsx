import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "./shared";
import { PartCrop } from "./part-crop";
import { cropForLibrary, type PartCrop as Crop } from "./part-crops";

type Candidate = {
  id: string; name: string; aka: string[]; role: string; looksLike: string; process: string; tryIt: string;
  fit: "strong" | "possible"; fits: string[]; partial: string[]; conflicts: string[]; test: string;
  source: { title: string; organization: string; url: string };
};
type Match = { described: boolean; cues: { id: string; label: string; kind: string }[]; candidates: Candidate[] };

// What a student might notice on a product; tapping adds it to the note for the next Send.
const prompts = [
  "A seam runs around the edge.",
  "No screws are visible.",
  "It has soft rubbery grips.",
  "It's one piece of metal.",
  "It vibrates.",
  "It's rechargeable.",
  "It plays sound.",
  "The buttons click.",
  "There's a glowing light ring.",
  "The frame is bent metal tube.",
];

export default function ComponentMatches({ recordId, version, crops = [], show, onDescribe }: {
  recordId: string; version: number; crops?: Crop[]; show: boolean; onDescribe?: (text: string) => void;
}) {
  const [match, setMatch] = useState<Match | null>(null);
  useEffect(() => {
    let active = true;
    api<Match>(`/api/records/${recordId}/components`).then(result => { if (active) setMatch(result); }).catch(() => { if (active) setMatch(null); });
    return () => { active = false; };
  }, [recordId, version]);
  if (!match || !show || (!match.candidates.length && !onDescribe)) return null;

  return <section className="sensor-matches component-matches" aria-labelledby="component-matches-title">
    <h2 id="component-matches-title">Parts and processes that could make this</h2>
    {match.candidates.length ? <>
      <p className="sensor-note">Ranked from what is visible and what you said it does, using Trace’s component library. Check before you rely on one.</p>
      <ul className="sensor-behaviors" aria-label="What Trace noticed">{match.cues.map(cue => <li key={cue.id} className={cue.kind === "context" ? "context" : ""}>{cue.label}</li>)}</ul>
      <ol className="sensor-list">{match.candidates.map(candidate => { const crop = cropForLibrary(crops, "component", candidate.id); return <li key={candidate.id} className="sensor-card">
        <div className="sensor-head">{crop && <PartCrop crop={crop} size={64}/>}<div className="sensor-title"><h3>{candidate.name}</h3>{candidate.aka.length > 0 && <p className="sensor-examples">{candidate.aka.join(" · ")}</p>}{crop && <p className="sensor-drawn">In your drawing: {crop.name}</p>}</div><span className={`sensor-fit ${candidate.fit}`}>{candidate.fit === "strong" ? "Strong fit" : "Possible"}</span></div>
        <p>{candidate.role}</p>
        <dl>
          {candidate.fits.length + candidate.partial.length > 0 && <div><dt>Fits</dt><dd>{[...candidate.fits, ...candidate.partial.map(item => `${item} (partly)`)].join("; ")}</dd></div>}
          {candidate.conflicts.length > 0 && <div><dt>Doesn’t fit</dt><dd>{candidate.conflicts.join("; ")}</dd></div>}
          <div><dt>How it’s made</dt><dd>{candidate.process}</dd></div>
          <div><dt>Check it</dt><dd>{candidate.test}</dd></div>
          <div><dt>Try it</dt><dd>{candidate.tryIt}</dd></div>
        </dl>
        <a href={candidate.source.url} target="_blank" rel="noreferrer">{candidate.source.organization}: {candidate.source.title} <ExternalLink size={12}/></a>
      </li>; })}</ol>
    </> : !onDescribe ? null : <>
      <p className="sensor-note">Look closely and tap what you notice or what it does. Trace will list the parts and processes that could make it when you send.</p>
      <div className="sensor-prompts">{prompts.map(text => <button key={text} type="button" onClick={() => onDescribe?.(text)}>{text}</button>)}</div>
    </>}
  </section>;
}
