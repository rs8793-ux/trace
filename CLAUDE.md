# CLAUDE.md — Engineering & Design Contract for Trace

Read this file completely before editing any code in this repository. Inspect the 6 reference screenshots in `docs/screenshots/` to see the exact visual standard you must preserve.

---

## 1. Product Identity & Current Scope

**Trace** is an interactive workbench for studying, physically verifying, and reproducing **Interactive Art Installations** (art/interaction design students and gallery visitors).

### Core Design Thesis (Locked After 2026-12-09 Review)
1. **Installations and Designed Products**: Oil painting (`vangogh-straw-hat`) has been intentionally removed. Do not reintroduce painting modes, filters, or sample works unless the user explicitly asks. Since 2026-12-11 an upload may also be a designed product (a device, lamp, furniture, a tool): the UI calls everything a **work** ("Works", "Analyze a work"), and the analysis prompts read either kind. The 3 samples stay installations.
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
- `src/components/InsidePanel.tsx`: Right-hand sheet for **Look inside** (one component taken apart): pieces in assembly order with `3D print` / `Buy` / `Cut or bend` / `Reuse`, what to buy or print it in, rough cost, and why the piece is there; selection is shared with the drawing's labels.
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
8. **Never Name the Services Behind Trace on Screen**: No UI text (hints, progress, analyze steps, errors, observations, tooltips) mentions OpenAI, Claude, Tripo or a model name. Describe the step itself ("Drawing the exploded view…", "Building in 3D · 3/5 ready") and give timing plainly ("This takes about 8 minutes to generate."). Server errors shown to the user are plain sentences (`SETUP_3D`, `SETUP_INSIDE` in `server/index.mjs`); the real error and any missing key go to the server log. `plainSavedWork` rewords older saved works at startup.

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

