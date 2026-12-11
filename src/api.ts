import seedWorksRaw from '../data/seed-works.json';
import { rebaseWork, withBase } from './base';
import type { AppStatePayload, PartVerdict, StreamStageEvent, WorkRecord } from './types';

const FALLBACK_WORKS = (seedWorksRaw as unknown as WorkRecord[]).map(rebaseWork);
const FALLBACK_LIBRARIES = {
  sensors: 18,
  components: 40,
  techniques: 36,
  knowledge: 59,
};

let memoryWorks: WorkRecord[] = structuredClone(FALLBACK_WORKS);
let memoryTrash: WorkRecord[] = [];
let backendAvailable: boolean | null = null;

async function tryFetch(url: string, init?: RequestInit): Promise<Response | null> {
  if (backendAvailable === false) return null;
  try {
    const res = await fetch(withBase(url), init);
    if (res.status === 404 && url === '/api/state') {
      backendAvailable = false;
      return null;
    }
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json') && !ct.includes('text/event-stream')) {
      if (url === '/api/state') backendAvailable = false;
      return null;
    }
    backendAvailable = true;
    return res;
  } catch {
    if (url === '/api/state') backendAvailable = false;
    return null;
  }
}

export async function fetchAppState(): Promise<AppStatePayload> {
  const res = await tryFetch('/api/state');
  if (res && res.ok) {
    return (await res.json()) as AppStatePayload;
  }
  return {
    works: structuredClone(memoryWorks),
    trashedCount: memoryTrash.length,
    trashed: structuredClone(memoryTrash),
    libraries: FALLBACK_LIBRARIES,
  };
}

export async function updateAnchor(
  workId: string,
  partId: string,
  x: number,
  y: number,
  side: 'left' | 'right',
): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/anchors`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ partId, x, y, side }),
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const w = memoryWorks.find(item => item.id === workId);
  if (!w) return null;
  const pt = w.parts.find(p => p.id === partId);
  if (pt) pt.anchor = { ...pt.anchor, x, y, side };
  return structuredClone(w);
}

export async function resetAnchors(workId: string): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/anchors/reset`, {
    method: 'POST',
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const seed = FALLBACK_WORKS.find(item => item.id === workId);
  const w = memoryWorks.find(item => item.id === workId);
  if (!seed || !w) return null;
  const useVerified = Boolean(seed.verifiedPlateUrl && w.plateUrl === seed.verifiedPlateUrl && seed.verifiedAnchors);
  w.parts = w.parts.map(p => {
    if (useVerified && seed.verifiedAnchors?.[p.id]) {
      return { ...p, anchor: structuredClone(seed.verifiedAnchors[p.id]) };
    }
    const sp = seed.parts.find(x => x.id === p.id);
    return sp ? { ...p, anchor: structuredClone(sp.anchor) } : p;
  });
  return structuredClone(w);
}

export async function submitPartVerdict(
  workId: string,
  partId: string,
  verdict: PartVerdict,
  reason = '',
): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/verdict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ partId, verdict, reason }),
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const w = memoryWorks.find(item => item.id === workId);
  if (!w) return null;
  const pt = w.parts.find(p => p.id === partId);
  if (pt) {
    if (!pt.originalClaim) {
      pt.originalClaim = {
        name: pt.name,
        role: pt.role,
        detail: pt.detail,
        evidence: pt.evidence,
        libraryRef: pt.libraryRef ? structuredClone(pt.libraryRef) : null,
        anchorBox: structuredClone(pt.anchor.box),
      };
    }
    if (w.verifiedPlateUrl && !w.originalPlateUrl) {
      w.originalPlateUrl = w.plateUrl;
    }
    const seed = FALLBACK_WORKS.find(item => item.id === workId);
    pt.verdict = verdict;
    w.revisions = w.revisions || [];
    if (verdict === 'supported') {
      pt.evidence = 'user_provided';
      if (pt.originalClaim.anchorBox) pt.anchor.box = structuredClone(pt.originalClaim.anchorBox);
      if (w.id === 'moma-unsupervised' && partId === 'projector' && w.originalPlateUrl) {
        w.plateUrl = w.originalPlateUrl;
        if (seed) {
          w.parts = w.parts.map(p => {
            const sp = seed.parts.find(x => x.id === p.id);
            return sp ? { ...p, anchor: structuredClone(sp.anchor) } : p;
          });
        }
      }
      w.revisions.unshift({
        id: `rev-${Date.now()}`,
        partId: pt.id,
        partCode: pt.code,
        action: 'supported',
        summary: reason || `Confirmed ${pt.name}`,
        createdAt: new Date().toISOString(),
      });
    } else if (verdict === 'refuted') {
      const repl = pt.verifiedReplacement;
      const oldName = pt.originalClaim.name;
      if (repl) {
        pt.name = repl.name;
        pt.role = repl.role;
        pt.detail = repl.detail;
        pt.evidence = repl.evidence;
        if (repl.libraryRef !== undefined) pt.libraryRef = structuredClone(repl.libraryRef);
        if (repl.anchorBox) pt.anchor.box = structuredClone(repl.anchorBox);
      } else {
        pt.evidence = 'user_provided';
      }
      if (w.id === 'moma-unsupervised' && partId === 'projector' && w.verifiedPlateUrl) {
        w.plateUrl = w.verifiedPlateUrl;
        if (w.verifiedExplodedTitle) w.explodedTitle = w.verifiedExplodedTitle;
        if (w.verifiedAnchors) {
          w.parts = w.parts.map(p =>
            w.verifiedAnchors?.[p.id] ? { ...p, anchor: structuredClone(w.verifiedAnchors[p.id]) } : p,
          );
        }
      }
      w.revisions.unshift({
        id: `rev-${Date.now()}`,
        partId: pt.id,
        partCode: pt.code,
        action: 'refuted',
        summary: reason || `Overturned "${oldName}" → ${pt.name}`,
        createdAt: new Date().toISOString(),
      });
    } else {
      pt.name = pt.originalClaim.name;
      pt.role = pt.originalClaim.role;
      pt.detail = pt.originalClaim.detail;
      pt.evidence = pt.originalClaim.evidence;
      pt.libraryRef = pt.originalClaim.libraryRef ? structuredClone(pt.originalClaim.libraryRef) : null;
      if (pt.originalClaim.anchorBox) pt.anchor.box = structuredClone(pt.originalClaim.anchorBox);
      if (w.id === 'moma-unsupervised' && partId === 'projector' && w.originalPlateUrl) {
        w.plateUrl = w.originalPlateUrl;
        if (seed) {
          w.explodedTitle = seed.explodedTitle;
          w.parts = w.parts.map(p => {
            const sp = seed.parts.find(x => x.id === p.id);
            return sp ? { ...p, anchor: structuredClone(sp.anchor) } : p;
          });
        }
      }
    }
  }
  return structuredClone(w);
}

