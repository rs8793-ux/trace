import { AnimatePresence, motion } from 'motion/react';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  archiveWork,
  fetchAppState,
  buildInsidePieces,
  fetchWork,
  lookInsidePart,
  sculptCustomModel,
  chooseInside3D,
  resetAnchors,
  restoreWork,
  streamAnalyzeWork,
  submitPartVerdict,
  submitQuestionAnswer,
  toggleFavorite,
  updateAnchor,
} from './api';
import { AnalyzeModal, type AnalyzeSubmitPayload } from './components/AnalyzeModal';
import { AnalyzeStage, type AnalyzeSessionState } from './components/AnalyzeStage';
import type { CameraPreset } from './components/Exploded3DStage';
import { ExplodedPlateStage } from './components/ExplodedPlateStage';
import { GuidedTutorPanel } from './components/GuidedTutorPanel';
import { InsidePanel } from './components/InsidePanel';
import { COPY } from './copy';
import { createInitialLabState, type LabState } from './lab/labModel';
import { getCurriculumForWork, type StagePatch } from './tutor/tutorCurriculum';
import type { StageMode, WorkRecord } from './types';
import { ConfirmDialog } from './ui/AlertDialog';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';
import { Segmented } from './ui/Segmented';

const Exploded3DStage = lazy(() =>
  import('./components/Exploded3DStage').then(m => ({
    default: m.Exploded3DStage,
  })),
);

const C = COPY.app;
const T = COPY.tutor;
const EASE_SNAPPY: [number, number, number, number] = [0.23, 1, 0.32, 1];

type ArchiveFilter = 'all' | 'starred' | 'trash';

interface StageSnapshot {
  mode: StageMode;
  explode: number;
  preset: CameraPreset;
  activePartId: string | null;
  isolate: boolean;
  lab: LabState;
  momaVerdict?: 'refuted' | 'open';
}

function studyProgressLabel(w: WorkRecord): {
  text: string;
  verified: boolean;
} {
  const revCount = w.revisions?.length || 0;
  if (revCount > 0) return { text: C.badgeRevised(revCount), verified: true };
  return { text: C.partsCount(w.parts.length), verified: false };
}


// A report opens on Photo the first time, and on the exploded drawing every time after.
const VISITED_KEY = 'trace.visitedWorks';
// A repeated call within a moment (React re-running an effect) is the same opening, so the same view
const lastOpening = new Map<string, { mode: StageMode; at: number }>();
function firstModeFor(workId: string): StageMode {
  const last = lastOpening.get(workId);
  if (last && Date.now() - last.at < 1500) return last.mode;
  const mode = readFirstMode(workId);
  lastOpening.set(workId, { mode, at: Date.now() });
  return mode;
}
function readFirstMode(workId: string): StageMode {
  try {
    const seen: string[] = JSON.parse(localStorage.getItem(VISITED_KEY) || '[]');
    if (seen.includes(workId)) return 'exploded';
    localStorage.setItem(VISITED_KEY, JSON.stringify([...seen, workId].slice(-200)));
  } catch {
    // storage blocked: treat every visit as a later one
    return 'exploded';
  }
  return 'photo';
}

