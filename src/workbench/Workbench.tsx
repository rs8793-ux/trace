import { MotionConfig } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import { ConfirmDialog } from '../ui/AlertDialog';
import { Button, DangerConfirmButton } from '../ui/Button';
import { NavGroup, NavItem, NavRail, NavTreeBranch } from '../ui/NavRail';
import { Segmented } from '../ui/Segmented';

const C = COPY.workbench;

type WbTheme = 'darkroom' | 'graphite' | 'paper';
type WbSpeed = '1x' | 'slow' | 'reduced';

function parseRgb(str: string): [number, number, number, number] {
  const m = str.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 1];
  const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}

function srgbLum([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function measureContrast(el: HTMLElement | null): string {
  if (!el) return '—';
  const cs = getComputedStyle(el);
  const [fr, fg, fb] = parseRgb(cs.color);
  const [br, bg, bb, ba] = parseRgb(cs.backgroundColor);
  if (ba < 0.5) return '—';
  const l1 = srgbLum([fr, fg, fb]);
  const l2 = srgbLum([br, bg, bb]);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return ratio.toFixed(2);
}

export function Workbench() {
  const [theme, setTheme] = useState<WbTheme>(() => {
    const p = new URLSearchParams(window.location.search).get('theme');
    return p === 'graphite' || p === 'paper' || p === 'darkroom' ? p : 'darkroom';
  });
  const [speed, setSpeed] = useState<WbSpeed>('1x');
  const [navVal, setNavVal] = useState<string>('all');
  const [segVal, setSegVal] = useState<'time' | 'size' | 'star'>('time');
  const [folderOpen, setFolderOpen] = useState(true);
  const [subOpen, setSubOpen] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const [lastAction, setLastAction] = useState<string>(C.lastActionIdle);

  const solidDangerRef = useRef<HTMLButtonElement | null>(null);
  const restoreNeighborRef = useRef<HTMLButtonElement | null>(null);
  const navWrapRef = useRef<HTMLDivElement | null>(null);

  const [contrastRatio, setContrastRatio] = useState('4.82');
  const [neighborDelta, setNeighborDelta] = useState(0);
  const [activeDomCount, setActiveDomCount] = useState(1);
  const neighborBaseX = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.dataset.wbTheme = theme;
    return () => {
      delete document.documentElement.dataset.wbTheme;
    };
  }, [theme]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setContrastRatio(measureContrast(solidDangerRef.current));
      if (navWrapRef.current) {
        setActiveDomCount(navWrapRef.current.querySelectorAll('[data-active]').length);
      }
      if (restoreNeighborRef.current) {
        neighborBaseX.current = restoreNeighborRef.current.getBoundingClientRect().left;
        setNeighborDelta(0);
      }
    }, 60);
    return () => window.clearTimeout(id);
  }, [theme, navVal, folderOpen, subOpen]);

  const checkNeighborShift = () => {
    window.requestAnimationFrame(() => {
      if (restoreNeighborRef.current && neighborBaseX.current !== null) {
        const nowX = restoreNeighborRef.current.getBoundingClientRect().left;
        setNeighborDelta(Math.round(Math.abs(nowX - neighborBaseX.current)));
      }
    });
  };

  const motionTransition =
    speed === 'slow' ? { type: 'spring' as const, stiffness: 55, damping: 15, mass: 0.9 } : undefined;

  return (
    <MotionConfig reducedMotion={speed === 'reduced' ? 'always' : 'user'} transition={motionTransition}>
      <main className="wb-shell" data-wb-theme={theme}>
        <div className="wb-inner">
          <header className="wb-header">
            <h1>{C.title}</h1>
            <Segmented<WbTheme>
              label={C.themeLabel}
              value={theme}
              onChange={setTheme}
              options={[
                ['darkroom', C.themeDarkroom],
                ['graphite', C.themeGraphite],
                ['paper', C.themePaper],
              ]}
            />
            <Segmented<WbSpeed>
              label={C.speedLabel}
              value={speed}
              onChange={setSpeed}
              small
              options={[
                ['1x', C.speed1x],
                ['slow', C.speedSlow],
                ['reduced', C.speedReduced],
              ]}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                window.location.href = import.meta.env.BASE_URL;
              }}
            >
              {C.backToApp}
            </Button>
          </header>

          <div className="wb-grid">
            <section className="wb-card">
              <div className="wb-card-head">
                <h2>{C.secNav}</h2>
                <span className="wb-pill" data-testid="wb-active-count">
                  {C.activeCountReadout(activeDomCount)}
                </span>
              </div>

              <div className="wb-nav-stage" ref={navWrapRef}>
                <NavRail
                  value={navVal}
                  onValueChange={v => {
                    setNavVal(v);
                    setLastAction(C.lastActionTriggered(v));
                  }}
                  ariaLabel={COPY.app.navAria}
                >
                  <NavGroup title={C.navGroupMain}>
                    <NavItem value="all" icon="grid" label={C.navAll} meta={<span className="ui-nav-meta">128</span>} />
                    <NavItem value="fav" icon="heart" label={C.navFavorites} meta={<span className="ui-nav-meta">24</span>} />
                  </NavGroup>

                  <NavGroup title={C.navGroupOrganize}>
                    <NavItem value="inbox" icon="inbox" label={C.navInbox} meta={<span className="ui-nav-meta">9</span>} />
                    <NavItem value="trash" icon="trash" label={C.navTrash} meta={<span className="ui-nav-meta">3</span>} />
                  </NavGroup>

                  <NavGroup title={C.navGroupFolders}>
                    <NavTreeBranch
                      value="folder:design"
                      label={C.demoFolderRoot}
                      meta={<span className="ui-nav-meta">42</span>}
                      expanded={folderOpen}
                      hasChildren
                      expandLabel={C.expandSub}
                      collapseLabel={C.collapseSub}
                      onSelect={() => setNavVal('folder:design')}
                      onToggleExpand={() => setFolderOpen(v => !v)}
                    >
                      <NavTreeBranch
                        value="folder:design/final"
                        label={C.demoFolderSub}
                        meta={<span className="ui-nav-meta">18</span>}
                        depth={1}
                        expanded={subOpen}
                        hasChildren
                        expandLabel={C.expandSub}
                        collapseLabel={C.collapseSub}
                        onSelect={() => setNavVal('folder:design/final')}
                        onToggleExpand={() => setSubOpen(v => !v)}
                      >
                        <NavItem
                          value="folder:design/final/desktop"
                          icon="folder"
                          iconSize="sm"
                          label={C.demoFolderLeaf1}
                          indent={28}
                          meta={<span className="ui-nav-meta">12</span>}
                          className="ui-tree-item"
                        />
                      </NavTreeBranch>
                      <NavItem
                        value="folder:design/mobile"
                        icon="folder"
                        iconSize="sm"
                        label={C.demoFolderLeaf2}
                        indent={14}
                        meta={<span className="ui-nav-meta">24</span>}
                        className="ui-tree-item"
                      />
                    </NavTreeBranch>
                  </NavGroup>
                </NavRail>
              </div>

              <div className="wb-row">
                <Segmented
                  label={C.navGroupFolders}
                  value={segVal}
                  onChange={setSegVal}
                  options={[
                    ['time', C.segSortTime],
                    ['size', C.segSortSize],
                    ['star', C.segSortStar],
                  ]}
                />
              </div>
            </section>

            <div className="wb-stack">
              <section className="wb-card">
                <div className="wb-card-head">
                  <h2>{C.secButtons}</h2>
                  <span className="wb-pill" data-testid="wb-contrast">
                    {C.contrastReadout(contrastRatio)}
                  </span>
                </div>

                <div className="wb-row">
                  <Button variant="primary" icon="check" onClick={() => setLastAction(C.lastActionTriggered(C.btnPrimary))}>
                    {C.btnPrimary}
                  </Button>
                  <Button variant="ghost" icon="refresh" onClick={() => setLastAction(C.lastActionTriggered(C.btnGhost))}>
                    {C.btnGhost}
                  </Button>
                  <Button variant="danger" icon="trash" onClick={() => setLastAction(C.lastActionTriggered(C.btnDangerSoft))}>
                    {C.btnDangerSoft}
                  </Button>
                  <Button
                    ref={solidDangerRef}
                    variant="danger-solid"
                    data-testid="wb-danger-solid"
                    onClick={() => setLastAction(C.lastActionTriggered(C.btnDangerSolid))}
                  >
                    {C.btnDangerSolid}
                  </Button>
                  <Button variant="ghost" disabled>
                    {C.btnDisabled}
                  </Button>
                </div>

                <div className="wb-pair-box" onClickCapture={checkNeighborShift}>
                  <div className="wb-row">
                    <DangerConfirmButton
                      data-testid="wb-inline-confirm"
                      label={C.inlineWipe}
                      confirmLabel={C.inlineWipeConfirm}
                      busyLabel={COPY.dialog.busy}
                      onConfirm={async () => {
                        await new Promise(r => setTimeout(r, 260));
                        setLastAction(C.lastActionTriggered(C.inlineWipe));
                      }}
                    />
                    <Button
                      ref={restoreNeighborRef}
                      variant="ghost"
                      data-testid="wb-neighbor-btn"
                      onClick={() => setLastAction(C.lastActionTriggered(C.inlineRestore))}
                    >
                      {C.inlineRestore}
                    </Button>
                  </div>
                  <span className="wb-pill" data-testid="wb-width-delta">
                    {C.widthDeltaReadout(neighborDelta)}
                  </span>
                </div>
              </section>

              <section className="wb-card">
                <div className="wb-card-head">
                  <h2>{C.secDialog}</h2>
                  <span className="wb-status" data-testid="wb-last-action">
                    {lastAction}
                  </span>
                </div>

                <div className="wb-row">
                  <Button variant="danger" data-testid="wb-open-modal" onClick={() => setModalOpen(true)}>
                    {C.openDangerModal}
                  </Button>
                </div>

                <ConfirmDialog
                  open={modalOpen}
                  onOpenChange={o => {
                    if (!o && !modalBusy) setModalOpen(false);
                  }}
                  title={C.modalTitle}
                  description={C.modalDesc}
                  confirmLabel={C.modalConfirm}
                  danger
                  busy={modalBusy}
                  onConfirm={async () => {
                    setModalBusy(true);
                    await new Promise(r => setTimeout(r, 320));
                    setModalBusy(false);
                    setModalOpen(false);
                    setLastAction(C.lastActionTriggered(C.modalConfirm));
                  }}
                />
              </section>
            </div>
          </div>
        </div>
      </main>
    </MotionConfig>
  );
}
