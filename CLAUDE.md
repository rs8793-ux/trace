# CLAUDE.md — Engineering & Design Contract for Trace

Read this file completely before editing any code in this repository. Inspect the 6 reference screenshots in `docs/screenshots/` to see the exact visual standard you must preserve.

---

## 1. Product Identity & Current Scope

**Trace** is an interactive workbench for studying, physically verifying, and reproducing **Interactive Art Installations** (art/interaction design students and gallery visitors).

### Core Design Thesis (Locked After 2026-12-09 Review)
1. **Interactive Installations Only**: Oil painting (`vangogh-straw-hat`) has been intentionally removed. Do not reintroduce painting modes, filters, or sample works unless the user explicitly asks.
2. **Post-Teardown Learning Is the Core Product**: The center of gravity is the interactive workspace:
   - **Left Stage**: Seamless `Photo` / `Exploded` (calibrated 2D architectural cutaway) / `3D` (360° interactive Three.js cutaway built from modular sculpted Tripo 3D `.glb` assets).
   - **Right Floating Studio Tutor (`GuidedTutorPanel`)**: Built-in teaching agent serving two jobs:
     - **`Understand`**: 4 choreographed lesson beats that directly manipulate the left 3D/2D stage (e.g., unplugging `B1` depth camera kills particle feed + IR cone; MoMA `0.7 m` shadow check overturns the ceiling projector hypothesis into a 6×6 LED wall + 2U GPU server).
     - **`Build`**: Hardware-aware reproduction guide (`MacBook webcam $0` / `iPhone LiDAR $0` / `Depth camera $150`) with a live cursor-interactive mini preview canvas (`LiveBuildPreview.tsx`), checkable milestones, and copyable starter code.
     - **Contextual Composer**: Floating white composer anchored at the bottom of the tutor sheet; automatically tracks the currently selected stage component (`@B1` chip + quick actions + dynamic placeholder).
3. **Falsifiable Evidence System**: Every component carries one of three epistemic states, synchronized across 3D pins, 2D leader lines, tutor chips, and stage receipts:
   - `observed` — solid ink dot (`#171717`), directly visible in the room.
   - `inferred` — hollow amber ring (`#A35200` light / `#FFB224` dark), testable hypothesis.
   - `user_provided` — solid green dot (`#107D32` light / `#45D483` dark), verified in the room.
4. **Live In-Workbench `Analyze installation` Flow**: Uploading a photo or picking one of 3 installation samples transitions directly into `AnalyzeStage` (optical scan beam + calibrated spatial markers + single-source timed step stream + paused 1-tap room check + Claude-style `Stop` button) and lands directly in the new installation's 3D cutaway.

---

## 2. Commands & Runtime Architecture

- **Stack**: React 19 + TypeScript 7 (`strict: true`) + Vite 8 + Three.js (`OrbitControls`, `RoomEnvironment`, `GLTFLoader`) + `motion/react` + `@base-ui/react`.
- **Server (`server/index.mjs`)**: Zero external npm dependencies; runs on Node 18+.
  - On **Node 22.5+**: uses built-in `node:sqlite` (`data/trace.db`).
  - On **Node 18–21** (or `TRACE_FORCE_JSON_STORE=1`): automatically falls back to `data/trace-store.json` with identical CRUD persistence.
  - Serves `/api/*`, `/media/*`, `/models/*`, `/uploads/*`, `/smooth-corners.js`, and built `dist/`.
- **Commands**:
  - `npm start` / `node server/index.mjs` — run standalone server on `http://127.0.0.1:4310/` (serves pre-built `dist/`).
  - `npm install` — install frontend build/dev dependencies (only needed when editing `src/`).
  - `npm run server` + `npm run dev` — two-terminal dev mode (Vite on `5173` proxies `/api` and `/uploads` to `4310`).
  - `npm run build` — runs `tsc --noEmit && vite build` into `dist/`.
  - `npm run preview` — preview built static `dist/` (uses `src/api.ts` automatic client-side fallback when no backend server is running — identical to how Vercel / Cloudflare Pages serves it).

---

## 3. Codebase Map

