import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "./shared";

type Candidate = {
  id: string; name: string; aka: string[]; domain: string; looksLike: string; process: string; tryIt: string;
  fit: "strong" | "possible"; fits: string[]; partial: string[]; conflicts: string[]; test: string;
  source: { title: string; organization: string; url: string };
};
type Match = { described: boolean; cues: { id: string; label: string; kind: string }[]; candidates: Candidate[] };

// What a student might notice up close; tapping adds it to the note for the next Send.
export const techniquePrompts = [
  "Thick raised paint.",
  "Visible brushstrokes.",
  "The color seems to glow.",
  "Soft, smoky edges.",
  "Separate dots of color.",
  "Fine cross-hatching.",
  "Flat color layers, slightly misregistered.",
  "A printed dot pattern up close.",
  "Fine layer lines on the surface.",
  "Chisel marks.",
  "Finger marks in the clay.",
  "Crackle in the glaze.",
];

export default function TechniqueMatches({ recordId, version, show, onDescribe }: {
  recordId: string; version: number; show: boolean; onDescribe?: (text: string) => void;
}) {
  const [match, setMatch] = useState<Match | null>(null);
  useEffect(() => {
    let active = true;
    api<Match>(`/api/records/${recordId}/techniques`).then(result => { if (active) setMatch(result); }).catch(() => { if (active) setMatch(null); });
    return () => { active = false; };
  }, [recordId, version]);
  if (!match || !show || (!match.candidates.length && !onDescribe)) return null;
  const looks = match.cues.filter(cue => cue.kind === "look");
  const context = match.cues.filter(cue => cue.kind === "context");

  return <section className="sensor-matches technique-matches" aria-labelledby="technique-matches-title">
    <h2 id="technique-matches-title">Techniques that could make this</h2>
    {match.candidates.length ? <>
      <p className="sensor-note">Ranked from what is visible on the work and what its label says, using Trace’s technique library. Check up close before you rely on one.</p>
      <ul className="sensor-behaviors" aria-label="What Trace noticed">{looks.map(cue => <li key={cue.id}>{cue.label}</li>)}{context.map(cue => <li key={cue.id} className="context">{cue.label}</li>)}</ul>
      <ol className="sensor-list">{match.candidates.map(candidate => <li key={candidate.id} className="sensor-card">
        <div className="sensor-head"><h3>{candidate.name}</h3><span className={`sensor-fit ${candidate.fit}`}>{candidate.fit === "strong" ? "Strong fit" : "Possible"}</span></div>
        {candidate.aka.length > 0 && <p className="sensor-examples">{candidate.aka.join(" · ")}</p>}
        <p>{candidate.looksLike}</p>
        <dl>
          {candidate.fits.length + candidate.partial.length > 0 && <div><dt>Fits</dt><dd>{[...candidate.fits, ...candidate.partial.map(item => `${item} (partly)`)].join("; ")}</dd></div>}
          {candidate.conflicts.length > 0 && <div><dt>Doesn’t fit</dt><dd>{candidate.conflicts.join("; ")}</dd></div>}
          <div><dt>Check it</dt><dd>{candidate.test}</dd></div>
          <div><dt>Try it</dt><dd>{candidate.tryIt}</dd></div>
        </dl>
        <a href={candidate.source.url} target="_blank" rel="noreferrer">{candidate.source.organization}: {candidate.source.title} <ExternalLink size={12}/></a>
      </li>)}</ol>
    </> : !onDescribe ? null : <>
      <p className="sensor-note">Look closely at the surface and tap what you see. Trace will list the techniques that could produce it when you send.</p>
      <div className="sensor-prompts">{techniquePrompts.map(text => <button key={text} type="button" onClick={() => onDescribe?.(text)}>{text}</button>)}</div>
    </>}
  </section>;
}
