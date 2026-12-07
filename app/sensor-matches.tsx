import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "./shared";
import { PartCrop } from "./part-crop";
import { cropForLibrary, type PartCrop as Crop } from "./part-crops";

type Candidate = {
  id: string; name: string; examples: string[]; detects: string; range: string; software: string[];
  fit: "strong" | "possible"; fits: string[]; partial: string[]; conflicts: string[]; test: string;
  source: { title: string; organization: string; url: string };
};
type Match = { described: boolean; behaviors: { id: string; label: string }[]; candidates: Candidate[] };

// Phrases a student can tap to describe what happened; they go into the note and are sent with the next Send.
const prompts = [
  "It changed as I walked closer.",
  "It followed the outline of my body.",
  "It stopped when I stood still.",
  "It still reacted when I stood still.",
  "It reacted when I touched it.",
  "It reacted to sound or my voice.",
  "Several people could use it at once.",
  "The room was dark.",
];

export default function SensorMatches({ recordId, version, crops = [], interactive, onDescribe }: {
  recordId: string; version: number; crops?: Crop[]; interactive: boolean; onDescribe?: (text: string) => void;
}) {
  const [match, setMatch] = useState<Match | null>(null);
  useEffect(() => {
    let active = true;
    api<Match>(`/api/records/${recordId}/sensors`).then(result => { if (active) setMatch(result); }).catch(() => { if (active) setMatch(null); });
    return () => { active = false; };
  }, [recordId, version]);
  // Without candidates the section only invites a description; with nowhere to send one (the showcase) it stays hidden.
  if (!match || (!match.candidates.length && (!interactive || !onDescribe))) return null;

  return <section className="sensor-matches" aria-labelledby="sensor-matches-title">
    <h2 id="sensor-matches-title">Sensors that could do this</h2>
    {match.candidates.length ? <>
      <p className="sensor-note">Ranked from how you described the interaction, using Trace’s sensor library. Nothing here is confirmed for this work.</p>
      <ul className="sensor-behaviors" aria-label="What Trace understood">{match.behaviors.map(behavior => <li key={behavior.id}>{behavior.label}</li>)}</ul>
      <ol className="sensor-list">{match.candidates.map(candidate => { const crop = cropForLibrary(crops, "sensor", candidate.id); return <li key={candidate.id} className="sensor-card">
        <div className="sensor-head">{crop && <PartCrop crop={crop} size={64}/>}<div className="sensor-title"><h3>{candidate.name}</h3><p className="sensor-examples">{candidate.examples.join(", ")}</p>{crop && <p className="sensor-drawn">In your drawing: {crop.name}</p>}</div><span className={`sensor-fit ${candidate.fit}`}>{candidate.fit === "strong" ? "Strong fit" : "Possible"}</span></div>
        <p>{candidate.detects}</p>
        <dl>
          {candidate.fits.length + candidate.partial.length > 0 && <div><dt>Fits</dt><dd>{[...candidate.fits, ...candidate.partial.map(item => `${item} (partly)`)].join("; ")}</dd></div>}
          {candidate.conflicts.length > 0 && <div><dt>Doesn’t fit</dt><dd>{candidate.conflicts.join("; ")}</dd></div>}
          <div><dt>How to tell</dt><dd>{candidate.test}</dd></div>
        </dl>
        <a href={candidate.source.url} target="_blank" rel="noreferrer">{candidate.source.organization}: {candidate.source.title} <ExternalLink size={12}/></a>
      </li>; })}</ol>
    </> : !onDescribe ? null : <>
      <p className="sensor-note">Describe how the work responded and Trace will list the sensors that could produce it. Tap what you noticed, then send.</p>
      <div className="sensor-prompts">{prompts.map(text => <button key={text} type="button" onClick={() => onDescribe?.(text)}>{text}</button>)}</div>
    </>}
  </section>;
}
