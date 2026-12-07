// The scroll stage at the top of a report: a sticky frame that shows the student's photo, then, as they
// scroll, hands over to the exploded drawing, pulls its parts apart and labels them. Progress follows
// the scroll position directly; only transform, opacity and a light blur change, written straight onto
// each layer (no React render per frame).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { ExplodedView } from "@/lib/domain";
import { CalloutLayer } from "./callout-layer";
import type { Point } from "./callouts";
import { bandOffset, bandsFor, labelsShown, revealFrame } from "./reveal";
import { assetUrl } from "./showcase";

type Anchor = { id: string; x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };

// The page scrolls the window, unless an ancestor is its own scroll container.
function scrollParent(element: HTMLElement | null): HTMLElement | Window {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return window;
}

// How much ink is in each row of the drawing (0 = blank), read from a small copy of it.
function inkProfile(image: HTMLImageElement) {
  try {
    const width = 96, height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return undefined;
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height), rows: number[] = [];
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; sum += Math.max(0, 240 - Math.min(data[i], data[i + 1], data[i + 2])); }
      rows.push(sum / (width * 240));
    }
    return rows;
  } catch { return undefined; }
}

export default function RevealStage({ view, file, anchors, photo, title, selected, onSelect, lineKey, detail }: {
  view: ExplodedView; file: string; anchors: Anchor[]; photo: string; title: string;
  selected: string | null; onSelect: (id: string) => void; lineKey: ReactNode; detail: ReactNode;
}) {
  const runway = useRef<HTMLElement>(null), sticky = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLImageElement>(null), drawing = useRef<HTMLDivElement>(null), labels = useRef<HTMLDivElement>(null);
  const photoCaption = useRef<HTMLDivElement>(null), drawingCaption = useRef<HTMLDivElement>(null), footer = useRef<HTMLDivElement>(null), hint = useRef<HTMLParagraphElement>(null);
  const bandRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [ink, setInk] = useState<number[]>();
  const bands = useMemo(() => bandsFor(anchors, ink), [anchors, ink]);
  const aspect = useRef({ drawing: view.kind === "product" ? 1.5 : 2 / 3, photo: 4 / 3 });
  const metrics = useRef({ stickyTop: 0, travel: 1, drawingHeight: 0 });
  const state = useRef({ p: 0, labelled: false });
  const [box, setBox] = useState<Box | null>(null);
  const [photoBox, setPhotoBox] = useState<Box | null>(null);
  const [geometry, setGeometry] = useState<{ points: Point[]; width: number; height: number; middle: number } | null>(null);

  // Write one frame of the sequence onto the layers.
  const apply = (p: number) => {
    const f = revealFrame(p);
    const image = photoRef.current;
    if (image) {
      image.style.opacity = String(f.photoOpacity);
      image.style.transform = `scale(${f.photoScale})`;
      image.style.filter = f.photoBlur > 0.05 ? `blur(${f.photoBlur.toFixed(2)}px)` : "";
    }
    if (drawing.current) drawing.current.style.opacity = String(f.drawingOpacity);
    const height = metrics.current.drawingHeight;
    bands.forEach((band, index) => {
      const element = bandRefs.current[index];
      if (element) element.style.transform = `translate3d(0, ${(bandOffset(band) * height * (1 - f.explode)).toFixed(2)}px, 0)`;
    });
    if (photoCaption.current) photoCaption.current.style.opacity = String(f.photoCaption);
    if (hint.current) hint.current.style.opacity = String(f.photoCaption);
    if (drawingCaption.current) drawingCaption.current.style.opacity = String(f.drawingCaption);
    if (footer.current) footer.current.style.opacity = String(f.drawingCaption);
    const shown = labelsShown(p, state.current.labelled);
    if (shown !== state.current.labelled) { state.current.labelled = shown; labels.current?.classList.toggle("on", shown); }
  };

  const update = () => {
    const element = runway.current;
    if (!element) return;
    const p = Math.min(1, Math.max(0, (metrics.current.stickyTop - element.getBoundingClientRect().top) / metrics.current.travel));
    state.current.p = p;
    apply(p);
  };

  // Fit the photo and the drawing into the frame, and place the labels.
  const layout = () => {
    const outer = frame.current, stage = sticky.current, element = runway.current;
    if (!outer || !stage || !element) return;
    const width = outer.clientWidth, height = outer.clientHeight;
    const fit = (ratio: number, pad: number): Box => {
      const w = Math.max(0, Math.min(width - pad * 2, (height - pad * 2) * ratio)), h = w / ratio;
      return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
    };
    const drawn = fit(aspect.current.drawing, 8);
    metrics.current = { stickyTop: parseFloat(getComputedStyle(stage).top) || 0, travel: Math.max(1, element.offsetHeight - stage.offsetHeight), drawingHeight: drawn.height };
    setBox(drawn);
    setPhotoBox(fit(aspect.current.photo, 18));
    setGeometry({ points: anchors.map(anchor => ({ id: anchor.id, x: drawn.left + anchor.x * drawn.width, y: drawn.top + anchor.y * drawn.height })), width, height, middle: drawn.left + drawn.width / 2 });
    update();
  };
  const measured = (key: "drawing" | "photo") => (event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget, { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight) return;
    aspect.current[key] = naturalWidth / naturalHeight;
    if (key === "drawing" && !ink) setInk(inkProfile(image));
    layout();
  };

  useLayoutEffect(() => {
    const outer = frame.current;
    if (!outer) return;
    const observer = new ResizeObserver(layout);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [anchors]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let pending = 0;
    const onScroll = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; update(); }); };
    const scroller = scrollParent(runway.current);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { cancelAnimationFrame(pending); scroller.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, [bands]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-apply the current frame after React re-renders the layers.
  useLayoutEffect(() => { apply(state.current.p); });

  const place = (value: Box | null) => value ? { left: value.left, top: value.top, width: value.width, height: value.height } : { visibility: "hidden" as const };
  const src = assetUrl(`/api/illustrations/${file}`)!;
  return <section className="reveal" ref={runway} aria-labelledby="exploded-title">
    <div className="reveal-sticky" ref={sticky}>
      <div className="reveal-captions">
        <div className="reveal-caption photo" ref={photoCaption}><strong>{title}</strong><span>Your photo</span></div>
        <div className="reveal-caption drawing" ref={drawingCaption}><div><h2 id="exploded-title">How it fits together</h2><p>{view.title}</p></div>{lineKey}</div>
      </div>
      <div className="reveal-frame" ref={frame}>
        <img className="reveal-photo" ref={photoRef} src={photo} alt={`Your photo of ${title}.`} style={place(photoBox)} onLoad={measured("photo")}/>
        <div className="reveal-drawing" ref={drawing} style={place(box)}>
          {bands.map((band, index) => <div key={`${band.y0}-${band.y1}`} className="reveal-band" ref={element => { bandRefs.current[index] = element; }} style={{ top: `${band.y0 * 100}%`, height: `${(band.y1 - band.y0) * 100}%` }}>
            <img src={src} alt={index === 0 ? `Exploded illustration of ${view.title}, with the parts labelled.` : ""} draggable={false} style={{ top: `${(-band.y0 / (band.y1 - band.y0)) * 100}%`, height: `${100 / (band.y1 - band.y0)}%` }} onLoad={index === 0 ? measured("drawing") : undefined}/>
          </div>)}
        </div>
        <div className="reveal-labels" ref={labels}>{geometry && <CalloutLayer {...geometry} parts={view.parts} selected={selected} onSelect={onSelect}/>}</div>
        <p className="reveal-hint" aria-hidden="true" ref={hint}>Scroll to take it apart <ChevronDown size={15}/></p>
      </div>
      <div className="reveal-footer" ref={footer}>{detail || <p className="reveal-tip">Tap a part name to see what it is.</p>}</div>
    </div>
  </section>;
}
