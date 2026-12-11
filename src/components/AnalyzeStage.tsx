import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { COPY } from '../copy';
import { prefersReducedMotion, releaseVideoOnUnmount } from '../media';
import type { StreamStageEvent } from '../types';
import { Icon } from '../ui/Icon';

const T = COPY.tutor;
const EASE_SNAPPY: [number, number, number, number] = [0.23, 1, 0.32, 1];

export interface AnalyzeSessionState {
  previewUrl: string;
  /** Set when the capture is a video; previewUrl is then its poster frame. */
  videoUrl?: string;
  title: string;
  venue: string;
  stages: StreamStageEvent[];
  earlyAnswers: Record<string, string>;
  startedAt: number;
  awaitingRoomCheck?: boolean;
}

/**
 * Live in-workbench installation analysis view.
 * Single status source in the right step stream (zero duplicated pills/lists);
 * optical scan pauses cleanly once the 1-tap room check needs user confirmation.
 */
export function AnalyzeStage({
  session,
  onAnswerEarly,
  onStop,
}: {
  session: AnalyzeSessionState;
  onAnswerEarly: (questionId: string, option: string) => void;
  onStop: () => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);

  const latestStage = session.stages[session.stages.length - 1];
  const evidenceStage = session.stages.find(s => s.previewParts && s.previewParts.length > 0);
  const detectedParts = evidenceStage?.previewParts || [];
  // For clips, pins are placed on the frame the analysis chose, so the stage settles on that still.
  const chosenStill = session.stages.find(s => s.photoUrl)?.photoUrl;
  const earlyQuestion = evidenceStage?.earlyQuestions?.[0] || null;
  const isAnswered = Boolean(earlyQuestion && session.earlyAnswers[earlyQuestion.id]);
  const isWaitingForUser = Boolean(earlyQuestion && !isAnswered && session.awaitingRoomCheck);
  const isComplete = latestStage?.key === 'complete' && (!earlyQuestion || isAnswered);

  useEffect(() => {
    if (isWaitingForUser || isComplete) return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - session.startedAt);
    }, 100);
    return () => window.clearInterval(id);
  }, [session.startedAt, isWaitingForUser, isComplete]);

  const elapsedStr = (elapsedMs / 1000).toFixed(1);

  // Separate real room observation choices from the photo-only fallback
  const primaryOpts = earlyQuestion
    ? earlyQuestion.options.filter(o => !/photo only|still photo|from photo/i.test(o))
    : [];
  const fallbackOpt = earlyQuestion
    ? earlyQuestion.options.find(o => /photo only|still photo|from photo/i.test(o)) || null
    : null;

  return (
    <div className="analyze-workspace">
      {/* Left stage: uploaded photograph + optical scan beam + calibrated spatial pins */}
      <section className="analyze-stage-pane" aria-label={T.analyzingLabel}>
        <div className="analyze-photo-frame">
          {session.videoUrl && !chosenStill ? (
            <video
              ref={releaseVideoOnUnmount}
              src={session.videoUrl}
              poster={session.previewUrl}
              className="analyze-photo-img"
              muted
              loop
              playsInline
              autoPlay={!prefersReducedMotion()}
              controls={prefersReducedMotion()}
              aria-label={session.title}
            />
          ) : (
            <img src={chosenStill || session.previewUrl} alt="" className="analyze-photo-img" />
          )}

          {!isComplete && (
            <div
              className={`analyze-scan-beam ${isWaitingForUser ? 'is-paused' : ''}`}
              aria-hidden="true"
            />
          )}

          <AnimatePresence>
            {detectedParts.map((part, i) => {
              const px = part.x ?? 0.3 + i * 0.14;
              const py = part.y ?? 0.28 + i * 0.16;
              const alignCls =
                px > 0.56 ? 'is-align-right' : px < 0.32 ? 'is-align-left' : '';
              return (
                <div
                  key={part.id}
                  className={`analyze-scan-pin-anchor ${alignCls}`}
                  style={{
                    left: `${(Math.min(0.92, Math.max(0.08, px)) * 100).toFixed(1)}%`,
                    top: `${(Math.min(0.88, Math.max(0.08, py)) * 100).toFixed(1)}%`,
                  }}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.84 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.24, delay: i * 0.07, ease: EASE_SNAPPY }}
                    className={`analyze-scan-pin is-${part.evidence}`}
                  >
                    <span className={`tutor-ev-dot is-${part.evidence}`} />
                    {part.code && <span className="tutor-mono">{part.code}</span>}
                    <span>{part.name}</span>
                  </motion.div>
                </div>
              );
            })}
          </AnimatePresence>
        </div>
      </section>

      {/* Right floating studio sheet: single-source timed step stream + stacked 1-tap room check */}
      <aside className="tutor-pane" aria-label={T.analyzingLabel}>
        <div className="tutor-head">
          <div className="tutor-title-block">
            <h1 className="tutor-title">{session.title}</h1>
            {session.venue && <p className="tutor-subtitle">{session.venue}</p>}
          </div>
        </div>

        <div className="tutor-scroll analyze-steps-scroll">
          <div className="analyze-steps">
            {session.stages.map((st, idx) => {
              const isLast = idx === session.stages.length - 1;
              const done = !isLast || st.key === 'complete' || isWaitingForUser;
              return (
                <motion.div
                  key={`${st.step}-${st.key}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: EASE_SNAPPY }}
                  className={`analyze-step ${done ? 'is-done' : 'is-active'}`}
                >
                  <span className={`analyze-step-mark ${done ? 'is-done' : ''}`}>
                    {done ? <Icon name="check" /> : <span className="analyze-step-dot" />}
                  </span>
                  <div className="analyze-step-copy">
                    <div className="analyze-step-head">
                      <span className="analyze-step-label">{st.label}</span>
                      {isLast && (
                        <span className="tutor-mono analyze-elapsed">
                          {T.analyzingElapsed(elapsedStr)}
                        </span>
                      )}
                    </div>
                    {st.detail && <p className="analyze-step-detail">{st.detail}</p>}
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Stacked 1-tap room verification card (replaces duplicated layer chips) */}
          {earlyQuestion && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_SNAPPY }}
              className="analyze-check-card"
            >
              <span className="analyze-kicker">{T.analyzingQuestionTitle}</span>
              <p className="analyze-check-q">{earlyQuestion.question}</p>
              <div className="analyze-check-stack">
                {primaryOpts.map(opt => {
                  const chosen = session.earlyAnswers[earlyQuestion.id] === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`analyze-check-opt-row ${chosen ? 'is-active' : ''}`}
                      onClick={() => onAnswerEarly(earlyQuestion.id, opt)}
                    >
                      <span>{opt}</span>
                      <Icon name={chosen ? 'check' : 'arrow-right'} />
                    </button>
                  );
                })}
              </div>
              {fallbackOpt && (
                <button
                  type="button"
                  className={`analyze-check-skip ${session.earlyAnswers[earlyQuestion.id] === fallbackOpt ? 'is-active' : ''}`}
                  onClick={() => onAnswerEarly(earlyQuestion.id, fallbackOpt)}
                >
                  {T.analyzingSkipPhoto}
                </button>
              )}
            </motion.div>
          )}
        </div>

        {/* Quiet composer footer with Claude-style Stop square (zero duplicated step label) */}
        <div className="tutor-composer-wrap">
          <div className="tutor-composer is-busy">
            <div className="tutor-composer-row">
              <span className="analyze-composer-status">
                {isWaitingForUser ? T.analyzingWaiting : T.analyzingLabel}
              </span>
              <button
                type="button"
                className="tutor-composer-stop"
                aria-label={T.stopAria}
                onClick={onStop}
              >
                <span className="tutor-stop-square" />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
