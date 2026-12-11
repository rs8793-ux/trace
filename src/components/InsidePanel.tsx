import { useEffect, useRef, useState } from 'react';
import { withBase } from '../base';
import { COPY } from '../copy';
import type { Teardown, TeardownMake, WorkPart } from '../types';
import { Icon } from '../ui/Icon';

const I = COPY.inside;
const MAKE_ORDER: TeardownMake[] = ['3D print', 'Buy', 'Cut or bend', 'Reuse'];

export type PieceKind = 'motor' | 'sensor' | 'controller' | 'power' | 'bearing' | 'belt' | 'tool' | 'structure';
/** What kind of part a piece is, from its name and the product named for it. */
function pieceKind(p: { name: string; libraryRef?: { name?: string } | null }): PieceKind {
  const name = p.name.toLowerCase();
  const all = `${name} ${(p.libraryRef?.name || '').toLowerCase()}`;
  if (/sensor|switch|encoder|camera|lidar|leap|tracker/.test(name)) return 'sensor';
  if (/drive|motor|stepper|servo|actuator/.test(name) || /\bnema\b|stepper|servo motor/.test(all)) return 'motor';
  if (/controller|board|driver|computer|arduino|esp32/.test(name)) return 'controller';
  if (/power|supply|battery/.test(name)) return 'power';
  if (/bearing/.test(name)) return 'bearing';
  if (/belt|pulley/.test(name)) return 'belt';
  if (/bow|clamp|gripper|tool|brush|pen/.test(name)) return 'tool';
  return 'structure';
}

/**
 * Right-hand sheet shown while one component is taken apart on the stage: the pieces in
 * assembly order, each with how a student would get it (3D print or buy) and why it is there.
 * Selection is shared with the drawing's labels.
 */