export async function submitQuestionAnswer(
  workId: string,
  questionId: string,
  answer: string,
): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/answers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ questionId, answer }),
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const w = memoryWorks.find(item => item.id === workId);
  if (!w) return null;
  const q = w.questions.find(x => x.id === questionId);
  if (q) q.answer = q.answer === answer ? '' : answer;
  return structuredClone(w);
}

export async function addFieldNote(
  workId: string,
  text: string,
  partId?: string | null,
): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, partId: partId || null }),
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const w = memoryWorks.find(item => item.id === workId);
  if (!w) return null;
  w.notes = [
    { id: `n-${Date.now()}`, text, partId: partId || null, createdAt: new Date().toISOString() },
    ...w.notes,
  ];
  return structuredClone(w);
}

/** Re-read one work from the server (e.g. after its own 3D parts were imported). */
export async function fetchWork(workId: string): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}`);
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  return null;
}

/** Ask the server to sculpt the work's missing parts through the Tripo API. */
export async function sculptCustomModel(workId: string): Promise<{ work?: WorkRecord; error?: string }> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/model/sculpt`, { method: 'POST' });
  if (!res) return { error: 'Sculpting needs the local Trace server.' };
  const data = await res.json();
  return res.ok ? { work: data.work as WorkRecord } : { error: data.error || 'Could not start building in 3D.' };
}

/** Ask the server to take one component apart (Claude lists the pieces, OpenAI draws them). */
export async function lookInsidePart(workId: string, partId: string): Promise<{ work?: WorkRecord; error?: string }> {
  const res = await tryFetch(
    `/api/works/${encodeURIComponent(workId)}/parts/${encodeURIComponent(partId)}/teardown`,
    { method: 'POST' },
  );
  if (!res) return { error: 'Looking inside a part needs the local Trace server.' };
  const data = await res.json();
  return res.ok ? { work: data.work as WorkRecord } : { error: data.error || 'Could not look inside this part.' };
}

/** Build every piece of a finished teardown in 3D (OpenAI picture of each piece, then Tripo). */
export async function buildInsidePieces(workId: string, partId: string): Promise<{ work?: WorkRecord; error?: string }> {
  const res = await tryFetch(
    `/api/works/${encodeURIComponent(workId)}/parts/${encodeURIComponent(partId)}/teardown/model`,
    { method: 'POST' },
  );
  if (!res) return { error: 'Building pieces in 3D needs the local Trace server.' };
  const data = await res.json();
  return res.ok ? { work: data.work as WorkRecord } : { error: data.error || 'Could not start building the pieces.' };
}