### Frontend (`src/`)
- `src/App.tsx`: Top-level router (Installations Archive, Active Workspace, Live `AnalyzeStage`), unified stage state (`stageMode`, `explode3D`, `preset`, `isolate3D`, `activePartId`, `labByWork`), Tutor-driven `StagePatch` choreography + `Undo` receipts, and `Analyze installation` pause-for-room-check gate.
- `src/copy.ts`: **Single source of truth for all UI copy**. Add or edit user-facing labels here rather than hardcoding strings in JSX.
- `src/types.ts`: Data contracts (`WorkRecord`, `WorkPart`, `EvidenceKind`, `PartVerdict`, `StreamStageEvent`, `StageMode`).
- `src/api.ts`: REST + SSE client for `/api/*` with full seamless in-memory fallback when deployed statically (Vercel / Cloudflare Pages / GitHub Pages).
- `src/components/Exploded3DStage.tsx`: Three.js WebGL 3D cutaway stage. Loads modular Tripo 3D `.glb` assets via `tripoLoader.ts`, handles smooth explode interpolation, camera presets (`iso` / `side` / `front` / `top`), isolation dimming, live particle/fluid/scrim canvas textures, MoMA live projector ↔ 6×6 LED wall + 2U GPU server rebuild, and desktop/mobile anti-collision 3D pin projection.
- `src/components/tripoLoader.ts`: Cached `GLTFLoader` utility normalizing bounding-box scale, shadows, and instanced LED wall arrays (`instantiateTripoAsset`, `instantiateTripoLedWall`).
- `src/components/ExplodedPlateStage.tsx`: 2D `Photo` and calibrated `Exploded` architectural plate renderer with synchronized SVG leader lines, evidence color grammar, `Reveal` scrubbing, `1.5×` zoom, and `Edit anchors` drag calibration.
- `src/components/GuidedTutorPanel.tsx`: Right-hand floating studio sheet (`Understand` 4-beat lesson cards, `Build` gear picker + `LiveBuildPreview` + checkable steps + collapsible starter code, and MagicPath/Claude-style floating composer with nested `@Part` chip).
- `src/components/AnalyzeModal.tsx`: Borderless upload / 3-sample installation capture sheet.
- `src/components/AnalyzeStage.tsx`: Live in-workbench SSE optical scan view (single-source right step stream with inline timer, calibrated photo pins, paused stacked room-check card, `Stop` button).
- `src/tutor/tutorCurriculum.ts`: Per-installation 4-beat curricula, hardware build guides (with starter code snippets), and contextual bilingual Q&A responder (`answerTutorPrompt`).
- `src/tutor/LiveBuildPreview.tsx`: Cursor-responsive HTML5 Canvas simulator (`optical`, `depth`, `fluid`, `scrim`).
- `src/lab/labModel.ts` & `src/lab/PlateLiveOverlay.tsx`: Physical simulation state (`visitorAction`, `particleRoute`, `visitorDistanceM`, `ambientLight`, `meshOpacity`, `bypassedParts`) and 2D plate live overlays.
- `src/ui/`: Reusable accessible primitives built on `@base-ui/react` + `motion/react` (`Button.tsx`, `Segmented.tsx`, `AlertDialog.tsx`, `NavRail.tsx`, `Icon.tsx`, `icons.ts`, `motion.ts`).
- `src/styles/`:
  - `base.css`: Vercel Geist Light Mode semantic tokens & focus rules.
  - `primitives.css`: Shared primitive styles (concentric radii, contrast-locked danger variants).
  - `stage.css`: 2D plate, 3D pins, mobile caption, slider styles.
  - `app.css`: Topbar, archive grid, floating studio tutor sheet, analyze stage, responsive mobile (`≤ 860px`).
- `src/workbench/Workbench.tsx`: Standalone primitive sandbox at `/?workbench=1`.

### Backend, Data & Assets
- `server/index.mjs`: Node HTTP + SSE + dual SQLite/JSON persistence server. Key routes:
  - `GET /api/state` — returns `{ works, trashed, libraries }`.
  - `POST /api/analyze/stream` — 5-stage SSE analysis stream creating a new persisted installation.
  - `POST /api/works/:id/verdict` — confirms, refutes, or reopens an inferred hardware hypothesis (triggers MoMA 2D plate + anchor + 3D model swap).
  - `POST /api/works/:id/answers` — records room-check observation answers.
  - `PATCH /api/works/:id/anchors` & `POST /api/works/:id/anchors/reset` — persists calibrated 2D pin positions.
  - `PATCH /api/works/:id/favorite`, `DELETE /api/works/:id`, `POST /api/works/:id/restore`.
