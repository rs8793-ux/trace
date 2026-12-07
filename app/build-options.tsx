// "How it could be built": each possible setup, with its test.
import { ExternalLink } from "lucide-react";
import type { Section } from "@/lib/domain";
import { EvidenceBadge } from "./shared";
import { PartCrop } from "./part-crop";
import { cropsIn, type PartCrop as Crop } from "./part-crops";

// The setup a build describes, minus why it fits and how to test it: that is where its parts are named.
const setupText = (build: Section) => [build.title, ...build.body.split("\n").filter(line => !/^(why it fits|how to tell):/i.test(line))].join("\n");

export default function BuildOptions({ builds, crops = [] }: { builds: Section[]; crops?: Crop[] }) {
  if (!builds.length) return null;
  return <section className="build-options" aria-labelledby="build-options-title">
    <h2 id="build-options-title">How it could be built</h2>
    <p className="build-options-note">Possible setups that would produce what you saw, based on Trace’s learning library. None is confirmed for this work; the test under each one helps you tell them apart.</p>
    <ol>{builds.map(build => {
      const source = build.reason?.match(/Based on (.+?)\.$/)?.[1];
      const drawn = cropsIn(setupText(build), crops);
      return <li key={build.id} className="build-option">
        <div className="build-option-head"><h3>{build.title}</h3><EvidenceBadge kind={build.evidence}/></div>
        {drawn.length > 0 && <ul className="build-parts" aria-label="Parts of this setup in your drawing">{drawn.map(crop => <li key={crop.partId}><PartCrop crop={crop} size={44} label={false}/><span>{crop.name}</span></li>)}</ul>}
        <dl>{build.body.split("\n").map(line => { const at = line.indexOf(": "); return at > 0 ? <div key={line}><dt>{line.slice(0, at)}</dt><dd>{line.slice(at + 2)}</dd></div> : null; })}</dl>
        {build.sourceUrl && <a href={build.sourceUrl} target="_blank" rel="noreferrer">{source ? `Source: ${source}` : "View source"} <ExternalLink size={12}/></a>}
      </li>;
    })}</ol>
  </section>;
}