export function InsidePanel({
  part,
  teardown,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
  onBack,
  onRetry,
  in3D,
  can3D,
  onBuild3D,
  onShow3D,
  startTab = 'understand',
  openedAt,
}: {
  /** The tab it opens on (the main Build's full route opens straight on Build). */
  startTab?: 'understand' | 'build';
  /** Changes each time it is opened, so opening it again returns to startTab. */
  openedAt?: number;
  part: WorkPart;
  teardown?: Teardown;
  /** The stage is showing the pieces in 3D. */
  in3D: boolean;
  /** The work has a 3D view at all. */
  can3D: boolean;
  onBuild3D: () => void;
  /** Show the teardown in 3D as the reference design's CAD or as the built pieces. */
  onShow3D: (view: 'cad' | 'pieces') => void;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onBack: () => void;
  onRetry: () => void;
}) {
  const pieces = teardown?.parts || [];
  // Understand: what each piece is and does. Build: how to make it (the plan, print files, what to buy).
  const [tabId, setTabId] = useState<'understand' | 'build'>(startTab);
  useEffect(() => setTabId(startTab), [part.id, startTab, openedAt]);
  const failed = teardown?.status === 'failed';
  const rowRefs = useRef(new Map<string, HTMLLIElement>());

  // A label picked on the drawing brings its row into view.
  useEffect(() => {
    if (selectedId) rowRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  // Building the pieces in 3D: one line of status, one action
  const models = teardown?.models || {};
  const states = pieces.map(p => models[p.id]?.status);
  const ready3D = states.filter(st => st === 'ready').length;
  const drawing3D = states.filter(st => st === 'queued' || st === 'drawing').length;
  const failed3D = states.filter(st => st === 'failed').length;
  const busy3D = states.some(st => st === 'queued' || st === 'drawing' || st === 'running');
  const started3D = states.some(Boolean);
  const cad = teardown?.status === 'ready' ? teardown.cad : undefined;
  const offCad = cad ? pieces.filter(p => !cad.pieces[p.id]).map(p => p.name) : [];
  const printGroups = cad?.print?.groups || [];
  const printFor = (pieceId: string) => {
    const cadId = cad?.pieces[pieceId];
    return cadId ? printGroups.find(g => g.cad.includes(cadId)) : undefined;
  };
  const mb = (bytes: number) => (bytes / 1e6).toFixed(1);
  // The drivetrain parts of the published arm that sit inside a piece's housing (belts, bearings, motors)
  const mechanicsFor = (pieceId: string) => {
    const cadId = cad?.pieces[pieceId];
    if (!cadId || !cad?.mechanics) return [];
    const seen = new Set<string>();
    return cad.mechanics.items
      .filter(m => m.host === cadId && !/stator|shaft|output/i.test(m.name))
      .map(m => m.name)
      .filter(n => (seen.has(n) ? false : (seen.add(n), true)));
  };
  // 3D is the user's choice: the reference design's own model (free) or this work's look (built piece by piece).
  const show3DSection = can3D && teardown?.status === 'ready' && pieces.length > 0;
  const view3d = teardown?.view3d;

  const counts = MAKE_ORDER.map(k => [k, pieces.filter(p => p.make === k).length] as [string, number]).filter(
    ([, n]) => n > 0,
  );
  const build = teardown?.status === 'ready' ? teardown.build : undefined;
  const checks = teardown?.status === 'ready' ? teardown.checks || [] : [];

  return (
    <aside className="tutor-pane inside-pane" aria-label={I.panelAria}>
      <div className="tutor-head">
        <button type="button" className="inside-back" onClick={onBack}>
          <Icon name="back" className="sm" />
          <span>{I.back}</span>
        </button>
        <div className="tutor-title-block">
          <h1 className="tutor-title">{teardown?.title || I.lookInside(part.code)}</h1>
          <p className="tutor-subtitle">
            {part.code} {part.name}
            {pieces.length > 0 ? ` · ${I.piecesCount(pieces.length)}` : ''}
          </p>
        </div>
        <div className="tutor-intent" role="tablist" aria-label={I.tabsAria}>
          {(
            [
              { id: 'understand', label: I.tabUnderstand },
              { id: 'build', label: I.tabBuild },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === tabId}
              className={`tutor-intent-btn ${tab.id === tabId ? 'is-active' : ''}`}
              onClick={() => setTabId(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.id === tabId && <span className="tutor-intent-bar" />}
            </button>
          ))}
        </div>
      </div>

      <div className="tutor-scroll inside-scroll">
        {failed && (
          <div className="inside-failed" role="alert">
            <p>{teardown?.error || I.failed}</p>
            <button type="button" className="inside-retry" onClick={onRetry}>
              <Icon name="refresh" className="sm" />
              <span>{I.retry}</span>
            </button>
          </div>
        )}

        {!failed && pieces.length === 0 && (
          <ol className="inside-list" aria-busy="true" aria-label={I.listing}>
            {[0, 1, 2, 3, 4].map(i => (
              <li key={i} className="inside-row is-skeleton">
                <span className="inside-skel" style={{ width: `${62 - i * 7}%` }} />
              </li>
            ))}
          </ol>
        )}

        {tabId === 'understand' ? (
          <>
            {teardown?.summary && <p className="inside-summary">{teardown.summary}</p>}
            {pieces.length > 0 && (
              <>
                <h2 className="inside-section-label">{I.foundTitle}</h2>
                <ol className="inside-list">
                  {pieces.map(p => {
                    const open = selectedId === p.id;
                    const kind = pieceKind(p);
                    const inside = mechanicsFor(p.id);
                    return (
                      <li
                        key={p.id}
                        ref={el => {
                          if (el) rowRefs.current.set(p.id, el);
                          else rowRefs.current.delete(p.id);
                        }}
                        className={`inside-row${open ? ' is-open' : ''}${hoveredId === p.id ? ' is-hover' : ''}`}
                      >
                        <button
                          type="button"
                          className="inside-row-head"
                          aria-expanded={open}
                          onClick={() => onSelect(open ? null : p.id)}
                          onMouseEnter={() => onHover(p.id)}
                          onMouseLeave={() => onHover(null)}
                        >
                          <span className={`inside-ev is-${p.evidence}`} aria-hidden="true" />
                          <span className="tutor-mono inside-code">{p.code}</span>
                          <span className="inside-name">
                            {p.name}
                            {p.qty && p.qty > 1 ? <span className="tutor-mono inside-qty">{I.qty(p.qty)}</span> : null}
                          </span>
                          <span className="inside-kind">{I.kinds[kind]}</span>
                        </button>
                        {open && (
                          <div className="inside-row-body">
                            <dl className="inside-facts">
                              {p.libraryRef?.name && (
                                <div>
                                  <dt>{I.whatItIs}</dt>
                                  <dd>{p.libraryRef.name}</dd>
                                </div>
                              )}
                              <div>
                                <dt>{I.whatItDoes}</dt>
                                <dd>{p.role}</dd>
                              </div>
                              {inside.length > 0 && (
                                <div>
                                  <dt>{I.insideIt}</dt>
                                  <dd>{inside.join(' · ')}</dd>
                                </div>
                              )}
                              {p.real && (
                                <div>
                                  <dt>{I.realLabel}</dt>
                                  <dd>{p.real}</dd>
                                </div>
                              )}
                              {p.detail && (
                                <div>
                                  <dt>{I.whyLabel}</dt>
                                  <dd>{p.detail}</dd>
                                </div>
                              )}
                            </dl>
                            <p className={`inside-ev-label is-${p.evidence}`}>
                              <span className={`inside-ev is-${p.evidence}`} aria-hidden="true" />
                              {p.evidence === 'observed' ? I.seen : I.likely}
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <button type="button" className="inside-to-build" onClick={() => setTabId('build')}>
                  <span>{I.toBuild}</span>
                  <Icon name="arrow-right" className="sm" />
                </button>
              </>
            )}
          </>
        ) : (
          <>
        {show3DSection && (
          <div className="inside-3d inside-3d-choose">
            <p className="inside-3d-status">{I.choose3DTitle}</p>
            {!started3D && view3d !== 'cad' && <p className="inside-3d-hint">{I.choose3DBody}</p>}
            {cad && (
              <div className="inside-3d-option">
                <p className="inside-3d-option-title">{I.cad3DTitle(cad.name)}</p>
                <p className="inside-3d-hint">{I.cad3DBody(cad.name)}</p>
                {offCad.length > 0 && <p className="inside-3d-hint">{I.cadMissing(offCad)}</p>}
                {in3D && view3d === 'cad' ? (
                  <p className="inside-3d-hint is-on">{I.showing3D}</p>
                ) : (
                  <button type="button" className="inside-3d-btn" onClick={() => onShow3D('cad')}>
                    <span>{I.cad3DGo(cad.name)}</span>
                    <Icon name="arrow-right" className="sm" />
                  </button>
                )}
              </div>
            )}
            <div className="inside-3d-option">
              {cad && <p className="inside-3d-option-title">{I.own3DTitle}</p>}
              {!started3D && <p className="inside-3d-hint">{I.own3DBody}</p>}
            {busy3D ? (
              <>
                <p className="inside-3d-status" role="status">
                  {I.build3DStatus(ready3D, pieces.length, drawing3D)}
                </p>
                <span className="inside-3d-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(4, (ready3D / pieces.length) * 100)}%` }} />
                </span>
              </>
            ) : ready3D === pieces.length ? (
              <div className="inside-3d-row">
                <p className="inside-3d-status">{I.built3D(pieces.length)}</p>
                {in3D && view3d !== 'cad' ? (
                  <p className="inside-3d-hint is-on">{I.showing3D}</p>
                ) : (
                  <button type="button" className="inside-3d-btn" onClick={() => onShow3D('pieces')}>
                    <span>{I.open3D}</span>
                    <Icon name="arrow-right" className="sm" />
                  </button>
                )}
              </div>
            ) : (
              <>
                <button type="button" className="inside-3d-btn is-primary" onClick={onBuild3D}>
                  {started3D && failed3D > 0 ? I.build3DRetry(failed3D) : I.build3D}
                </button>
                {!started3D && <p className="inside-3d-hint">{I.build3DHint}</p>}
              </>
            )}
            </div>
          </div>
        )}

        {build?.goal && (
          <section className="inside-build" aria-label={I.buildTitle}>
            <h2 className="inside-build-label">{I.buildTitle}</h2>
            <p className="inside-build-goal">{build.goal}</p>
            <dl className="inside-facts">
              {build.basedOn && (
                <div>
                  <dt>{I.basedOn}</dt>
                  <dd>
                    {build.basedOnUrl ? (
                      <a href={build.basedOnUrl} target="_blank" rel="noreferrer">
                        {build.basedOn}
                      </a>
                    ) : (
                      build.basedOn
                    )}
                  </dd>
                </div>
              )}
              {build.needs && (
                <div>
                  <dt>{I.needs}</dt>
                  <dd>{build.needs}</dd>
                </div>
              )}
              {build.total && (
                <div>
                  <dt>{I.total}</dt>
                  <dd>{build.total}</dd>
                </div>
              )}
            </dl>
            {checks.length > 0 && (
              <>
                <h2 className="inside-build-label is-checks">{I.checksTitle}</h2>
                <ul className="inside-checks">
                  {checks.map(c => (
                    <li key={c.text} className={c.ok ? 'is-ok' : 'is-attention'}>
                      {c.ok ? (
                        <Icon name="check" className="sm" />
                      ) : (
                        <span className="inside-ev is-inferred" aria-hidden="true" />
                      )}
                      <span className="sr-only">{c.ok ? I.checkPass : I.checkAttention}: </span>
                      <span>{c.text}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {cad && (
          <div className="inside-3d inside-cad">
            <p className="inside-3d-status">{I.cadTitle(cad.name)}</p>
            <p className="inside-3d-hint">{I.cadBody(cad.name)}</p>
            {cad.note && <p className="inside-3d-hint">{cad.note}</p>}
            {offCad.length > 0 && <p className="inside-3d-hint">{I.cadMissing(offCad)}</p>}
            <p className="inside-3d-hint">
              {cad.credit}{' '}
              <a href={cad.source} target="_blank" rel="noreferrer">
                {I.cadSource}
              </a>
            </p>
            {printGroups.length > 0 && (
              <div className="inside-print">
                <p className="inside-3d-status">{I.printTitle}</p>
                <p className="inside-3d-hint">{I.printBody}</p>
                <ul className="inside-print-list">
                  {printGroups.map(g => (
                    <li key={g.id}>
                      <span>{I.printGroup(g.name, g.parts.length, mb(g.bytes))}</span>
                      <a className="inside-print-btn" href={withBase(g.url)} download>
                        <Icon name="download" className="sm" />
                        <span>{I.printDownload}</span>
                      </a>
                    </li>
                  ))}
                  <li>
                    <span>
                      {I.printWhole} <span className="inside-print-sub">{I.printWholeHint}</span>
                    </span>
                    <a className="inside-print-btn" href={withBase(cad.glbUrl)} download={`${cad.design}.glb`}>
                      <Icon name="download" className="sm" />
                      <span>GLB</span>
                    </a>
                  </li>
                </ul>
                <p className="inside-3d-hint">{I.printOpen}</p>
                {cad.print && (
                  <p className="inside-3d-hint">
                    <a href={cad.print.licenseUrl} target="_blank" rel="noreferrer">
                      {I.printLicense(cad.print.license)}
                    </a>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {pieces.length > 0 && (
          <>
            <p className="inside-tally">{I.tally(counts)}</p>
            <ol className="inside-list">
              {pieces.map(p => {
                const open = selectedId === p.id;
                const cost = p.libraryRef?.cost;
                return (
                  <li
                    key={p.id}
                    className={`inside-row${open ? ' is-open' : ''}${hoveredId === p.id ? ' is-hover' : ''}`}
                  >
                    <button
                      type="button"
                      className="inside-row-head"
                      aria-expanded={open}
                      onClick={() => onSelect(open ? null : p.id)}
                      onMouseEnter={() => onHover(p.id)}
                      onMouseLeave={() => onHover(null)}
                    >
                      <span className={`inside-ev is-${p.evidence}`} aria-hidden="true" />
                      <span className="tutor-mono inside-code">{p.code}</span>
                      <span className="inside-name">
                        {p.name}
                        {p.qty && p.qty > 1 ? <span className="tutor-mono inside-qty">{I.qty(p.qty)}</span> : null}
                      </span>
                      <span className={`inside-make${p.make === '3D print' ? ' is-print' : ''}`}>{p.make}</span>
                    </button>
                    {open && (
                      <div className="inside-row-body">
                        <dl className="inside-facts">
                          {p.libraryRef?.name && (
                            <div>
                              <dt>{I.getIt}</dt>
                              <dd>
                                {p.libraryRef.name}
                                {cost ? ` · ${cost}` : ''}
                              </dd>
                            </div>
                          )}
                          {printFor(p.id) && (
                            <div>
                              <dt>{I.printLabel}</dt>
                              <dd>
                                <a href={withBase(printFor(p.id)!.url)} download>
                                  {I.printGroup(printFor(p.id)!.name, printFor(p.id)!.parts.length, mb(printFor(p.id)!.bytes))}
                                </a>
                              </dd>
                            </div>
                          )}
                          {p.fit && (
                            <div>
                              <dt>{I.fitLabel}</dt>
                              <dd>{p.fit}</dd>
                            </div>
                          )}
                          {p.test && (
                            <div>
                              <dt>{I.testLabel}</dt>
                              <dd>{p.test}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="inside-note">{I.note}</p>
          </>
        )}
          </>
        )}
      </div>
    </aside>
  );
}
