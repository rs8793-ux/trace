// "How it fits together": the student's photo, the illustrated exploded view with Trace's own
// part-name callouts, and the scroll sequence that turns one into the other.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { ExplodedView as View } from "@/lib/domain";
import { EvidenceBadge } from "./shared";
import type { Illustration } from "./illustration";
import { PartCrop } from "./part-crop";
import type { PartCrop as Crop } from "./part-crops";
import { CalloutLayer } from "./callout-layer";
import RevealStage from "./reveal-stage";
import type { Point } from "./callouts";
import { assetUrl } from "./hosting";

type Anchor = { id: string; x: number; y: number };

function IllustrationFigure({ view, file, anchors, selected, onSelect }: {
  view: View; file: string; anchors: Anchor[]; selected: string | null; onSelect: (id: string) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [geometry, setGeometry] = useState<{ points: Point[]; width: number; height: number; middle: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const place = () => {
    const frame = frameRef.current, image = imageRef.current;
    if (!frame || !image || !image.complete || !image.naturalWidth || !image.clientWidth) return;
    const left = image.offsetLeft, top = image.offsetTop, width = image.clientWidth, height = image.clientHeight;
    setGeometry({ points: anchors.map(anchor => ({ id: anchor.id, x: left + anchor.x * width, y: top + anchor.y * height })), width: frame.clientWidth, height: frame.clientHeight, middle: left + width / 2 });
  };
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(place);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [anchors]); // eslint-disable-line react-hooks/exhaustive-deps

  if (broken) return <p className="illustration-note error">The illustration file is missing. Reopen the report to draw it again.</p>;
  return <div className="illustration-frame" ref={frameRef}>
    <img ref={imageRef} src={assetUrl(`/api/illustrations/${file}`)} alt={`Exploded illustration of ${view.title}, with the parts labelled.`} onLoad={place} onError={() => setBroken(true)}/>
    {geometry && <CalloutLayer {...geometry} parts={view.parts} selected={selected} onSelect={onSelect}/>}
  </div>;
}

function useReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduce, setReduce] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query), change = () => setReduce(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return reduce;
}

// The selected part: what it does, and where that comes from.
function PartDetail({ part, crop }: { part: View["parts"][number]; crop?: Crop }) {
  return <div className={`exploded-detail ${crop ? "with-crop" : ""}`} role="status">
    {crop && <PartCrop crop={crop} size={60} label={false}/>}
    <div className="exploded-detail-text"><div className="exploded-detail-head"><strong>{part.name}</strong><EvidenceBadge kind={part.evidence}/></div>{part.role && <p>{part.role}</p>}{part.libraryRef && <a href={part.libraryRef.sourceUrl} target="_blank" rel="noreferrer">Library: {part.libraryRef.name} <ExternalLink size={11}/></a>}</div>
  </div>;
}

const LineKey = () => <div className="exploded-key" aria-label="Line styles"><span className="key observed">Seen in your photo</span><span className="key inferred">Likely inside</span><span className="key user_provided">You described</span></div>;

// The report opens on the student's photo; once the drawing is ready it takes the photo apart as they
// scroll (or, with reduced motion, shows the photo and the labelled drawing one after the other).
export default function ExplodedView({ view, illustration: { state, redraw }, crops, photo, title }: {
  view: View; illustration: { state: Illustration | null; redraw?: () => void }; crops: Crop[]; photo?: string; title: string;
}) {
  const reduce = useReducedMotion();
  const [selected, setSelected] = useState<string | null>(null);
  const ready = state?.status === "ready" ? state : null;
  const current = view.parts.find(part => part.id === selected);
  // Once the drawing is labelled, the list keeps only the parts the drawing could not point to.
  const listed = ready ? view.parts.filter(part => !ready.anchors.some(anchor => anchor.id === part.id)) : view.parts;
  const choose = (id: string) => setSelected(value => value === id ? null : id);
  const partList = listed.length > 0 && <>
    {ready && <p className="exploded-parts-title">Not marked in the drawing</p>}
    <ul className="exploded-parts">{listed.map(part => <li key={part.id} className={selected === part.id ? "active" : ""}>
      <button type="button" onClick={() => choose(part.id)} aria-pressed={selected === part.id}><span className="exploded-name">{part.name}</span><span className={`exploded-line ${part.evidence}`} aria-label={part.evidence === "inferred" ? "Likely inside" : part.evidence === "user_provided" ? "You described" : "Seen in your photo"}/></button>
    </li>)}</ul>
  </>;

  if (ready && photo && !reduce) return <>
    <RevealStage view={view} file={ready.file} anchors={ready.anchors} photo={photo} title={title} selected={selected} onSelect={choose} lineKey={<LineKey/>} detail={current && <PartDetail part={current} crop={crops.find(crop => crop.partId === current.id)}/>}/>
    {partList && <section className="exploded exploded-extra" aria-label="Parts not marked in the drawing">{partList}</section>}
  </>;

  return <>
    {photo && <figure className="report-photo"><img src={photo} alt={`Your photo of ${title}.`}/></figure>}
    <section className="exploded" aria-labelledby="exploded-title">
      <div className="exploded-head">
        <div><h2 id="exploded-title">How it fits together</h2><p>{view.title}</p></div>
        <LineKey/>
      </div>
      {ready && <IllustrationFigure view={view} file={ready.file} anchors={ready.anchors} selected={selected} onSelect={choose}/>}
      {(!state || state.status === "pending" || state.status === "missing") && <div className={`illustration-drawing ${view.kind}`} role="status" aria-live="polite">
        <span className="drawing-orb" aria-hidden="true"/>
        <strong>Drawing the exploded view</strong>
        <small>Usually under a minute. The part list below is ready now.</small>
      </div>}
      {state?.status === "failed" && <p className="illustration-note error">The illustration couldn’t be drawn{state.error ? `: ${state.error}` : "."} {redraw && <button type="button" className="text-button" onClick={redraw}>Try again</button>}</p>}
      {state?.status === "unavailable" && <p className="illustration-note">Add an OpenAI API key (OPENAI_API_KEY in Trace’s .env file) and Trace will draw an illustrated exploded view for every report. Until then, the parts are listed below.</p>}
      {current && <PartDetail part={current} crop={crops.find(crop => crop.partId === current.id)}/>}
      {partList}
      {!ready && <p className="exploded-caveat">{view.caveat} Hidden parts come from Trace’s component and sensor libraries; none is confirmed for this work.</p>}
    </section>
  </>;
}