- `data/seed-works.json`: The 3 pre-calibrated interactive installations.
- `data/libraries/`: Local rule & knowledge libraries (`sensor-profiles.json`, `component-profiles.json`, `technique-profiles.json`, `knowledge-seed.json`).
- `public/models/`: 7 sculpted Tripo 3D PBR `.glb` assets (`visitor-wave.glb`, `visitor-moma.glb`, `depth-camera.glb`, `controller-pcb.glb`, `led-cabinet-tile.glb`, `gpu-media-server.glb`, `ceiling-projector.glb`).
- `public/media/`: Installation photos and transparent RGBA 2D architectural plates (including `work-moma-led-plate.png` for MoMA's verified LED state).
- `public/smooth-corners.js`: Apple G2 continuous-curvature squircle helper loaded in `index.html`.

---

## 4. Visual & Interaction Design System (Strict Guardrails)

### Vercel Geist Light Mode Palette (`src/styles/base.css`)
- **Surfaces**:
  - `--bg` / `--canvas`: `#FAFAFA` (`--ds-background-200`, also matched by Three.js `scene.background = 0xfafafa`)
  - `--raised` / `--float`: `#FFFFFF` (`--ds-background-100`, floating tutor sheet, archive cards, composer)
  - `--surface-subtle`: `#F5F5F5` (active lesson card, room check card, form inputs)
  - `--side`: `#F2F2F2` (`--ds-gray-100`), `--surface-chip`: `#EBEBEB` (`--ds-gray-200`)
- **Ink & Hairlines**:
  - `--text` / `--btn-primary-bg`: `#171717` (`--ds-gray-1000`)
  - `--muted`: `#525252`, `--faint`: `#666666` (all pass WCAG AA ≥ 4.5:1 on `#FFFFFF`, `#FAFAFA`, and `#F5F5F5`)
  - Hairlines & shadows: pure neutral `rgba(0, 0, 0, 0.06–0.14)` — zero warm sepia tints.
- **Semantic Accents**:
  - Active interactive accent: Geist Blue `#0070F3` (`--accent`), text `#005CC5` (`--accent-text`), on-dark `#52A8FF`
  - Inferred hypothesis: Geist Amber `#A35200` (`--ochre`), on-dark `#FFB224`, saved star `#F5A623` (`--star`)
  - Verified hardware: Geist Green `#107D32` (`--jade`), on-dark `#45D483`
  - Destructive: Geist Red `#CB2A2F` (`--danger`), solid `#D93036` with `#FFFFFF` text

### Non-Negotiable UI & Motion Rules
1. **Keep Exactly One Top-Level View Switcher**: Only `Photo · Exploded · 3D` in the topbar. Never reintroduce stacked tab bars or cockpit toolbars below the canvas.
2. **No 1px Border Webs / No AI-Slop Styling**: Use tonal elevation (`#FAFAFA` → `#FFFFFF` → `#F5F5F5`) and hairline `box-shadow` rings. Never add purple/neon gradients, emoji badges, left-accent `HOW TO TELL` boxes, or decorative glowing borders.
3. **Concentric Radii**: Keep nested radii mathematically concentric (`R_out = R_in + padding`):
   - `.tutor-pane` (`24px`) → `.tutor-composer-wrap` (`10px` inset) → `.tutor-composer` (`14px`) → `6px` padding → send button (`8px`) / context chip (`6px`).
   - `.archive-card` (`20px`) → `10px` padding → `.archive-media` (`10px`).
4. **Clean Focus Rings**: Inner inputs inside composite shells (`input.is-bare`) MUST NOT show separate inner focus boxes; the outer composite shell owns `:focus-within` with crisp neutral dark hairline (`--shadow-composer-focus`).
5. **Motion Hygiene**: Never add `transition: transform` or `transition: all` on global `button` or any `motion.*` element (it fights Framer/Motion springs). Keep active button weight honest: once a lesson step action is completed, demote the revert/reopen action to secondary ghost and promote `Next →` to solid `#171717` primary.
6. **Single-Source Status & Mobile Craft**: In `AnalyzeStage`, never repeat progress labels across multiple places. On `≤ 860px` mobile, keep `overflow-x: clip` (0px horizontal overflow), render compact staggered 3D code pills + single top-left caption pill, and keep the clear `<` back button in the topbar.
7. **Centralize Copy & Icons**: Put UI strings in `src/copy.ts` and use `<Icon name="..." />` from `src/ui/icons.ts` (avoid hand-coding random mismatched SVGs).

---

## 5. Exact Blueprints for Common Next Features

### A. Wire a Real Vision LLM into `Analyze installation`
Currently, `POST /api/analyze/stream` in `server/index.mjs` classifies uploaded photos locally using rule libraries (`data/libraries/`) and maps them to one of the 3 installation templates + Tripo 3D assemblies.
To upgrade to real cloud vision inference (Claude Vision / Gemini Vision / OpenAI):
1. Keep the exact 5-stage SSE contract emitted by `POST /api/analyze/stream` (`capture`, `catalog`, `evidence`, `hypotheses`, `complete`), because `AnalyzeStage.tsx` and `App.tsx` subscribe directly to those events.
2. Replace `classifyUploadedWork(body)` with an async vision API call reading `process.env.ANTHROPIC_API_KEY` or `process.env.GEMINI_API_KEY` (stored in `.env`, never hardcoded in frontend!).
3. Request structured JSON matching `WorkRecord` (`summary`, `parts[]` with `code`, `name`, `evidence: 'observed' | 'inferred'`, photo-space `scanX/scanY`, `roomCheck`, `questions[0]` for 1-tap room verification, and `model3dId: 'particle-mirror' | 'moma-unsupervised' | 'mesh-projection'`).
4. Preserve local rule-library fallback whenever no API key is set so the app always remains runnable offline.

### B. Wire a Real LLM into the Right-Hand Tutor Composer
Currently, `GuidedTutorPanel.tsx` calls deterministic `answerTutorPrompt(work, q, contextPart, momaOverturned)` in `src/tutor/tutorCurriculum.ts`.
To upgrade to a real conversational tutor while preserving stage control:
1. Add `POST /api/works/:id/ask` in `server/index.mjs` accepting `{ question, activePartId, momaOverturned }`.
2. Return `{ text: string, stage?: StagePatch, switchToBuild?: boolean, gearOverride?: string }`.
3. Call it from `askTutor()` in `GuidedTutorPanel.tsx` with graceful fallback to local `answerTutorPrompt(...)` when offline or unconfigured. Because the response returns `StagePatch`, the AI tutor continues physically driving the 3D cutaway with automatic `Undo` receipts.

### C. Add a New Installation & Modular Tripo 3D Model
1. Generate clean single-component `.glb` units via Tripo 3D API (like Lego blocks: frame, sensor, compute box, figure — never one fused noisy scene) and place them in `public/models/`.
2. Add the new work entry to `data/seed-works.json` with a new `model3dId`.
3. Add a builder branch in `src/components/Exploded3DStage.tsx` using `instantiateTripoAsset(...)`, matching each layer's `partId` to `seed-works.json`.
4. Add its 4-beat lesson + gear build guide in `src/tutor/tutorCurriculum.ts`.

---

## 6. Verification Checklist Before Finishing Any Edit

1. Run `npm run build` (`tsc --noEmit && vite build`) and confirm 0 TypeScript errors and 0 bundle errors.
2. Test live in browser at `http://127.0.0.1:4310/` across both Desktop (`1440×900`) and Mobile (`390×844`, assert `document.documentElement.scrollWidth <= window.innerWidth`).
3. Verify: Archive loads 3 installations, Particle Mirror `Unplug B1` updates 3D feed + IR cone, MoMA shadow test swaps 3D & 2D to LED wall, `Analyze installation` pauses cleanly at room check and lands in 3D, and browser console has 0 errors.
4. Keep `data/trace.db`, `data/trace-store.json`, `.env`, and `public/uploads/*` out of git commits.
