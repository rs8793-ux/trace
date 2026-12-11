import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { COPY } from '../copy';
import { formatClipTime } from '../media';
import {
  answerTutorPrompt,
  getCurriculumForWork,
  type BuildGearOption,
  type StagePatch,
} from '../tutor/tutorCurriculum';
import { LiveBuildPreview } from '../tutor/LiveBuildPreview';
import type { WorkPart, WorkRecord } from '../types';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/icons';

const T = COPY.tutor;
const C = COPY.app;

const EASE_SNAPPY: [number, number, number, number] = [0.23, 1, 0.32, 1];
const SPRING_ZERO_BOUNCE = { type: 'spring' as const, duration: 0.3, bounce: 0 };

/** better-ui contextual icon morph: scale 0.25→1, opacity 0→1, blur 4px→0px */
function MorphIcon({ name, iconKey }: { name: IconName; iconKey: string }) {
  return (
    <span className="tutor-morph-ico">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={iconKey}
          initial={{ opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
          transition={SPRING_ZERO_BOUNCE}
          className="tutor-morph-ico-inner"
        >
          <Icon name={name} />
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export interface TutorStageUndo {
  label: string;
  onUndo: () => void;
}

export function GuidedTutorPanel({
  work,
  activePartId,
  pinnedPartId,
  momaOverturned,
  onClearPin,
  onPinPart,
  onApplyStage,
  onLookInside,
}: {
  work: WorkRecord;
  activePartId: string | null;
  pinnedPartId: string | null;
  momaOverturned: boolean;
  onClearPin: () => void;
  onPinPart: (partId: string) => void;
  onApplyStage: (patch: StagePatch) => (() => void) | undefined;
  /** Take the selected component apart on the stage. */
  onLookInside?: (partId: string, tab?: 'understand' | 'build') => void;
}) {
  const curriculum = getCurriculumForWork(work);
  const [phase, setPhase] = useState<'understand' | 'build'>('understand');
  const [activeBeatIdx, setActiveBeatIdx] = useState(0);
  const [beatActionOn, setBeatActionOn] = useState<Record<string, boolean>>({});
  const [selectedGearId, setSelectedGearId] = useState(curriculum.gears[0].id);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [openCodeStep, setOpenCodeStep] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [ctxDismissed, setCtxDismissed] = useState(false);
  const [reply, setReply] = useState<{
    question: string;
    text: string;
    receipt?: string;
    undo?: () => void;
  } | null>(null);

  // Reset lesson & gear cleanly when switching installations
  useEffect(() => {
    const nextCurr = getCurriculumForWork(work);
    setPhase('understand');
    setActiveBeatIdx(0);
    setBeatActionOn({});
    setSelectedGearId(nextCurr.gears[0].id);
    setOpenCodeStep(null);
    setReply(null);
    setInputText('');
    setCtxDismissed(false);
  }, [work.id]);

  // Re-attach component context whenever user selects a part on the stage or switches beats
  useEffect(() => {
    if (activePartId || pinnedPartId) {
      setCtxDismissed(false);
    }
  }, [activePartId, pinnedPartId]);

  const activeGear: BuildGearOption =
    curriculum.gears.find(g => g.id === selectedGearId) || curriculum.gears[0];
  const activeGearIdx = Math.max(0, curriculum.gears.indexOf(activeGear));
  // The full route's real parts list, once a component has been taken apart (prefer the selected one)
  const builtParts = Object.values(work.teardowns || {}).filter(t => t.status === 'ready' && t.build?.total);
  const partsList =
    builtParts.find(t => t.partId === (pinnedPartId || activePartId)) ||
    builtParts.find(t => t.build?.basedOn) ||
    builtParts[0];
  const partsListPart = partsList ? work.parts.find(p => p.id === partsList.partId) : undefined;
  const partsCost = partsList?.build?.total.match(/\$[\d,]+(?:\s*[–-]\s*\$?[\d,]+)?/)?.[0];
  const isLastGear = (i: number) => i === curriculum.gears.length - 1 && curriculum.gears.length > 1;
  const resolvedPartId = pinnedPartId || activePartId;
  const contextPart: WorkPart | null =
    !ctxDismissed && resolvedPartId
      ? work.parts.find(p => p.id === resolvedPartId) || null
      : null;
  const doneCount = activeGear.steps.filter(s => checkedSteps[s.id]).length;

  const selectBeat = (idx: number) => {
    setActiveBeatIdx(idx);
    const beat = curriculum.beats[idx];
    if (beat) onApplyStage(beat.stage);
  };

  const triggerBeatAction = (beatId: string) => {
    const beat = curriculum.beats.find(b => b.id === beatId);
    if (!beat?.action) return;
    const isOn = beat.action.isVerdict ? momaOverturned : Boolean(beatActionOn[beatId]);
    if (isOn) {
      onApplyStage(beat.action.resetPatch);
      setBeatActionOn(cur => ({ ...cur, [beatId]: false }));
    } else {
      onApplyStage(beat.action.patch);
      setBeatActionOn(cur => ({ ...cur, [beatId]: true }));
    }
  };

  const askTutor = (rawPrompt: string) => {
    const q = rawPrompt.trim();
    if (!q) return;
    const res = answerTutorPrompt(work, q, contextPart, momaOverturned);
    const undo = res.stage ? onApplyStage(res.stage) : undefined;
    if (res.gearOverride) setSelectedGearId(res.gearOverride);
    if (res.switchToBuild) setPhase('build');
    setReply({
      question: contextPart ? `${contextPart.code} · ${q}` : q,
      text: res.text,
      receipt: res.stage?.receipt,
      undo,
    });
    setInputText('');
  };

  const handleCopy = async (stepId: string, code: string) => {
    // Only say "Copied" once the browser has accepted the write; some browsers block clipboard access.
    try {
      if (!navigator.clipboard) return;
      await navigator.clipboard.writeText(code);
    } catch {
      return;
    }
    setCopiedId(stepId);
    window.setTimeout(() => setCopiedId(cur => (cur === stepId ? null : cur)), 1800);
  };

  return (
    <aside className="tutor-pane" aria-label={T.panelAria}>
      {/* Calm editorial header — ZERO borders, pure spacing & type hierarchy */}
      <div className="tutor-head">
        <div className="tutor-title-block">
          <h1 className="tutor-title">{work.title}</h1>
          <p className="tutor-subtitle">
            {work.artist}
            {work.venue ? ` · ${work.venue}` : ''}
          </p>
        </div>

        <div className="tutor-intent" role="tablist" aria-label={T.intentAria}>
          {(
            [
              { id: 'understand', label: T.phaseUnderstand },
              { id: 'build', label: T.phaseBuild },
            ] as const
          ).map(tab => {
            const active = phase === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`tutor-intent-btn ${active ? 'is-active' : ''}`}
                onClick={() => setPhase(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.id === 'build' && doneCount > 0 && (
                  <span className="tutor-done-pill">
                    {doneCount}/{activeGear.steps.length}
                  </span>
                )}
                {active && (
                  <motion.span
                    layoutId="tutor-intent-underline"
                    className="tutor-intent-bar"
                    transition={SPRING_ZERO_BOUNCE}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable study body with bottom clearance for floating composer */}
      <div className="tutor-scroll">
        <AnimatePresence mode="wait" initial={false}>
          {phase === 'understand' ? (
            <motion.div
              key="understand"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_SNAPPY }}
              className="tutor-beats"
            >
              {work.interaction && work.interaction.steps.length > 0 && (
                <section className="tutor-clip" aria-label={T.clipTitle}>
                  <div className="tutor-clip-head">
                    <h2 className="tutor-clip-title">{T.clipTitle}</h2>
                    <p className="tutor-clip-meta">
                      {T.clipMeta(work.interaction.framesRead, work.interaction.durationSec)}
                    </p>
                  </div>
                  {work.interaction.summary && <p className="tutor-clip-summary">{work.interaction.summary}</p>}
                  <ol className="tutor-clip-steps">
                    {work.interaction.steps.map((step, i) => (
                      <li key={`${step.t}-${i}`} className="tutor-clip-step">
                        <span className="tutor-clip-time">{formatClipTime(step.t)}</span>
                        <div className="tutor-clip-text">
                          <p className="tutor-clip-label">{step.label}</p>
                          <p className="tutor-clip-detail">{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {curriculum.beats.map((beat, idx) => {
                const isCurrent = idx === activeBeatIdx;
                const isDone = idx < activeBeatIdx;
                const isActOn = beat.action?.isVerdict
                  ? momaOverturned
                  : Boolean(beatActionOn[beat.id]);

                return (
                  <div
                    key={beat.id}
                    className={`tutor-beat ${isCurrent ? 'is-current' : ''} ${isDone ? 'is-done' : ''}`}
                  >
                    <button
                      type="button"
                      className="tutor-beat-head"
                      onClick={() => selectBeat(idx)}
                    >
                      <span className="tutor-beat-num">{beat.stepNum}</span>
                      <span className="tutor-beat-title">{beat.title}</span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isCurrent && (
                        <motion.div
                          key="content"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.24, ease: EASE_SNAPPY }}
                          className="tutor-beat-collapse"
                        >
                          <div className="tutor-beat-body">
                            <p className="tutor-beat-prose">{beat.body}</p>

                            {beat.citedParts.length > 0 && (
                              <div className="tutor-cited-row">
                                {beat.citedParts.map(pid => {
                                  const part = work.parts.find(p => p.id === pid);
                                  if (!part) return null;
                                  const focused = activePartId === part.id;
                                  return (
                                    <button
                                      key={pid}
                                      type="button"
                                      className={`tutor-part-chip ${focused ? 'is-focused' : ''}`}
                                      onClick={() => {
                                        onPinPart(part.id);
                                        onApplyStage({
                                          activePartId: part.id,
                                          isolate: false,
                                          receipt: `${part.code} · ${part.name}`,
                                        });
                                      }}
                                    >
                                      <span className={`tutor-ev-dot is-${part.evidence}`} />
                                      <span className="tutor-mono">{part.code}</span>
                                      <span>{part.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <div className="tutor-beat-foot">
                              {beat.action && (
                                <button
                                  type="button"
                                  className={`tutor-stage-btn ${isActOn ? 'is-revert' : 'is-primary'} ${beat.action.isVerdict ? 'is-verdict' : ''}`}
                                  onClick={() => triggerBeatAction(beat.id)}
                                >
                                  <MorphIcon
                                    name={isActOn ? 'undo' : 'play'}
                                    iconKey={isActOn ? 'undo' : 'play'}
                                  />
                                  <span>{isActOn ? beat.action.activeLabel : beat.action.label}</span>
                                </button>
                              )}

                              {idx + 1 < curriculum.beats.length ? (
                                <button
                                  type="button"
                                  className={`tutor-next-btn ${isActOn ? 'is-primary' : ''}`}
                                  onClick={() => selectBeat(idx + 1)}
                                >
                                  <span>{T.nextStep}</span>
                                  <Icon name="arrow-right" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="tutor-build-cta"
                                  onClick={() => {
                                    setPhase('build');
                                    onApplyStage({
                                      explode: 0.44,
                                      preset: 'iso',
                                      isolate: false,
                                    });
                                  }}
                                >
                                  <span>{T.startBuilding}</span>
                                  <Icon name="arrow-right" strong />
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </motion.div>
          ) : (
            <motion.div
              key="build"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_SNAPPY }}
              className="tutor-build"
            >
              <p className="tutor-build-intro">{T.buildIntro}</p>
              <div className="tutor-gear-row" role="group" aria-label={T.chooseGearAria}>
                {curriculum.gears.map((g, gi) => {
                  const active = g.id === activeGear.id;
                  const cost = isLastGear(gi) && partsCost ? partsCost : g.cost;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className={`tutor-gear-chip ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedGearId(g.id);
                        // The real thing: its parts, print files, 3D and exports all live in Look inside → Build
                        if (isLastGear(gi) && partsList?.build && partsListPart && onLookInside) {
                          onLookInside(partsListPart.id, 'build');
                          return;
                        }
                        if (work.model3dId === 'particle-mirror') {
                          onApplyStage({
                            labPatch: {
                              particleRoute: g.previewMode === 'optical' ? 'optical_flow' : 'depth',
                            },
                            receipt: `${g.label} (${g.cost})`,
                          });
                        }
                      }}
                    >
                      <span className="tutor-gear-tier">{T.gearTiers[gi] || ''}</span>
                      <span className="tutor-gear-name">{g.label}</span>
                      <span className="tutor-gear-cost">
                        {cost} · {g.time}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="tutor-build-summary">{activeGear.summary}</p>
              {/* On the full route the parts list below replaces the generic gear line, so the two never disagree */}
              {!(isLastGear(activeGearIdx) && partsList?.build && partsListPart) && (
                <div className="tutor-build-meta">
                  <span>{activeGear.stack}</span>
                </div>
              )}

              {isLastGear(activeGearIdx) && partsList?.build && partsListPart && (
                <div className="tutor-build-parts">
                  <p className="tutor-build-parts-title">{T.gearPartsTitle(partsListPart.code)}</p>
                  <p className="tutor-build-parts-body">
                    {T.gearPartsBody(partsList.build.basedOn.split(/[,(]/)[0].trim() || partsListPart.name, partsList.build.total)}
                  </p>
                  {onLookInside && (
                    <button type="button" className="tutor-build-cta" onClick={() => onLookInside(partsListPart.id, 'build')}>
                      <span>{T.gearPartsOpen}</span>
                      <Icon name="arrow-right" className="sm" />
                    </button>
                  )}
                </div>
              )}

              {/* The live preview is written for the sample pieces; a new piece's own routes go straight to the steps */}
              {!work.curriculum && <LiveBuildPreview mode={activeGear.previewMode} />}

              <p className="tutor-build-progress">{T.stepsProgress(doneCount, activeGear.steps.length)}</p>

              <div className="tutor-bsteps">
                {activeGear.steps.map((step, i) => {
                  const done = Boolean(checkedSteps[step.id]);
                  const codeOpen = openCodeStep === step.id;
                  const stepPart = work.parts.find(p => p.id === step.focusPartId);
                  return (
                    <div key={step.id} className={`tutor-bstep ${done ? 'is-done' : ''}`}>
                      <button
                        type="button"
                        className={`tutor-bstep-check ${done ? 'is-checked' : ''}`}
                        aria-label={T.markStepDoneAria(i + 1)}
                        onClick={() =>
                          setCheckedSteps(cur => ({ ...cur, [step.id]: !cur[step.id] }))
                        }
                      >
                        {done ? <Icon name="check" /> : <span>{i + 1}</span>}
                      </button>

                      <div className="tutor-bstep-main">
                        <div className="tutor-bstep-top">
                          <button
                            type="button"
                            className="tutor-bstep-title"
                            onClick={() =>
                              onApplyStage({
                                mode: 'model3d',
                                activePartId: step.focusPartId,
                                explode: 0.82,
                                receipt: stepPart ? `${stepPart.code} · ${stepPart.name}` : undefined,
                              })
                            }
                          >
                            {step.title}
                          </button>
                          {stepPart && (
                            <button
                              type="button"
                              className="tutor-code-tag"
                              onClick={() =>
                                onApplyStage({
                                  mode: 'model3d',
                                  activePartId: stepPart.id,
                                  explode: 0.82,
                                  receipt: `${stepPart.code} · ${stepPart.name}`,
                                })
                              }
                            >
                              {stepPart.code}
                            </button>
                          )}
                        </div>

                        <p className="tutor-bstep-desc">{step.summary}</p>

                        {step.code && (
                          <div className="tutor-code-wrap">
                            <div className="tutor-code-actions">
                              <button
                                type="button"
                                className="tutor-link-btn"
                                onClick={() => setOpenCodeStep(codeOpen ? null : step.id)}
                              >
                                {codeOpen ? T.hideSnippet : T.showSnippet(step.codeLang || 'code')}
                              </button>
                              {codeOpen && (
                                <button
                                  type="button"
                                  className="tutor-link-btn"
                                  onClick={() => void handleCopy(step.id, step.code!)}
                                >
                                  <MorphIcon
                                    name={copiedId === step.id ? 'check' : 'copy'}
                                    iconKey={copiedId === step.id ? 'copied' : 'copy'}
                                  />
                                  <span>{copiedId === step.id ? T.copiedCode : T.copyCode}</span>
                                </button>
                              )}
                            </div>

                            <AnimatePresence initial={false}>
                              {codeOpen && (
                                <motion.pre
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  transition={{ duration: 0.2, ease: EASE_SNAPPY }}
                                  className="tutor-code-block"
                                >
                                  <code>{step.code}</code>
                                </motion.pre>
                              )}
                            </AnimatePresence>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Floating bottom dock: fade mask + optional inline answer + Claude/MagicPath squircle composer */}
      <div className="tutor-composer-wrap">
        <AnimatePresence>
          {reply && (
            <motion.div
              key="reply"
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EASE_SNAPPY }}
              className="tutor-reply-card"
            >
              <div className="tutor-reply-top">
                <span className="tutor-reply-q">{reply.question}</span>
                <button
                  type="button"
                  className="tutor-icon-btn"
                  aria-label={T.closeReplyAria}
                  onClick={() => setReply(null)}
                >
                  <Icon name="x" />
                </button>
              </div>
              <p className="tutor-reply-text">{reply.text}</p>
              {reply.receipt && (
                <div className="tutor-reply-receipt">
                  <span
                    className={`tutor-receipt-dot ${reply.receipt.startsWith('Verified') ? 'is-verified' : ''}`}
                  />
                  <span>{reply.receipt}</span>
                  {reply.undo && (
                    <button
                      type="button"
                      className="tutor-link-btn"
                      onClick={() => {
                        reply.undo?.();
                        setReply(null);
                      }}
                    >
                      {C.undoAction}
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Single elevated white squircle card — MagicPath/Claude context-inside-composer craft */}
        <form
          className="tutor-composer"
          onSubmit={e => {
            e.preventDefault();
            askTutor(inputText);
          }}
        >
          <AnimatePresence initial={false}>
            {contextPart && (
              <motion.div
                key={contextPart.id}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: EASE_SNAPPY }}
                className="tutor-composer-ctx-wrap"
              >
                <div className="tutor-composer-ctx">
                  <span className="tutor-ctx-pill">
                    <span className={`tutor-ev-dot is-${contextPart.evidence}`} />
                    <span className="tutor-mono">{contextPart.code}</span>
                    <span className="tutor-ctx-name">{contextPart.name}</span>
                    <button
                      type="button"
                      className="tutor-ctx-clear"
                      aria-label={T.clearPartAria}
                      onClick={() => {
                        setCtxDismissed(true);
                        onClearPin();
                      }}
                    >
                      <Icon name="x" />
                    </button>
                  </span>

                  <div className="tutor-ctx-quick">
                    <button
                      type="button"
                      className="tutor-quick-btn"
                      onClick={() => askTutor(`Explain ${contextPart.code} ${contextPart.name}`)}
                    >
                      {T.quickExplain}
                    </button>
                    <button
                      type="button"
                      className="tutor-quick-btn"
                      onClick={() => askTutor(`Unplug ${contextPart.code}`)}
                    >
                      {T.quickUnplug}
                    </button>
                    <button
                      type="button"
                      className="tutor-quick-btn"
                      onClick={() => askTutor(`Build ${contextPart.code} on a budget`)}
                    >
                      {T.quickBuild}
                    </button>
                    {onLookInside && (
                      <button
                        type="button"
                        className="tutor-quick-btn"
                        onClick={() => onLookInside(contextPart.id)}
                      >
                        {COPY.inside.quick}
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="tutor-composer-row">
            <input
              type="text"
              className="tutor-composer-input is-bare"
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              placeholder={
                contextPart ? T.composerPlaceholderPart(contextPart.code) : T.composerPlaceholder
              }
            />
            <button
              type="submit"
              className="tutor-composer-send"
              disabled={!inputText.trim()}
              aria-label={T.sendAria}
            >
              <Icon name="send" strong />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}