### D. A New Installation's Own Report: Upload → Components → Picture → 3D → Exploded View
Uploading your own video or photo (not one of the 3 samples) never reuses a sample's parts. With `ANTHROPIC_API_KEY` set, `POST /api/analyze/stream` runs:
1. **Read** (`readReportWithClaude`, vision, `READ_SCHEMA`): title, summary, timeline steps, hero frame, 4–6 components of *this* piece (visible ones `A#` / likely hidden `B#`, pin + box on the hero frame, room check, image-model description, placement, real `heightM`/`widthM`/`baseHeightM`, `count`), and 2–3 one-tap room questions.
2. **Teach** (`teachReportWithClaude`, `TEACH_SCHEMA`): 2–3 build hypotheses, exactly 4 lessons that drive the 3D stage (lesson 3 unplugs a hidden part), and 3 gear routes with starter code. Stored as `work.curriculum`; `getCurriculumForWork` returns it before any sample curriculum. The two calls are split because one combined schema exceeds the structured-output grammar limit.
3. **Background pipeline** (`runPartsPipeline`, after the work is saved). Since 2026-12-11 (see `docs/workflow.md`) Analyze runs only the drawing and its reading; parts start `idle` and are cut out and built in 3D only after the user clicks "Generate 3D" on the 3D view (`runPartsPipeline(id, { parts: true })` from `/model/sculpt` or `/model/from-plate`). A report opens on Photo the first time and on Exploded after that (`firstModeFor`, localStorage `trace.visitedWorks`). A teardown's drawing always keeps the component's own look (never the reference CAD); its 3D view shows only what the user picked in Look inside → Build (`teardown.view3d`: `cad` = the reference design's model, free; `pieces` = its pieces built from the drawing). New works have `customModel.fromPlate: true`, so the 2D drawing is the blueprint for the 3D view and the steps run in order:
   - OpenAI (`OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`, default `gpt-image-2.5-sunburst`) draws the 2D exploded plate from the hero frame (white ground, multiplied into the stage), and Claude locates each component on it to set the plate anchors.
   - **Reading the drawing** (`readPlateScene`, `SCENE_SCHEMA`): Claude lists every object on the plate — the components plus up to 3 extra structures it draws (a platform, a cabinet; stored as `customModel.parts` with `extra: true`, ids `x1…`) — with its box, what it sits on / in / under once assembled (`on`, `seat`: top · inside · under · floor), where its dashed lines land (`land`), and the scale person's box. Stored as `customModel.scene` (`reading → ready | failed`). Between `top` and `inside` Claude judges by the real room: whatever stands within open walls (a glass enclosure, railing, fence) or in an open case is `inside`, even when its lines stop at the rim. Re-reading a drawing keeps an extra structure that is already built when it is drawn in the same place (box overlap ≥ 0.4), whatever Claude now calls it, so nothing is paid for twice.
   - OpenAI cuts each object out of the plate (`plateCut`: same viewpoint, shading and linework, white ground) → `customModel.parts[].imageUrl` with `fromPlate: true`. If the plate or its reading fails, parts are drawn from the hero frame as before (`partImagePrompt`).
   - Tripo (`TRIPO_API_KEY`, developer-API balance) turns each picture into a GLB: `POST /v3/files` → `POST /v3/generation/image-to-model` (`face_limit: 40000`, 20000 for extras, texture + PBR, and `orientation: 'align_image'` for plate cut-outs so all of one drawing's objects share its viewpoint), 4 tasks at a time → `glbUrl`.
   - Part status: `queued → drawing → running → ready | failed`; plate status: `queued → drawing → locating → ready | failed`. An open page polls every 5 s. The dock's "Build 3D parts" button retries whatever failed.
   - An older work is rebuilt from its drawing with `POST /api/works/:id/model/from-plate` (keeps the photo-based picture and model as `photoImageUrl` / `photoGlbUrl`; the teardown still draws from `photoImageUrl`). Body `{ "parts": ["x2"] }` redoes only those objects; `{ "reread": true }` reads the drawing again and builds only what is new. A server restart resumes a drawing-based work that still has queued parts.
4. `Exploded3DStage.tsx` always shows a work with a `curriculum` as its own parts.
   - With a ready `scene` (`plate-scene` branch) it rebuilds the drawing. Tripo's `align_image` models come back upright, with the turn that faces them like their picture stored as a turn of the GLB's mesh node (`storedTurn`; `uprightTurn`, the smallest-footprint turn, only when there is none). Tripo is not always consistent: it may leave a flat object unturned or turn one a quarter turn from the rest. So the drawing's yaw is the turn most models agree on, counting turns 90° apart as the same (`sharedTurn`); unturned models don't vote. `drawingTilt` then finds the camera tilt whose projected shapes best match their drawn boxes, leaving out models more than 15° off the shared grid. Each model is set square on that grid. Of its four quarter turns (plus Tripo's own turn for an off-grid model Tripo did turn, such as an arm swung on its base), it keeps the one whose outline from the drawing's view best matches its cut-out picture (`pictureSilhouette`) and box; Tripo's choice wins a near tie. `data-drawing-turns` on the stage lists each model's stored turn and the turn used (`*` = off the grid). The scale comes from the drawing's person (1.7 m), each object is sized to its box and placed so it projects exactly where the drawing shows it, and its depth comes from where its dashed lines land on what holds it. The Iso preset is the drawing's own view; at the default Explode (`PLATE_EXPLODE` = 0.76) the view matches the drawing, at 0 every object has slid down its dashed lines into place. Put back together, an object rests on the real surface of the model under it: a ray dropped through that model finds its top, a cabinet's inner floor, or the ground inside open walls. Lines into a container may stop at its rim or reach its floor, and may start at the object's centre or at its front edge (a sand bed behind a single glass wall). Of those depths, the stage keeps the one where the object sits most within the container's footprint and none of the container's walls, at the object's height, run through it (`insideFit`). Dashed alignment lines follow the objects; the stock visitor stands where the drawing's person stands. The view is lit lower than the samples (exposure 0.9) so pale colours such as sand keep their tint, and only objects standing on the floor cast shadows, as the drawing has none.
   - Without a scene (`own-parts` branch) each part uses Claude's real size and copies, and the camera, floor slab and scale figure fit to the assembly. In both, dashed outlines holding OpenAI's picture stand in until Tripo finishes.
- Measured cost of one 5-part installation (2026-12-10): Tripo about $1.30 (about $0.26 a part), OpenAI about $0.15, plus two Claude calls. Rebuilding the robot arm from its drawing (5 parts, `align_image`) took 150 Tripo credits, $0.30 a model, the same as Tripo's listed $0.30 for a textured image-to-model; `align_image` costs nothing extra. (An earlier reading of 600 credits for the cello's 8 models most likely also counted the 12 teardown pieces built just before it.)
- Without `ANTHROPIC_API_KEY`, uploads fall back to the local sample rules. If Claude fails mid-read, the stream sends `key: 'error'` and nothing is saved.
- **Look inside a component** (`POST /api/works/:id/parts/:partId/teardown`, `buildTeardown`): a list students can order from and build, made in two streamed Claude calls on `claude-opus-5-5` at effort `high` (`ANTHROPIC_TEARDOWN_MODEL` overrides the model; `callClaudeJson({ stream: true })`, because Node's fetch drops a plain request whose answer takes over five minutes):
  1. **Draft** (`teardownSystemPrompt`, `TEARDOWN_SCHEMA`): first the build (`build.goal`: the smallest working version, its scale, reach and load, which axes it keeps and why; `basedOn`: a proven open-source design only when it surely exists, and then the pieces follow its published parts, motors, transmissions and electronics, with no number the model is unsure belongs to it, departing only where the installation needs it (usually the tool); `needs`: controller, one driver per motor with its current, power, homing, firmware; `total`). Then 8–12 pieces in assembly order, each with `name`, `role`, `real` (what the real installation's version likely is), `why`, `inside`, `qty`, `make`, `product` (exactly one orderable part with the numbers that matter, never "A or B"), `cost` for that quantity, `fit` (how it attaches to the piece before it, with fastener sizes) and `test` (a quick check once fitted). A joint's motor, reducer and sensor may be grouped into one drive piece, but no moving joint is left without its drive.
  2. **Engineering review** (`teardownReviewPrompt`, `TEARDOWN_REVIEW_SCHEMA`; since 2026-12-11 on `claude-sonnet-5-5` at effort `medium`, `ANTHROPIC_TEARDOWN_REVIEW_MODEL` overrides): checks the draft against the photos for drive, reduction, bearings and homing on every kept joint, torque at full reach (motor × ratio × 0.7 ≥ 2 × worst case), electrics (driver per motor, supply covers everything, firmware named), part numbers that match their stated sizes, fits and an order that can be assembled, and prices that add up. It returns the corrected list as if it were the first version, plus 4–7 `checks` (`{ text, ok }`) with the numbers it used. If the review fails, the draft is kept.
  - **Studio libraries** (`server/studio-library.mjs`): the read call and both teardown calls also get `studioReferenceText(LIBRARIES)`: the 21 sensors, 34 components and processes, the non-painting techniques (read only) and the interaction / product / sculpture references with their "cannot conclude" notes. After the read, `matchStudioEntry` matches each component to a sensor or component entry with no model (the part's `libraryRef` keeps the entry's id, and its room test when Claude gave none); after the review, `studioChecks` adds the matched entry's own check to the teardown's checks.
  - Both calls also get the installation's other components and the builds already worked out for them (ready teardowns with a `build`), and the review checks this one works with them: the same open design, controller, voltages and connectors, and matching mountings and weights. Take the main component apart first (the arm), then what attaches to it.
  - `InsidePanel` shows the build and checks above the pieces, and each piece's ×qty, "In the real one", "How to get it", "Fits on", "Check it" and "Why it is there". `{ "redo": true }` on the route takes a ready part apart again; it clears that teardown's 3D pieces.
  - Measured 2026-12-11 on the robot arm: draft 3.3k in / 7.8k out, review 7.9k in / 22k out (about $0.65), plus the drawing.
  OpenAI then draws a photoreal product exploded view of exactly those pieces from the part's own picture, with no text. Claude places a label on each piece. The result is stored in `work.teardowns[partId]` (`listing → drawing → locating → ready | failed`). The stage shows it in the Exploded view with Trace's own leader lines; Reveal cross-fades from the whole part to the teardown, and `InsidePanel` replaces the tutor until Back. Entry points: the dock's "Look inside A1" (Exploded, and 3D on desktop) and the composer's "Look inside" quick action.
  - **Pieces in 3D** (`POST …/teardown/model`, `startPieceModels` → `buildPiece`): only when the user clicks "Build the pieces in 3D", because it costs about $0.30 a piece. OpenAI cuts each piece out of the teardown drawing (`/v1/images/edits`, 4 at a time); Tripo then sculpts it (`face_limit: 20000`, sharing the 4 Tripo slots). The result is stored in `teardown.models[pieceId]` (`queued → drawing → running → ready | failed`), and a restart resumes from the saved Tripo task id. `Exploded3DStage` (`teardown` branch) stacks the pieces from base to tip at the component's real height. Their sizes come from their boxes on the drawing; the Explode slider pulls them apart along that axis. Pieces not built yet show as dashed outlines. Measured 2026-12-10 on the robot arm: OpenAI 1,372 output image tokens, plus two Claude calls.
- **Reference-arm CAD** (`public/models/arm-cad/<design>.json|.glb|-exploded.png|-print/*.zip`, loaded at startup by `server/arm-cad.mjs`, keyed by the arm library id): a teardown whose `build.basedOn` names a library design with CAD gets `teardown.cad` (the free "reference design" 3D option and the print files in Look inside → Build). Available: `parol6` (Source Robotics URDF, CC BY 4.0; print files CERN-OHL-S-2.0; drivetrain extras in `parol6-mechanics.glb`), `thor` (AngelLM, CC BY-SA 4.0; assembled from b-adkins/thor_arm_description, GPL-3.0) and `bcn3d-moveo` (BCN3D, MIT; assembled from jesseweisberg/moveo_ros, MIT). Add an arm: write `scripts/arm-cad/designs/<id>.mjs` (pieces by URDF link, match terms, print sections), then `node scripts/arm-cad/build-arm-cad.mjs <id> <urdf with relative mesh paths>` and `node scripts/arm-cad/pack-arm-print.mjs <id> <maker's STL folder>`. Thor and Moveo are one mesh per articulation: their motors and belts are inside, not separate pieces.
- A part can still be sculpted by hand on studio.tripo3d.ai (membership credits) and imported with `curl -X PUT --data-binary @part.glb http://127.0.0.1:4310/api/works/<workId>/model/<partId>`; an import always wins.

## 6. Verification Checklist Before Finishing Any Edit

1. Run `npm run build` (`tsc --noEmit && vite build`) and confirm 0 TypeScript errors and 0 bundle errors.
2. Test live in browser at `http://127.0.0.1:4310/` across both Desktop (`1440×900`) and Mobile (`390×844`, assert `document.documentElement.scrollWidth <= window.innerWidth`).
3. Verify: Archive loads 3 installations, Particle Mirror `Unplug B1` updates 3D feed + IR cone, MoMA shadow test swaps 3D & 2D to LED wall, `Analyze installation` pauses cleanly at room check and lands in 3D, and browser console has 0 errors.
4. Keep `data/trace.db`, `data/trace-store.json`, `.env`, and `public/uploads/*` out of git commits.