export function App() {
  const urlParams = new URLSearchParams(window.location.search);
  const initWorkParam = urlParams.get('work');
  const initModeParam = urlParams.get('mode') as StageMode | null;

  const [works, setWorks] = useState<WorkRecord[]>([]);
  const [trashed, setTrashed] = useState<WorkRecord[]>([]);
  const [activeWorkId, setActiveWorkId] = useState<string | null>(initWorkParam);
  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [query, setQuery] = useState('');

  // Unified stage state shared across Photo / Exploded / 3D
  const [insideTab, setInsideTab] = useState<{ tab: 'understand' | 'build'; at: number }>({ tab: 'understand', at: 0 });
  const [stageMode, setStageMode] = useState<StageMode>(
    initModeParam && ['photo', 'exploded', 'model3d'].includes(initModeParam) ? initModeParam : 'model3d',
  );
  const [reveal, setReveal] = useState(1);
  const [explode3D, setExplode3D] = useState(0.76);
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [zoom, setZoom] = useState(1);
  const [isolate3D, setIsolate3D] = useState(false);
  const [ownParts3D, setOwnParts3D] = useState(true);
  const [calibrating, setCalibrating] = useState(false);
  const [activePartId, setActivePartId] = useState<string | null>(null);
  const [hoveredPartId, setHoveredPartId] = useState<string | null>(null);
  const [pinnedPartId, setPinnedPartId] = useState<string | null>(null);
  // "Look inside": one component taken apart on the Exploded stage, with its own selection.
  const [insidePartId, setInsidePartId] = useState<string | null>(null);
  const [insidePieceId, setInsidePieceId] = useState<string | null>(null);
  const [insideHoverId, setInsideHoverId] = useState<string | null>(null);
  const [labByWork, setLabByWork] = useState<Record<string, LabState>>({});
  const [stageReceipt, setStageReceipt] = useState<{ text: string; undo?: () => void } | null>(null);

  // Menus, dialogs, and toast
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [confirmTrashOpen, setConfirmTrashOpen] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    onUndo?: () => void;
  } | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Live in-workbench SSE analysis session
  const [analyzeSession, setAnalyzeSession] = useState<AnalyzeSessionState | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeEarlyAnswersRef = useRef<Record<string, string>>({});
  const analyzeWaitResolveRef = useRef<(() => void) | null>(null);

  const showToast = (text: string, onUndo?: () => void) => {
    setToast({ text, onUndo });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), onUndo ? 4800 : 2200);
  };

  useEffect(() => {
    void fetchAppState().then(data => {
      setWorks(data.works);
      setTrashed(data.trashed);
      if (initWorkParam) {
        const match = data.works.find(w => w.id === initWorkParam);
        if (match) {
          const firstPartId =
            getCurriculumForWork(match).beats[0]?.stage.activePartId || match.parts[0]?.id || null;
          setActiveWorkId(match.id);
          setActivePartId(firstPartId);
          setStageMode(
            initModeParam && ['photo', 'exploded', 'model3d'].includes(initModeParam)
              ? initModeParam
              : firstModeFor(match.id),
          );
        }
      }
    });
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (switcherOpen && switcherRef.current && !switcherRef.current.contains(target)) {
        setSwitcherOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [switcherOpen, moreMenuOpen]);

  const activeWork = useMemo(
    () => works.find(w => w.id === activeWorkId) || null,
    [works, activeWorkId],
  );

  const activeLab: LabState | undefined = useMemo(() => {
    if (!activeWork) return undefined;
    return labByWork[activeWork.id] || createInitialLabState(activeWork);
  }, [activeWork, labByWork]);

  const momaOverturned = Boolean(
    activeWork?.model3dId === 'moma-unsupervised' &&
      activeWork.parts.find(p => p.id === 'projector')?.verdict === 'refuted',
  );

  const patchLab = (workId: string, patch: Partial<LabState>, baseWork?: WorkRecord) => {
    setLabByWork(cur => {
      const w = baseWork || works.find(item => item.id === workId);
      const existing = cur[workId] || (w ? createInitialLabState(w) : undefined);
      if (!existing) return cur;
      return { ...cur, [workId]: { ...existing, ...patch } };
    });
  };

  const replaceWork = (updated: WorkRecord) => {
    setWorks(cur => cur.map(w => (w.id === updated.id ? updated : w)));
  };

  // While the open work's own parts or exploded plate are still being built (OpenAI picture →
  // Tripo 3D), re-read it now and then so each finished piece appears without a reload.
  const ownModel = activeWork?.customModel;
  const ownPartsPending =
    ownModel &&
    (ownModel.status !== 'ready' || ['queued', 'drawing', 'locating'].includes(ownModel.plate?.status || ''))
      ? activeWork.id
      : null;
  useEffect(() => {
    if (!ownPartsPending) return;
    const timer = window.setInterval(() => {
      void fetchWork(ownPartsPending).then(fresh => {
        if (!fresh) return;
        setWorks(cur =>
          cur.map(w => {
            if (w.id !== fresh.id || w.customModel?.updatedAt === fresh.customModel?.updatedAt) return w;
            const anchors = new Map(fresh.parts.map(p => [p.id, p.anchor]));
            return {
              ...w,
              customModel: fresh.customModel,
              plateUrl: fresh.plateUrl,
              plateSize: fresh.plateSize,
              parts: w.parts.map(p => (anchors.has(p.id) ? { ...p, anchor: anchors.get(p.id)! } : p)),
            };
          }),
        );
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [ownPartsPending]);

  // A teardown in progress: re-read the work until its pieces, drawing and labels are in.
  const insideTd = insidePartId ? activeWork?.teardowns?.[insidePartId] : undefined;
  const insidePending =
    activeWork &&
    insidePartId &&
    (!insideTd ||
      ['listing', 'drawing', 'locating'].includes(insideTd.status) ||
      Object.values(insideTd.models || {}).some(m => ['queued', 'drawing', 'running'].includes(m.status)))
      ? activeWork.id
      : null;
  useEffect(() => {
    if (!insidePending) return;
    const timer = window.setInterval(() => {
      void fetchWork(insidePending).then(fresh => {
        if (!fresh) return;
        setWorks(cur => cur.map(w => (w.id === fresh.id ? { ...w, teardowns: fresh.teardowns } : w)));
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [insidePending]);

  // The teardown lives in the Exploded and 3D views; Photo or another work closes it.
  useEffect(() => {
    if (stageMode === 'photo') setInsidePartId(null);
  }, [stageMode]);
  useEffect(() => {
    setInsidePartId(null);
  }, [activeWorkId]);

  const openInside = async (partId: string, retry = false, tab: 'understand' | 'build' = 'understand') => {
    if (!activeWork) return;
    setInsideTab({ tab, at: Date.now() });
    // From 3D the pieces open in 3D; from Photo they open on the exploded drawing.
    setStageMode(m => (m === 'photo' || !activeWork.has3DModel ? 'exploded' : m));
    setCalibrating(false);
    setZoom(1);
    setReveal(1);
    setIsolate3D(false);
    setInsidePartId(partId);
    setInsidePieceId(null);
    setInsideHoverId(null);
    const existing = activeWork.teardowns?.[partId];
    if (existing && !(retry && existing.status === 'failed')) return;
    const workId = activeWork.id;
    const result = await lookInsidePart(workId, partId);
    if (result.work) {
      const fresh = result.work;
      setWorks(cur => cur.map(w => (w.id === workId ? { ...w, teardowns: fresh.teardowns } : w)));
    } else {
      setInsidePartId(null);
      showToast(result.error || COPY.inside.failed);
    }
  };

  const buildPieces3D = async () => {
    if (!activeWork || !insidePartId) return;
    const workId = activeWork.id;
    const result = await buildInsidePieces(workId, insidePartId);
    if (result.work) {
      const fresh = result.work;
      setWorks(cur => cur.map(w => (w.id === workId ? { ...w, teardowns: fresh.teardowns } : w)));
    } else {
      showToast(result.error || COPY.inside.failed);
    }
  };

  const openWork = (w: WorkRecord, nextMode?: StageMode) => {
    setAnalyzeSession(null);
    setActiveWorkId(w.id);
    const mode = nextMode || firstModeFor(w.id);
    setStageMode(mode);
    setReveal(1);
    setExplode3D(0.76);
    setPreset('iso');
    setZoom(1);
    setIsolate3D(false);
    setCalibrating(false);
    const firstPartId =
      getCurriculumForWork(w).beats[0]?.stage.activePartId || w.parts[0]?.id || null;
    setActivePartId(firstPartId);
    setHoveredPartId(null);
    setPinnedPartId(null);
    setStageReceipt(null);
    setSwitcherOpen(false);
    setMoreMenuOpen(false);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('work', w.id);
    nextUrl.searchParams.set('mode', mode);
    window.history.replaceState(null, '', nextUrl.toString());
  };

  const backToArchive = () => {
    analyzeAbortRef.current?.abort();
    setAnalyzeSession(null);
    setActiveWorkId(null);
    setCalibrating(false);
    setSwitcherOpen(false);
    setMoreMenuOpen(false);
    setStageReceipt(null);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('work');
    nextUrl.searchParams.delete('mode');
    window.history.replaceState(null, '', nextUrl.toString());
  };

  const handleToggleFavorite = async (w: WorkRecord) => {
    const updated = await toggleFavorite(w.id);
    if (updated) replaceWork(updated);
  };

  const handleMoveToTrash = async () => {
    if (!activeWork) return;
    const doomed = activeWork;
    const ok = await archiveWork(doomed.id);
    if (!ok) return;
    setWorks(cur => cur.filter(w => w.id !== doomed.id));
    setTrashed(cur => [{ ...doomed, deletedAt: new Date().toISOString() }, ...cur]);
    setConfirmTrashOpen(false);
    backToArchive();
    showToast(C.undoTrash, async () => {
      const restored = await restoreWork(doomed.id);
      if (restored) {
        setTrashed(cur => cur.filter(w => w.id !== doomed.id));
        setWorks(cur => [...cur, restored].sort((a, b) => a.catalogNo.localeCompare(b.catalogNo)));
        setToast(null);
      }
    });
  };

  const handleRestoreFromTrash = async (w: WorkRecord) => {
    const restored = await restoreWork(w.id);
    if (!restored) return;
    setTrashed(cur => cur.filter(item => item.id !== w.id));
    setWorks(cur => [...cur, restored].sort((a, b) => a.catalogNo.localeCompare(b.catalogNo)));
    showToast(C.studyUpdated);
  };

  const handleUpdateAnchor = async (partId: string, x: number, y: number, side: 'left' | 'right') => {
    if (!activeWork) return;
    const updated = await updateAnchor(activeWork.id, partId, x, y, side);
    if (updated) {
      replaceWork(updated);
      showToast(C.pinSaved);
    }
  };

  const handleResetAnchors = async () => {
    if (!activeWork) return;
    const updated = await resetAnchors(activeWork.id);
    if (updated) {
      replaceWork(updated);
      showToast(C.pinsReset);
    }
    setMoreMenuOpen(false);
  };

  // Unified stage choreography callback driven by GuidedStudioTutor
  const handleTutorApplyStage = (patch: StagePatch): (() => void) | undefined => {
    if (!activeWork || !activeLab) return undefined;
    const prev: StageSnapshot = {
      mode: stageMode,
      explode: explode3D,
      preset,
      activePartId,
      isolate: isolate3D,
      lab: { ...activeLab, bypassedParts: [...activeLab.bypassedParts] },
      momaVerdict: momaOverturned ? 'refuted' : 'open',
    };

    if (patch.mode !== undefined) setStageMode(patch.mode);
    if (patch.explode !== undefined) setExplode3D(patch.explode);
    if (patch.preset !== undefined) setPreset(patch.preset);
    if (patch.activePartId !== undefined) setActivePartId(patch.activePartId);
    if (patch.isolate !== undefined) setIsolate3D(patch.isolate);
    if (patch.labPatch) patchLab(activeWork.id, patch.labPatch, activeWork);

    if (patch.momaVerdict && activeWork.model3dId === 'moma-unsupervised') {
      void submitPartVerdict(activeWork.id, 'projector', patch.momaVerdict).then(updated => {
        if (updated) replaceWork(updated);
      });
    }

    const undo = () => {
      setStageMode(prev.mode);
      setExplode3D(prev.explode);
      setPreset(prev.preset);
      setActivePartId(prev.activePartId);
      setIsolate3D(prev.isolate);
      patchLab(activeWork.id, prev.lab, activeWork);
      if (patch.momaVerdict && prev.momaVerdict && activeWork.model3dId === 'moma-unsupervised') {
        void submitPartVerdict(activeWork.id, 'projector', prev.momaVerdict).then(updated => {
          if (updated) replaceWork(updated);
        });
      }
      setStageReceipt(null);
    };

    if (patch.receipt) {
      setStageReceipt({ text: patch.receipt, undo });
    }
    return undo;
  };

  // Start live in-workbench SSE analysis (Analyze work)
  const handleStartAnalyze = async (payload: AnalyzeSubmitPayload) => {
    analyzeAbortRef.current?.abort();
    analyzeWaitResolveRef.current?.();
    analyzeWaitResolveRef.current = null;
    const ctrl = new AbortController();
    analyzeAbortRef.current = ctrl;

    analyzeEarlyAnswersRef.current = {};
    let sawEarlyQuestion = false;
    setActiveWorkId(null);
    setStageReceipt(null);
    setAnalyzeSession({
      previewUrl: payload.previewUrl,
      videoUrl: payload.videoUrl,
      title: payload.titleHint || COPY.upload.fieldTitlePlaceholder,
      venue: payload.venue,
      stages: [],
      earlyAnswers: {},
      startedAt: Date.now(),
      awaitingRoomCheck: false,
    });

    let streamError = '';
    const created = await streamAnalyzeWork(
      payload,
      ev => {
        if (ev.key === 'error') {
          streamError = ev.error || ev.detail;
          return;
        }
        if (ev.earlyQuestions && ev.earlyQuestions.length > 0) {
          sawEarlyQuestion = true;
        }
        setAnalyzeSession(cur =>
          cur
            ? {
                ...cur,
                title: ev.title || cur.title,
                stages: [...cur.stages, ev],
                awaitingRoomCheck: sawEarlyQuestion && Object.keys(analyzeEarlyAnswersRef.current).length === 0,
              }
            : cur,
        );
      },
      ctrl.signal,
    );

    if (ctrl.signal.aborted) return;
    if (!created) {
      setAnalyzeSession(null);
      showToast(streamError || COPY.upload.analyzeFailed);
      return;
    }

    // Pause cleanly until user answers the single room check (or selects "I only have a photo")
    if (sawEarlyQuestion && Object.keys(analyzeEarlyAnswersRef.current).length === 0) {
      setAnalyzeSession(cur => (cur ? { ...cur, awaitingRoomCheck: true } : cur));
      await new Promise<void>(resolve => {
        analyzeWaitResolveRef.current = resolve;
      });
      analyzeWaitResolveRef.current = null;
      if (ctrl.signal.aborted) return;
    }

    let finalWork = created;
    for (const [qId, ans] of Object.entries(analyzeEarlyAnswersRef.current)) {
      const updated = await submitQuestionAnswer(finalWork.id, qId, ans);
      if (updated) finalWork = updated;
      if (finalWork.model3dId === 'moma-unsupervised' && /no shadow|emissive/i.test(ans)) {
        const refuted = await submitPartVerdict(finalWork.id, 'projector', 'refuted');
        if (refuted) finalWork = refuted;
      }
    }

    // Brief beat so user sees the completed optical markers before transitioning smoothly into 3D cutaway
    window.setTimeout(() => {
      if (ctrl.signal.aborted) return;
      setWorks(cur => [...cur.filter(w => w.id !== finalWork.id), finalWork]);
      setAnalyzeSession(null);
      openWork(finalWork);
    }, 320);
  };

  // The clip's object URL lives only as long as the scan view that plays it.
  const sessionVideoUrl = analyzeSession?.videoUrl;
  useEffect(() => {
    if (!sessionVideoUrl) return;
    return () => URL.revokeObjectURL(sessionVideoUrl);
  }, [sessionVideoUrl]);

  const handleStopAnalyze = () => {
    analyzeAbortRef.current?.abort();
    analyzeWaitResolveRef.current?.();
    analyzeWaitResolveRef.current = null;
    setAnalyzeSession(null);
  };

  const visibleWorks = useMemo(() => {
    const source = filter === 'trash' ? trashed : works;
    const q = query.trim().toLowerCase();
    return source.filter(w => {
      if (filter === 'starred' && !w.favorite) return false;
      if (!q) return true;
      return `${w.title} ${w.artist} ${w.venue} ${w.medium}`.toLowerCase().includes(q);
    });
  }, [works, trashed, filter, query]);

  const savedCount = works.filter(w => w.favorite).length;
  const activePart = activeWork?.parts.find(p => p.id === activePartId) || null;
  const insidePart = (insidePartId && activeWork?.parts.find(p => p.id === insidePartId)) || null;
  const insideTeardown = insidePart ? activeWork?.teardowns?.[insidePart.id] : undefined;
  // The component taken apart, shown on the Exploded stage as a work of its own: its picture
  // (from the report) is the "photo", the teardown drawing is the plate, its pieces are the parts.
  const insideWork: WorkRecord | null = useMemo(() => {
    if (!activeWork || !insidePart) return null;
    const partImage = activeWork.customModel?.parts.find(p => p.partId === insidePart.id)?.imageUrl;
    const cover = partImage || activeWork.photoUrl;
    return {
      ...activeWork,
      photoUrl: cover,
      photoAnnotations: [],
      plateUrl: insideTeardown?.plateUrl || cover,
      plateSize: insideTeardown?.plateSize || activeWork.plateSize,
      explodedTitle: insideTeardown?.title || COPY.inside.lookInside(insidePart.code),
      parts: insideTeardown?.parts || [],
    };
  }, [activeWork, insidePart, insideTeardown]);
  const insidePiece = insideTeardown?.parts.find(p => p.id === insidePieceId) || null;
  const insideHeightM = insidePart
    ? activeWork?.customModel?.parts.find(p => p.partId === insidePart.id)?.heightM
    : undefined;
  const insideStatus = insideTeardown?.status || 'listing';
  const insidePlate = {
    status: insideStatus,
    error: insideTeardown?.error || COPY.inside.failed,
    note:
      insideStatus === 'listing'
        ? COPY.inside.listing
        : insideStatus === 'drawing'
          ? COPY.inside.drawing
          : COPY.inside.locating,
  };
  const inWorkspace = Boolean(activeWork || analyzeSession);

  return (
    <div className="trace-app">
      {/* ==================== TOP BAR (Pure calm studio bar · 1 single Segmented control) ==================== */}
      <header className={`trace-topbar ${inWorkspace ? 'is-workspace' : ''}`}>
        <div className="trace-topbar-left">
          {inWorkspace && (
            <button
              type="button"
              className="trace-mobile-back"
              onClick={backToArchive}
              aria-label={C.mobileBackAria}
            >
              <Icon name="back" />
            </button>
          )}

          <button
            type="button"
            className="trace-brand"
            onClick={backToArchive}
            aria-label={C.backToStudies}
          >
            {C.brand}
          </button>

          {inWorkspace && (
            <>
              <span className="trace-crumb-sep">/</span>
              <button
                type="button"
                className="trace-back-link"
                onClick={backToArchive}
                aria-label={C.mobileBackAria}
              >
                {C.backToStudies}
              </button>
            </>
          )}

          {activeWork && (
            <>
              <span className="trace-crumb-sep">/</span>
              <div className="trace-switcher" ref={switcherRef}>
                <button
                  type="button"
                  className="trace-switcher-btn"
                  aria-label={C.switchWorkAria}
                  aria-expanded={switcherOpen}
                  onClick={() => setSwitcherOpen(v => !v)}
                >
                  <span className="trace-switcher-title">{activeWork.title}</span>
                  <Icon name="chevron-down" className="sm" />
                </button>
                <AnimatePresence>
                  {switcherOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14, ease: EASE_SNAPPY }}
                      className="trace-menu trace-switcher-menu"
                    >
                      {works.map(w => (
                        <button
                          key={w.id}
                          type="button"
                          className={`trace-menu-item ${w.id === activeWork.id ? 'is-active' : ''}`}
                          onClick={() => openWork(w)}
                        >
                          <span className="trace-menu-code">{w.catalogNo}</span>
                          <span className="trace-menu-label">{w.title}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          )}
        </div>

        <div className="trace-topbar-center">
          {activeWork && (
            <Segmented<StageMode>
              label={C.modeAria}
              value={stageMode}
              onChange={next => {
                setStageMode(next);
                setCalibrating(false);
                const nextUrl = new URL(window.location.href);
                nextUrl.searchParams.set('mode', next);
                window.history.replaceState(null, '', nextUrl.toString());
              }}
              options={
                activeWork.has3DModel
                  ? [
                      ['photo', C.modePhoto],
                      ['exploded', C.modeExploded],
                      ['model3d', C.mode3D],
                    ]
                  : [
                      ['photo', C.modePhoto],
                      ['exploded', C.modeExploded],
                    ]
              }
            />
          )}
        </div>

        <div className="trace-topbar-right">
          {activeWork && (
            <button
              type="button"
              className={`trace-icon-circle ${activeWork.favorite ? 'is-starred' : ''}`}
              aria-label={activeWork.favorite ? C.unstarAria : C.starAria}
              onClick={() => void handleToggleFavorite(activeWork)}
            >
              <Icon name="star" filled={activeWork.favorite} />
            </button>
          )}

          <div className="trace-topbar-analyze">
            <Button
              variant={inWorkspace ? 'ghost' : 'primary'}
              size="sm"
              icon="add"
              onClick={() => setAnalyzeOpen(true)}
            >
              {C.newWork}
            </Button>
          </div>

          {activeWork && (
            <div className="trace-more" ref={moreMenuRef}>
              <button
                type="button"
                className="trace-icon-circle"
                aria-label={C.moreActionsAria}
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen(v => !v)}
              >
                <Icon name="more" />
              </button>
              <AnimatePresence>
                {moreMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.14, ease: EASE_SNAPPY }}
                    className="trace-menu trace-more-menu"
                  >
                    <button
                      type="button"
                      className="trace-menu-item trace-mobile-only"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAnalyzeOpen(true);
                      }}
                    >
                      <Icon name="add" className="sm" />
                      <span>{C.newWork}</span>
                    </button>
                    {stageMode === 'exploded' && !insidePart && (
                      <button
                        type="button"
                        className="trace-menu-item"
                        onClick={() => {
                          setCalibrating(v => !v);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <Icon name="pin" className="sm" />
                        <span>{calibrating ? C.editAnchorsDone : C.editAnchors}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="trace-menu-item trace-mobile-only"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAnalyzeOpen(true);
                      }}
                    >
                      <Icon name="add" className="sm" />
                      <span>{C.newWork}</span>
                    </button>
                    {stageMode === 'exploded' && !insidePart && (
                      <button
                        type="button"
                        className="trace-menu-item"
                        onClick={() => void handleResetAnchors()}
                      >
                        <Icon name="undo" className="sm" />
                        <span>{C.resetAnchors}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="trace-menu-item is-danger"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setConfirmTrashOpen(true);
                      }}
                    >
                      <Icon name="trash" className="sm" />
                      <span>{C.moveToTrash}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </header>

      {/* ==================== MAIN CONTENT ==================== */}
      {analyzeSession ? (
        <main className="trace-main is-workspace">
          <AnalyzeStage
            session={analyzeSession}
            onAnswerEarly={(qId, opt) => {
              analyzeEarlyAnswersRef.current = {
                ...analyzeEarlyAnswersRef.current,
                [qId]: opt,
              };
              setAnalyzeSession(cur =>
                cur
                  ? {
                      ...cur,
                      earlyAnswers: { ...cur.earlyAnswers, [qId]: opt },
                      awaitingRoomCheck: false,
                    }
                  : cur,
              );
              analyzeWaitResolveRef.current?.();
            }}
            onStop={handleStopAnalyze}
          />
        </main>
      ) : activeWork && activeLab ? (
        <main className="trace-main is-workspace">
          {/* LEFT STAGE — Pure warm drafting paper, sculpted Tripo 3D / 2D plate, ZERO cockpit clutter */}
          <section className="trace-stage-pane" aria-label={activeWork.title}>
            <div className="trace-stage-viewport">
              {stageMode === 'model3d' &&
                !insideWork &&
                activeWork.customModel &&
                activeWork.customModel.parts.length > 0 &&
                activeWork.customModel.parts.every(p => p.status === 'idle' || p.status === 'failed') && (
                  <div className="trace-gen3d" role="dialog" aria-label={C.gen3DTitle}>
                    <p className="trace-gen3d-title">{C.gen3DTitle}</p>
                    <p className="trace-gen3d-body">{C.gen3DBody(activeWork.customModel.parts.length)}</p>
                    <div className="trace-gen3d-actions">
                      <button
                        type="button"
                        className="trace-gen3d-go"
                        onClick={() => {
                          const workId = activeWork.id;
                          void sculptCustomModel(workId).then(r => {
                            if (r.work) replaceWork(r.work);
                            else if (r.error) showToast(r.error);
                          });
                        }}
                      >
                        {C.gen3DGo}
                      </button>
                      <button type="button" className="trace-gen3d-later" onClick={() => setStageMode('exploded')}>
                        {C.gen3DLater}
                      </button>
                    </div>
                  </div>
                )}
              {stageMode === 'model3d' && activeWork.has3DModel && insideWork ? (
                insideTeardown?.status === 'ready' ? (
                  <Suspense fallback={<div className="trace-stage-fallback">{COPY.dialog.busy}</div>}>
                    <Exploded3DStage
                      key={`inside3d-${insideWork.id}-${insidePartId}`}
                      work={insideWork}
                      teardown={insideTeardown}
                      teardownHeightM={insideHeightM}
                      explode={explode3D}
                      preset={preset}
                      isolate={isolate3D && Boolean(insidePieceId)}
                      activePartId={insidePieceId}
                      hoveredPartId={insideHoverId}
                      onSelectPart={setInsidePieceId}
                      onHoverPart={setInsideHoverId}
                    />
                  </Suspense>
                ) : (
                  <div className="trace-stage-fallback" role="status">
                    {insideStatus === 'failed' ? insidePlate.error : insidePlate.note}
                  </div>
                )
              ) : stageMode === 'model3d' && activeWork.has3DModel ? (
                <Suspense fallback={<div className="trace-stage-fallback">{COPY.dialog.busy}</div>}>
                  <Exploded3DStage
                    work={activeWork}
                    explode={explode3D}
                    preset={preset}
                    isolate={isolate3D}
                    useOwnParts={ownParts3D}
                    activePartId={activePartId}
                    hoveredPartId={hoveredPartId}
                    lab={activeLab}
                    onSelectPart={pid => {
                      setActivePartId(pid);
                      setPinnedPartId(pid);
                    }}
                    onHoverPart={setHoveredPartId}
                  />
                </Suspense>
              ) : insideWork && stageMode === 'exploded' ? (
                <ExplodedPlateStage
                  key={`inside-${insideWork.id}-${insidePartId}`}
                  work={insideWork}
                  mode="exploded"
                  reveal={reveal}
                  zoom={zoom}
                  calibrating={false}
                  activePartId={insidePieceId}
                  hoveredPartId={insideHoverId}
                  generatedPlate={insidePlate}
                  onSelectPart={setInsidePieceId}
                  onHoverPart={setInsideHoverId}
                />
              ) : (
                <ExplodedPlateStage
                  work={activeWork}
                  mode={stageMode === 'photo' ? 'photo' : 'exploded'}
                  reveal={stageMode === 'photo' ? 0 : reveal}
                  zoom={zoom}
                  calibrating={calibrating}
                  activePartId={activePartId}
                  hoveredPartId={hoveredPartId}
                  lab={activeLab}
                  onSelectPart={pid => {
                    setActivePartId(pid);
                    setPinnedPartId(pid);
                  }}
                  onHoverPart={setHoveredPartId}
                  onUpdateAnchor={(pid, x, y, side) => void handleUpdateAnchor(pid, x, y, side)}
                  onPatchLab={patch => patchLab(activeWork.id, patch, activeWork)}
                />
              )}
            </div>

            {/* Subtle Agent stage-change pill ONLY when Tutor drove the left stage */}
            <AnimatePresence>
              {stageReceipt && (
                <motion.div
                  key={stageReceipt.text}
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: EASE_SNAPPY }}
                  className="trace-stage-receipt"
                  role="status"
                >
                  <span
                    className={`tutor-receipt-dot ${stageReceipt.text.startsWith('Verified') ? 'is-verified' : ''}`}
                  />
                  <span>{stageReceipt.text}</span>
                  {stageReceipt.undo && (
                    <button
                      type="button"
                      className="trace-receipt-undo"
                      onClick={stageReceipt.undo}
                    >
                      {C.undoAction}
                    </button>
                  )}
                  <button
                    type="button"
                    className="trace-receipt-close"
                    aria-label={T.dismissReceiptAria}
                    onClick={() => setStageReceipt(null)}
                  >
                    <Icon name="x" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quiet floating direct-manipulation dock at bottom-left */}
            {stageMode === 'model3d' && activeWork.has3DModel && (
              <div className="trace-stage-dock">
                <label className="trace-dock-scrub">
                  <span className="trace-dock-label">{C.explodeLabel}</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={explode3D}
                    onChange={e => setExplode3D(Number(e.target.value))}
                    className="trace-slider trace-dock-slider"
                  />
                  <span className="trace-dock-pct">{Math.round(explode3D * 100)}%</span>
                </label>

                <span className="trace-dock-sep" />

                <button
                  type="button"
                  className="trace-dock-btn"
                  title={C.cycleCameraTitle}
                  onClick={() =>
                    setPreset(cur => (cur === 'iso' ? 'side' : cur === 'side' ? 'front' : 'iso'))
                  }
                >
                  <Icon name="refresh" />
                  <span>
                    {preset === 'iso'
                      ? C.presetIso
                      : preset === 'side'
                        ? C.presetSide
                        : C.presetFront}
                  </span>
                </button>

                {(insidePart ? insidePiece : activePart) && (
                  <button
                    type="button"
                    className={`trace-dock-btn ${isolate3D ? 'is-on' : ''}`}
                    onClick={() => setIsolate3D(v => !v)}
                  >
                    <Icon name="eye" />
                    <span>
                      {isolate3D ? C.showAll : C.isolatePart((insidePart ? insidePiece : activePart)!.code)}
                    </span>
                  </button>
                )}

                {insidePart && (
                  <button type="button" className="trace-dock-btn is-on" onClick={() => setInsidePartId(null)}>
                    <Icon name="back" />
                    <span className="trace-dock-btn-text">{insidePart.code}</span>
                  </button>
                )}

                {activePart && !insidePart && (
                  <button
                    type="button"
                    className="trace-dock-btn trace-dock-btn--inside trace-dock-btn--wide-only"
                    title={COPY.inside.lookInsideTitle}
                    onClick={() => void openInside(activePart.id)}
                  >
                    <Icon name="layers" />
                    <span className="trace-dock-btn-text">{COPY.inside.lookInside(activePart.code)}</span>
                  </button>
                )}

                {activeWork.customModel &&
                  !insidePart &&
                  (() => {
                    const model = activeWork.customModel;
                    const own = model.parts;
                    const ready = own.filter(p => p.status === 'ready').length;
                    const missing = own.filter(p => p.status !== 'ready');
                    const drawing = own.filter(p => p.status === 'drawing' || p.status === 'queued').length;
                    const sculpting = own.filter(p => p.status === 'running');
                    const busy = model.status === 'generating';
                    const pct = Math.round(
                      sculpting.reduce((sum, p) => sum + (p.progress || 0), 0) / Math.max(1, sculpting.length),
                    );
                    const workId = activeWork.id;
                    // Works read from an upload have no reference assembly to switch back to.
                    const hasReference = !activeWork.curriculum;
                    const status = missing.length > 0 && (
                      <>
                        <span className="trace-dock-note" role="status" title={model.message}>
                          {busy && sculpting.length
                            ? C.ownPartsSculpting(ready, own.length, pct)
                            : busy && drawing
                              ? C.ownPartsDrawing(drawing)
                              : model.message || C.ownPartsWaiting(missing.length)}
                        </span>
                        {!busy && (
                          <button
                            type="button"
                            className="trace-dock-btn trace-dock-btn--sculpt"
                            aria-label={C.sculptParts}
                            title={C.sculptPartsTitle}
                            onClick={() =>
                              void sculptCustomModel(workId).then(r => {
                                if (r.work) replaceWork(r.work);
                                else if (r.error) showToast(r.error);
                              })
                            }
                          >
                            <Icon name="refresh" />
                            <span className="trace-dock-btn-text">{C.sculptParts}</span>
                          </button>
                        )}
                      </>
                    );
                    if (!ready || !hasReference) return status;
                    return (
                      <>
                        {status}
                        <button
                          type="button"
                          className={`trace-dock-btn trace-dock-btn--own ${ownParts3D ? 'is-on' : ''}`}
                          aria-pressed={ownParts3D}
                          aria-label={C.ownParts(ready, own.length)}
                          title={C.ownPartsTitle}
                          onClick={() => setOwnParts3D(v => !v)}
                        >
                          <Icon name="grid" />
                          <span className="trace-dock-btn-text">
                            {C.ownParts(ready, own.length)}
                          </span>
                        </button>
                      </>
                    );
                  })()}
              </div>
            )}

            {stageMode === 'exploded' && (
              <div className="trace-stage-dock">
                <label className="trace-dock-scrub">
                  <span className="trace-dock-label">{C.revealLabel}</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={reveal}
                    onChange={e => setReveal(Number(e.target.value))}
                    className="trace-slider trace-dock-slider"
                  />
                  <span className="trace-dock-pct">{Math.round(reveal * 100)}%</span>
                </label>

                <span className="trace-dock-sep" />

                <button
                  type="button"
                  className={`trace-dock-btn ${zoom > 1 ? 'is-on' : ''}`}
                  onClick={() => setZoom(z => (z > 1 ? 1 : 1.45))}
                >
                  <span>{zoom > 1 ? C.zoomReset : C.zoomIn}</span>
                </button>

                {insidePart ? (
                  <button type="button" className="trace-dock-btn is-on" onClick={() => setInsidePartId(null)}>
                    <Icon name="back" />
                    <span className="trace-dock-btn-text">{insidePart.code}</span>
                  </button>
                ) : (
                  activePart && (
                    <button
                      type="button"
                      className="trace-dock-btn trace-dock-btn--inside"
                      title={COPY.inside.lookInsideTitle}
                      onClick={() => void openInside(activePart.id)}
                    >
                      <Icon name="layers" />
                      <span className="trace-dock-btn-text">{COPY.inside.lookInside(activePart.code)}</span>
                    </button>
                  )
                )}

                {calibrating && (
                  <button
                    type="button"
                    className="trace-dock-btn is-on"
                    onClick={() => setCalibrating(false)}
                  >
                    <span>{C.editAnchorsDone}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* RIGHT PANE — Rebuilt Guided Studio Tutor (Direction A, zero tab clutter) */}
          {insidePart ? (
            <InsidePanel
              part={insidePart}
              teardown={insideTeardown}
              in3D={stageMode === 'model3d'}
              can3D={Boolean(activeWork.has3DModel)}
              onBuild3D={() => void buildPieces3D()}
              onShow3D={view => {
                setIsolate3D(false);
                setStageMode('model3d');
                const workId = activeWork.id;
                if (insideTeardown?.view3d === view) return;
                void chooseInside3D(workId, insidePart.id, view).then(r => {
                  if (r.work) {
                    const fresh = r.work;
                    setWorks(cur => cur.map(w => (w.id === workId ? { ...w, teardowns: fresh.teardowns } : w)));
                  } else if (r.error) showToast(r.error);
                });
              }}
              selectedId={insidePieceId}
              hoveredId={insideHoverId}
              onSelect={setInsidePieceId}
              onHover={setInsideHoverId}
              onBack={() => setInsidePartId(null)}
              onRetry={() => void openInside(insidePart.id, true)}
              startTab={insideTab.tab}
              openedAt={insideTab.at}
            />
          ) : (
            <GuidedTutorPanel
              work={activeWork}
              activePartId={activePartId}
              pinnedPartId={pinnedPartId}
              momaOverturned={momaOverturned}
              onClearPin={() => setPinnedPartId(null)}
              onPinPart={pid => setPinnedPartId(pid)}
              onApplyStage={handleTutorApplyStage}
              onLookInside={(pid, tab) => void openInside(pid, false, tab)}
            />
          )}
        </main>
      ) : (
        /* ==================== INSTALLATION COLLECTION ARCHIVE ==================== */
        <main className="trace-archive">
          <div className="archive-head">
            <h1 className="archive-title">{C.studiesTitle}</h1>

            <div className="archive-controls">
              <div className="archive-search-wrap">
                <Icon name="search" className="archive-search-ico" />
                <input
                  type="search"
                  className="archive-search is-bare"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={C.searchPlaceholder}
                />
              </div>

              {(savedCount > 0 || trashed.length > 0) && (
                <div className="archive-filters" role="group" aria-label={C.navAria}>
                  <button
                    type="button"
                    className={`archive-filter-btn ${filter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setFilter('all')}
                  >
                    {C.filterAll}
                  </button>
                  {savedCount > 0 && (
                    <button
                      type="button"
                      className={`archive-filter-btn ${filter === 'starred' ? 'is-active' : ''}`}
                      onClick={() => setFilter('starred')}
                    >
                      {C.filterStarred}
                    </button>
                  )}
                  {trashed.length > 0 && (
                    <button
                      type="button"
                      className={`archive-filter-btn ${filter === 'trash' ? 'is-active' : ''}`}
                      onClick={() => setFilter('trash')}
                    >
                      {C.trash}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {visibleWorks.length === 0 ? (
            <div className="archive-empty">
              {filter === 'trash' ? C.emptyTrash : C.emptyArchive}
            </div>
          ) : (
            <div className="archive-grid">
              {visibleWorks.map(w => {
                const prog = studyProgressLabel(w);
                return (
                  <article key={w.id} className="archive-card">
                    <div
                      className="archive-card-hit"
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (filter !== 'trash') openWork(w);
                      }}
                      onKeyDown={e => {
                        if (filter !== 'trash' && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openWork(w);
                        }
                      }}
                    >
                      <div className="archive-media">
                        <img src={w.photoUrl} alt={w.title} className="archive-img" />
                        <span className="archive-plate-num">{w.catalogNo}</span>
                        {w.has3DModel && <span className="archive-3d-tag">{C.badge3D}</span>}
                      </div>

                      <div className="archive-card-body">
                        <div className="archive-card-top">
                          <h2 className="archive-card-title">{w.title}</h2>
                        </div>
                        <p className="archive-card-venue">
                          {w.artist} · {w.venue}
                        </p>
                        <div className="archive-card-meta">
                          <span className={`archive-meta-pill ${prog.verified ? 'is-verified' : ''}`}>
                            {prog.text}
                          </span>
                        </div>
                      </div>
                    </div>

                    {filter === 'trash' ? (
                      <div className="archive-trash-bar">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon="undo"
                          onClick={() => void handleRestoreFromTrash(w)}
                        >
                          {C.restore}
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={`archive-star-btn ${w.favorite ? 'is-starred' : ''}`}
                        aria-label={w.favorite ? C.unstarAria : C.starAria}
                        onClick={e => {
                          e.stopPropagation();
                          void handleToggleFavorite(w);
                        }}
                      >
                        <Icon name="star" filled={w.favorite} />
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* ==================== DIALOGS & TOAST ==================== */}
      <AnalyzeModal
        open={analyzeOpen}
        onOpenChange={setAnalyzeOpen}
        onStartStream={payload => void handleStartAnalyze(payload)}
      />

      <ConfirmDialog
        open={confirmTrashOpen}
        onOpenChange={setConfirmTrashOpen}
        title={C.deleteModalTitle}
        description={C.deleteModalDesc}
        confirmLabel={C.deleteModalConfirm}
        onConfirm={handleMoveToTrash}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18, ease: EASE_SNAPPY }}
            className="trace-toast"
            role="status"
          >
            <span>{toast.text}</span>
            {toast.onUndo && (
              <button type="button" className="trace-toast-undo" onClick={toast.onUndo}>
                {C.undoAction}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