/** Show the teardown in 3D as the reference design's own CAD ('cad') or as its built pieces ('pieces'). */
export async function chooseInside3D(
  workId: string,
  partId: string,
  view3d: 'cad' | 'pieces',
): Promise<{ work?: WorkRecord; error?: string }> {
  const res = await tryFetch(
    `/api/works/${encodeURIComponent(workId)}/parts/${encodeURIComponent(partId)}/teardown/view`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ view3d }) },
  );
  if (!res) return { error: 'Choosing the 3D view needs the local Trace server.' };
  const data = await res.json();
  return res.ok ? { work: data.work as WorkRecord } : { error: data.error || 'Could not change the 3D view.' };
}

export async function toggleFavorite(workId: string): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/favorite`, {
    method: 'PATCH',
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const w = memoryWorks.find(item => item.id === workId);
  if (!w) return null;
  w.favorite = !w.favorite;
  return structuredClone(w);
}

export async function archiveWork(workId: string): Promise<boolean> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}`, {
    method: 'DELETE',
  });
  if (res && res.ok) return true;
  const idx = memoryWorks.findIndex(item => item.id === workId);
  if (idx >= 0) {
    const [removed] = memoryWorks.splice(idx, 1);
    memoryTrash.push({ ...removed, deletedAt: new Date().toISOString() });
    return true;
  }
  return false;
}

export async function restoreWork(workId: string): Promise<WorkRecord | null> {
  const res = await tryFetch(`/api/works/${encodeURIComponent(workId)}/restore`, {
    method: 'POST',
  });
  if (res && res.ok) {
    const data = await res.json();
    return data.work as WorkRecord;
  }
  const idx = memoryTrash.findIndex(item => item.id === workId);
  if (idx >= 0) {
    const [restored] = memoryTrash.splice(idx, 1);
    restored.deletedAt = null;
    memoryWorks.push(restored);
    return structuredClone(restored);
  }
  return null;
}

export async function streamAnalyzeWork(
  payload: {
    filename: string;
    mimeType: string;
    dataUrl: string;
    previewUrl?: string;
    /** Local clip shown while scanning; never uploaded — the report keeps only its still frame. */
    videoUrl?: string;
    frames?: { t: number; dataUrl: string }[];
    durationSec?: number | null;
    titleHint: string;
    venue: string;
    note: string;
  },
  onStage: (ev: StreamStageEvent) => void,
  signal?: AbortSignal,
): Promise<WorkRecord | null> {
  const res = await tryFetch('/api/analyze/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, videoUrl: undefined }),
    signal,
  });

  if (res && res.ok && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalWork: WorkRecord | null = null;

    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (err) {
        // Stop (or leaving the scan) aborts the request mid-read.
        if (signal?.aborted) return null;
        throw err;
      }
      const { value, done } = chunk;
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const dataLine = block.split('\n').find(line => line.startsWith('data: '));
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine.slice(6)) as StreamStageEvent;
        onStage(parsed);
        if (parsed.work) finalWork = parsed.work;
      }
    }
    return finalWork;
  }

  // Static preview fallback stream (mirrors live SSE 5-stage sequence cleanly)
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  const hint = `${payload.titleHint} ${payload.note}`.toLowerCase();
  const baseIdx = /scrim|mesh|project/.test(hint) ? 2 : /fluid|moma|alcove/.test(hint) ? 1 : 0;
  const template = FALLBACK_WORKS[baseIdx] || FALLBACK_WORKS[0];
  onStage({ step: 1, total: 5, key: 'capture', label: 'Sampling room lighting & geometry', detail: 'Mapped display luminance and spatial depth' });
  await wait(380);
  if (signal?.aborted) return null;
  onStage({ step: 2, total: 5, key: 'catalog', label: 'Checking exhibition index', detail: 'Switching to physical inference mode' });
  await wait(420);
  if (signal?.aborted) return null;
  onStage({
    step: 3,
    total: 5,
    key: 'evidence',
    label: 'Separating visible cues from hidden hardware',
    detail: `${template.parts.length} spatial elements mapped`,
    previewParts: template.parts.map(p => ({
      id: p.id,
      code: p.code,
      name: p.name,
      evidence: p.evidence,
      x: p.anchor.x,
      y: p.anchor.y,
    })),
    earlyQuestions: template.questions,
  });
  await wait(520);
  if (signal?.aborted) return null;
  const cloned = structuredClone(template);
  cloned.id = `work-${Date.now()}`;
  cloned.catalogNo = String(memoryWorks.length + 1).padStart(2, '0');
  cloned.title = payload.titleHint || `Installation Study ${cloned.catalogNo}`;
  cloned.venue = payload.venue || 'Field capture';
  if (payload.dataUrl) {
    cloned.photoUrl = payload.dataUrl;
    // The sample's photo pins were placed on the sample photo, not on this upload.
    cloned.photoAnnotations = [];
  } else if (payload.previewUrl) cloned.photoUrl = payload.previewUrl;
  onStage({ step: 5, total: 5, key: 'complete', label: 'Interactive 3D cutaway & build guide ready', detail: 'Ready', work: cloned });
  memoryWorks.push(cloned);
  return cloned;
}
