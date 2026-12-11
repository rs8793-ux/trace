import type { CameraPreset } from '../components/Exploded3DStage';
import { createInitialLabState, type LabState } from '../lab/labModel';
import type { StageMode, WorkPart, WorkRecord } from '../types';

export type InstallationModelId = 'particle-mirror' | 'moma-unsupervised' | 'mesh-projection';

export interface StagePatch {
  mode?: StageMode;
  explode?: number;
  preset?: CameraPreset;
  activePartId?: string | null;
  isolate?: boolean;
  labPatch?: Partial<LabState>;
  /** Triggers real backend MoMA verdict persistence ('refuted' = LED wall, 'open' = ceiling projector) */
  momaVerdict?: 'refuted' | 'open';
  receipt?: string;
}

export interface LessonBeat {
  id: string;
  stepNum: string;
  title: string;
  body: string;
  stage: StagePatch;
  citedParts: string[];
  action?: {
    label: string;
    activeLabel: string;
    patch: StagePatch;
    resetPatch: StagePatch;
    isVerdict?: boolean;
  };
}

export interface BuildStep {
  id: string;
  title: string;
  summary: string;
  focusPartId: string;
  code?: string;
  codeLang?: string;
}

export interface BuildGearOption {
  id: string;
  label: string;
  cost: string;
  stack: string;
  time: string;
  previewMode: 'optical' | 'depth' | 'fluid' | 'scrim';
  summary: string;
  steps: BuildStep[];
}

export interface InstallationCurriculum {
  beats: LessonBeat[];
  gears: BuildGearOption[];
}

const BUILTIN_CURRICULA: Record<InstallationModelId, InstallationCurriculum> = {
  'particle-mirror': {
    beats: [
      {
        id: 'pm-1',
        stepNum: '01',
        title: 'How your body enters the wall',
        body: 'An infrared depth camera (B1) along the top frame projects an invisible dot grid onto anyone 1–3.5 m away, cleanly separating your silhouette from the background.',
        citedParts: ['p4', 'p6'],
        stage: {
          mode: 'model3d',
          explode: 0.74,
          preset: 'iso',
          activePartId: 'p4',
          isolate: false,
          labPatch: { visitorAction: 'wave', particleRoute: 'depth', bypassedParts: [] },
          receipt: 'Focused B1 · IR depth sensing active',
        },
        action: {
          label: 'Unplug B1 to test the feed',
          activeLabel: 'Restore B1 power',
          patch: {
            activePartId: 'p4',
            labPatch: { bypassedParts: ['p4'] },
            receipt: 'Unplugged B1 · Particle feed cut',
          },
          resetPatch: {
            activePartId: 'p4',
            labPatch: { bypassedParts: [] },
            receipt: 'Restored B1 · Tracking live',
          },
        },
      },
      {
        id: 'pm-2',
        stepNum: '02',
        title: 'Depth sensor vs. laptop webcam',
        body: 'Freeze completely still for ten seconds. A depth sensor holds your figure sharp, while webcam optical flow only tracks moving pixels—so your silhouette dissolves.',
        citedParts: ['p4', 'p1'],
        stage: {
          mode: 'model3d',
          explode: 0.82,
          preset: 'side',
          activePartId: 'p4',
          isolate: false,
          labPatch: { visitorAction: 'freeze', particleRoute: 'depth', bypassedParts: [] },
          receipt: 'Side cutaway · Frozen on depth sensor',
        },
        action: {
          label: 'Test webcam optical flow',
          activeLabel: 'Back to depth camera',
          patch: {
            labPatch: { visitorAction: 'freeze', particleRoute: 'optical_flow', bypassedParts: [] },
            receipt: 'Webcam optical flow · Frozen figure fading',
          },
          resetPatch: {
            labPatch: { visitorAction: 'wave', particleRoute: 'depth', bypassedParts: [] },
            receipt: 'Depth camera · Solid silhouette restored',
          },
        },
      },
      {
        id: 'pm-3',
        stepNum: '03',
        title: 'From depth map to glowing LEDs',
        body: 'The controller PCB (B3) maps silhouette coordinates into damped spring particles and clocks RGB frames across the 4×3 fine-pitch LED cabinets (B2).',
        citedParts: ['p5', 'p3'],
        stage: {
          mode: 'model3d',
          explode: 0.92,
          preset: 'iso',
          activePartId: 'p5',
          isolate: false,
          labPatch: { visitorAction: 'wave', particleRoute: 'depth', bypassedParts: [] },
          receipt: 'Expanded layers · B3 PCB → B2 LED matrix',
        },
        action: {
          label: 'Isolate B3 Controller PCB',
          activeLabel: 'Show full assembly',
          patch: {
            activePartId: 'p5',
            isolate: true,
            receipt: 'Isolated B3 Controller PCB',
          },
          resetPatch: {
            activePartId: 'p5',
            isolate: false,
            receipt: 'Restored full assembly',
          },
        },
      },
      {
        id: 'pm-4',
        stepNum: '04',
        title: 'Make your own version',
        body: 'You do not need a gallery LED wall. A laptop webcam or iPhone LiDAR driving 300 spring particles captures the core physical response in twenty minutes.',
        citedParts: ['p1', 'p3'],
        stage: {
          mode: 'model3d',
          explode: 0.32,
          preset: 'front',
          activePartId: 'p1',
          isolate: false,
          labPatch: { visitorAction: 'wave', particleRoute: 'depth', bypassedParts: [] },
          receipt: 'Front elevation · Live mirror',
        },
      },
    ],
    gears: [
      {
        id: 'webcam-p5',
        label: 'MacBook webcam',
        cost: '$0',
        stack: 'p5.js · Browser',
        time: '20 min',
        previewMode: 'optical',
        summary: 'Zero extra hardware. Tracks frame-to-frame motion via your webcam and drives spring particles in one HTML file.',
        steps: [
          {
            id: 'pm-w1',
            title: 'Capture low-res mirrored webcam frames',
            summary: 'Read a 160×100 video buffer at 30 fps so pixel differencing stays effortless on CPU.',
            focusPartId: 'p4',
            codeLang: 'js',
            code: `let cam, prev;
function setup() {
  createCanvas(640, 400);
  cam = createCapture(VIDEO);
  cam.size(160, 100);
  cam.hide();
}`,
          },
          {
            id: 'pm-w2',
            title: 'Extract active silhouette points',
            summary: 'Diff each pixel against the prior frame; pixels above threshold become attractor targets.',
            focusPartId: 'p5',
            codeLang: 'js',
            code: `cam.loadPixels();
for (let y = 0; y < 100; y += 3) {
  for (let x = 0; x < 160; x += 3) {
    const i = (y * 160 + x) * 4;
    if (abs(cam.pixels[i] - prev[i]) > 34) {
      targets.push({ x: (160 - x) * 4, y: y * 4 });
    }
  }
}`,
          },
          {
            id: 'pm-w3',
            title: 'Drive damped spring particles',
            summary: 'Steer 350 white dots toward active silhouette targets with smooth decay when still.',
            focusPartId: 'p3',
            codeLang: 'js',
            code: `p.vx = (p.vx + (t.x - p.x) * 0.09) * 0.82;
p.vy = (p.vy + (t.y - p.y) * 0.09) * 0.82;
p.x += p.vx; p.y += p.vy;
circle(p.x, p.y, 2.5);`,
          },
          {
            id: 'pm-w4',
            title: 'Stage on a dark screen in dim light',
            summary: 'Run full-screen against a clean dark wall behind you so motion silhouettes stay sharp.',
            focusPartId: 'p1',
          },
        ],
      },
      {
        id: 'iphone-lidar',
        label: 'iPhone LiDAR',
        cost: '$0',
        stack: 'TouchDesigner + LiDAR',
        time: '35 min',
        previewMode: 'depth',
        summary: 'Uses iPhone Pro LiDAR depth over Wi-Fi so your silhouette stays locked even when you freeze.',
        steps: [
          {
            id: 'pm-l1',
            title: 'Stream LiDAR depth over Wi-Fi',
            summary: 'Send 16-bit depth frames from iPhone (DepthStream / Record3D) into TouchDesigner via NDI.',
            focusPartId: 'p4',
          },
          {
            id: 'pm-l2',
            title: 'Clip depth to 0.8–3.0 m',
            summary: 'Drop a Level TOP + Threshold TOP to slice out the back wall regardless of lighting.',
            focusPartId: 'p5',
            codeLang: 'td',
            code: `NDI In TOP (Depth)
  → Level TOP (0.8m–3.0m)
  → Threshold TOP (0.18)
  → TOP to CHOP (XY points)`,
          },
          {
            id: 'pm-l3',
            title: 'Instance GPU particles on mask points',
            summary: 'Feed active XY channels into a Geometry COMP instancing 2,500 glowing sprites.',
            focusPartId: 'p3',
          },
          {
            id: 'pm-l4',
            title: 'Mark a 1.4 m viewing spot on the floor',
            summary: 'A subtle floor cue guides visitors cleanly into the center of the phone depth cone.',
            focusPartId: 'p6',
          },
        ],
      },
      {
        id: 'kinect-td',
        label: 'Depth camera',
        cost: '$150',
        stack: 'Orbbec / Kinect + TD',
        time: '1 weekend',
        previewMode: 'depth',
        summary: 'Gallery-grade build: dedicated IR depth bar above the bezel driving a 60 fps GPU field.',
        steps: [
          {
            id: 'pm-k1',
            title: 'Mount IR depth bar above display bezel',
            summary: 'Center an Orbbec Femto or Azure Kinect on an L-bracket angled 12° down toward visitors.',
            focusPartId: 'p4',
          },
          {
            id: 'pm-k2',
            title: 'Pull Player Index mask into TouchDesigner',
            summary: 'Use Kinect Azure TOP (Player Index) for rock-solid multi-person silhouettes at 60 fps.',
            focusPartId: 'p5',
            codeLang: 'td',
            code: `Kinect Azure TOP (Player Index)
  → Optical Flow TOP
  → GLSL Compute (65k particles)
  → Window COMP (60Hz)`,
          },
          {
            id: 'pm-k3',
            title: 'Output 1:1 to LED sender or matte OLED',
            summary: 'Feed HDMI directly into a Novastar sender card or matte 75-inch commercial display.',
            focusPartId: 'p3',
          },
          {
            id: 'pm-k4',
            title: 'Anchor modules to rear aluminum truss',
            summary: 'Bolt the enclosure flush onto an aluminum extrusion frame with rear airflow space.',
            focusPartId: 'p2',
          },
        ],
      },
    ],
  },

  'moma-unsupervised': {
    beats: [
      {
        id: 'moma-1',
        stepNum: '01',
        title: 'Initial hypothesis: overhead projection',
        body: 'From a single lobby photo, the flat square image inside the recessed alcove (A1) looks like a ceiling laser projector (B1) shining onto a wall.',
        citedParts: ['projector', 'alcove'],
        stage: {
          mode: 'model3d',
          explode: 0.78,
          preset: 'iso',
          activePartId: 'projector',
          isolate: false,
          labPatch: { visitorDistanceM: 2.3, ambientLux: 'daylight', bypassedParts: [] },
          receipt: 'Inspecting B1 · Lobby daylight',
        },
      },
      {
        id: 'moma-2',
        stepNum: '02',
        title: 'Test the shadow at 0.7 meters',
        body: 'Walk close under Gund Lobby daylight. Front projection both washes out and casts a sharp visitor shadow onto the artwork—neither occurs in the real room.',
        citedParts: ['floor', 'screen'],
        stage: {
          mode: 'model3d',
          explode: 0.8,
          preset: 'iso',
          activePartId: 'screen',
          isolate: false,
          labPatch: { visitorDistanceM: 0.7, ambientLux: 'daylight', bypassedParts: [] },
          receipt: 'Visitor at 0.7 m · Shadow test',
        },
        action: {
          label: 'No shadow in room · Swap to LED wall',
          activeLabel: 'Reopen projector guess',
          isVerdict: true,
          patch: {
            momaVerdict: 'refuted',
            activePartId: 'projector',
            preset: 'iso',
            explode: 0.82,
            receipt: 'Verified · 6×6 LED wall + 2U GPU server',
          },
          resetPatch: {
            momaVerdict: 'open',
            activePartId: 'projector',
            preset: 'iso',
            explode: 0.8,
            receipt: 'Reopened · Ceiling projector hypothesis',
          },
        },
      },
      {
        id: 'moma-3',
        stepNum: '03',
        title: 'Inside the recessed alcove',
        body: 'Behind the seamless fluid plane (A2) sits a self-emissive 6×6 array of fine-pitch LED cabinets (B1) fed by a rackmount 2U GPU media server hidden in the recess.',
        citedParts: ['projector', 'alcove'],
        stage: {
          mode: 'model3d',
          explode: 0.88,
          preset: 'side',
          activePartId: 'projector',
          isolate: false,
          labPatch: { visitorDistanceM: 1.6, ambientLux: 'daylight', bypassedParts: [] },
          receipt: 'Side cutaway · Alcove depth layers',
        },
        action: {
          label: 'Unplug display power',
          activeLabel: 'Restore display power',
          patch: {
            labPatch: { bypassedParts: ['projector'] },
            receipt: 'Display powered off',
          },
          resetPatch: {
            labPatch: { bypassedParts: [] },
            receipt: 'Display powered on',
          },
        },
      },
      {
        id: 'moma-4',
        stepNum: '04',
        title: 'Synthesize live fluid on your GPU',
        body: 'Real-time curl-noise advection keeps every frame unique—no looping video file. You can run a responsive cobalt and cadmium fluid shader directly in a browser.',
        citedParts: ['screen'],
        stage: {
          mode: 'model3d',
          explode: 0.34,
          preset: 'front',
          activePartId: 'screen',
          isolate: false,
          labPatch: { visitorDistanceM: 2.0, ambientLux: 'daylight', bypassedParts: [] },
          receipt: 'Front view · Live fluid plane',
        },
      },
    ],
    gears: [
      {
        id: 'webgl-fluid',
        label: 'Laptop browser',
        cost: '$0',
        stack: 'GLSL Shader',
        time: '25 min',
        previewMode: 'fluid',
        summary: 'Zero installs. Run a real-time curl-noise cobalt & gold fluid sculpture at 60 fps in WebGL.',
        steps: [
          {
            id: 'm-g1',
            title: 'Create a 1:1 WebGL feedback canvas',
            summary: 'Match MoMA’s square proportion (800×800) using two ping-pong float framebuffers.',
            focusPartId: 'screen',
          },
          {
            id: 'm-g2',
            title: 'Advect pigment with 2D curl noise',
            summary: 'Sample simplex noise derivatives so fluid swirls endlessly without ever looping.',
            focusPartId: 'projector',
            codeLang: 'glsl',
            code: `vec2 curl(vec2 p, float t) {
  float e = 0.01;
  float n1 = snoise(vec3(p.x, p.y + e, t));
  float n2 = snoise(vec3(p.x, p.y - e, t));
  float n3 = snoise(vec3(p.x + e, p.y, t));
  float n4 = snoise(vec3(p.x - e, p.y, t));
  return vec2(n1 - n2, n4 - n3) / (2.0 * e);
}`,
          },
          {
            id: 'm-g3',
            title: 'Map cobalt, cadmium, and droplet shimmer',
            summary: 'Blend deep blue and ochre pigment stops with slow specular highlights.',
            focusPartId: 'screen',
          },
          {
            id: 'm-g4',
            title: 'Output on a bright matte display',
            summary: 'Keep luminance above 400 nits so room daylight preserves dark umber ridges.',
            focusPartId: 'alcove',
          },
        ],
      },
      {
        id: 'td-flow',
        label: 'TouchDesigner',
        cost: '$0',
        stack: 'Feedback + Displace TOP',
        time: '40 min',
        previewMode: 'fluid',
        summary: 'Use TouchDesigner’s GPU feedback loop + Noise TOP displacement to sculpt living fluid waves.',
        steps: [
          {
            id: 'm-t1',
            title: 'Wire a Feedback TOP advection loop',
            summary: 'Drive Displace TOP with animated 3D simplex noise and blend softly back into Feedback.',
            focusPartId: 'screen',
            codeLang: 'td',
            code: `Noise TOP (3D Curl) ──▶ Displace TOP ──▶ Feedback TOP
                               ▲                │
                               └──── Blend ─────┘`,
          },
          {
            id: 'm-t2',
            title: 'Colorize via Lookup TOP palette',
            summary: 'Remap grayscale fluid density onto cobalt blue, warm ochre, and slate umber.',
            focusPartId: 'screen',
          },
          {
            id: 'm-t3',
            title: 'Modulate speed from room audio',
            summary: 'Route subtle ambient mic RMS into Noise speed so gallery activity shifts the flow.',
            focusPartId: 'floor',
          },
          {
            id: 'm-t4',
            title: 'Run borderless in Perform Mode',
            summary: 'Fill a recessed monitor cleanly from edge to edge with zero window chrome.',
            focusPartId: 'alcove',
          },
        ],
      },
    ],
  },

  'mesh-projection': {
    beats: [
      {
        id: 'mp-1',
        stepNum: '01',
        title: 'One beam, two simultaneous images',
        body: 'A ceiling laser projector (A1) shines steeply onto dark theatrical scrim (A2). Roughly 45% catches the threads mid-air while 55% passes through onto the floor (A3).',
        citedParts: ['projector', 'mesh', 'floor'],
        stage: {
          mode: 'model3d',
          explode: 0.72,
          preset: 'iso',
          activePartId: 'mesh',
          isolate: false,
          labPatch: { scrimTransmittance: 0.55, meshVelocity: 'slow', bypassedParts: [] },
          receipt: 'Focused A2 Scrim · 55% floor spill',
        },
        action: {
          label: 'Shift scrim to 75% sheer',
          activeLabel: 'Restore 55% balanced scrim',
          patch: {
            labPatch: { scrimTransmittance: 0.75 },
            receipt: 'Scrim 75% sheer · Brighter floor spill',
          },
          resetPatch: {
            labPatch: { scrimTransmittance: 0.55 },
            receipt: 'Scrim 55% balanced transmittance',
          },
        },
      },
      {
        id: 'mp-2',
        stepNum: '02',
        title: 'Overhead throw geometry',
        body: 'From the side elevation, the steep ceiling angle keeps visitors clear of direct glare while illuminating both the hanging mesh and the floor plane behind.',
        citedParts: ['projector', 'frame'],
        stage: {
          mode: 'model3d',
          explode: 0.78,
          preset: 'side',
          activePartId: 'projector',
          isolate: false,
          labPatch: { scrimTransmittance: 0.55, meshVelocity: 'slow', bypassedParts: [] },
          receipt: 'Side elevation · Steep overhead throw',
        },
      },
      {
        id: 'mp-3',
        stepNum: '03',
        title: 'Gesture speed drives luminous trails',
        body: 'An overhead depth camera (B1) reads visitor hand velocity near the mesh—fast sweeps stretch glowing feedback streaks across both veil and floor.',
        citedParts: ['depth', 'mesh'],
        stage: {
          mode: 'model3d',
          explode: 0.78,
          preset: 'iso',
          activePartId: 'depth',
          isolate: false,
          labPatch: { scrimTransmittance: 0.55, meshVelocity: 'snap', bypassedParts: [] },
          receipt: 'Fast gesture trails active',
        },
        action: {
          label: 'Unplug B1 Depth camera',
          activeLabel: 'Reconnect B1 Depth camera',
          patch: {
            labPatch: { bypassedParts: ['depth'] },
            receipt: 'B1 unplugged · Static idle light',
          },
          resetPatch: {
            labPatch: { bypassedParts: [], meshVelocity: 'snap' },
            receipt: 'B1 reconnected · Trails active',
          },
        },
      },
      {
        id: 'mp-4',
        stepNum: '04',
        title: 'Prototype on your desk for $15',
        body: 'Stretch matte black bridal tulle across a foam-core frame and shine a mini projector at 35° downward—you can tune scrim transparency in fifteen minutes.',
        citedParts: ['mesh', 'floor'],
        stage: {
          mode: 'model3d',
          explode: 0.28,
          preset: 'iso',
          activePartId: 'mesh',
          isolate: false,
          labPatch: { scrimTransmittance: 0.55, meshVelocity: 'slow', bypassedParts: [] },
          receipt: 'Assembled installation overview',
        },
      },
    ],
    gears: [
      {
        id: 'tabletop-tulle',
        label: 'Black tulle + mini projector',
        cost: '$15',
        stack: 'p5.js + Tulle',
        time: '20 min',
        previewMode: 'scrim',
        summary: 'Test holographic light splitting at desk scale using matte black tulle and a pure-black p5.js ribbon sketch.',
        steps: [
          {
            id: 'mp-t1',
            title: 'Stretch matte black tulle taut',
            summary: 'Always use black mesh so unlit projector pixels vanish and bright strokes float.',
            focusPartId: 'mesh',
          },
          {
            id: 'mp-t2',
            title: 'Angle projector 35° downward',
            summary: 'Leave dark matte table space behind the frame to catch the transmitted floor spill.',
            focusPartId: 'projector',
          },
          {
            id: 'mp-t3',
            title: 'Paint soft trails on #000 black',
            summary: 'Use low-alpha black fade (`background(0, 16)`) so sweeps leave luminous floating trails.',
            focusPartId: 'depth',
            codeLang: 'js',
            code: `function draw() {
  background(0, 16);
  const v = dist(mouseX, mouseY, pmouseX, pmouseY);
  noStroke();
  fill(88, 199, 235, min(220, 40 + v * 6));
  circle(mouseX, mouseY, 18 + v * 0.9);
}`,
          },
          {
            id: 'mp-t4',
            title: 'Tune brightness with a second layer',
            summary: 'One layer passes ~65% to the floor; a second offset layer boosts mid-air brightness.',
            focusPartId: 'floor',
          },
        ],
      },
      {
        id: 'studio-scrim',
        label: 'Sharkstooth scrim + TD',
        cost: '$350',
        stack: 'TouchDesigner + Scrim',
        time: '1 weekend',
        previewMode: 'scrim',
        summary: 'Full room-scale installation using theatrical dark sharkstooth scrim and a Feedback TOP patch.',
        steps: [
          {
            id: 'mp-s1',
            title: 'Rig dark sharkstooth scrim on top/bottom poles',
            summary: 'Weight the bottom batten cleanly so air currents do not sway the projection focus.',
            focusPartId: 'frame',
          },
          {
            id: 'mp-s2',
            title: 'Track gesture velocity via overhead depth cam',
            summary: 'Compute optical flow magnitude in TouchDesigner to scale feedback decay and bloom.',
            focusPartId: 'depth',
            codeLang: 'td',
            code: `Depth TOP → Optical Flow TOP
  → Feedback TOP (Decay 0.94)
  → Bloom / Lookup TOP → Projector`,
          },
          {
            id: 'mp-s3',
            title: 'Mask projector throw cleanly inside frame',
            summary: 'Use KantanMapper or Stoner to crop spill off ceiling rigging and surrounding walls.',
            focusPartId: 'projector',
          },
          {
            id: 'mp-s4',
            title: 'Walk both sides to verify mirrored glow',
            summary: 'Check visibility from front and rear so two visitors can interact across the veil.',
            focusPartId: 'mesh',
          },
        ],
      },
    ],
  },
};

export function getCurriculumForWork(work: WorkRecord): InstallationCurriculum {
  // A work read from someone's own upload carries the lessons Claude wrote for it.
  if (work.curriculum?.beats.length) return work.curriculum;
  const key = (work.model3dId || 'particle-mirror') as InstallationModelId;
  return BUILTIN_CURRICULA[key] || BUILTIN_CURRICULA['particle-mirror'];
}

export interface TutorReply {
  text: string;
  stage?: StagePatch;
  switchToBuild?: boolean;
  gearOverride?: string;
}

export function answerTutorPrompt(
  work: WorkRecord,
  prompt: string,
  pinnedPart: WorkPart | null,
  momaOverturned: boolean,
): TutorReply {
  const q = prompt.toLowerCase().trim();
  // Works read from an upload have their own parts; the built-in answers below only fit the three samples.
  const modelId: InstallationModelId | null = work.curriculum ? null : ((work.model3dId || 'particle-mirror') as InstallationModelId);

  if (
    /build|repro|make|code|p5|touchdesigner|laptop|macbook|webcam|iphone|lidar|budget|cheap|复刻|怎么做|代码|预算|便宜|摄像头|手机/.test(
      q,
    )
  ) {
    if (modelId === 'particle-mirror' && /webcam|optical|摄像头/.test(q)) {
      return {
        text: 'Switched the 3D stage to $0 webcam optical flow with the visitor frozen so you can see the exact trade-off: motion stays lively, while a motionless figure fades out. Your Build guide is now set to MacBook webcam.',
        stage: {
          mode: 'model3d',
          explode: 0.78,
          preset: 'iso',
          activePartId: 'p4',
          labPatch: { visitorAction: 'freeze', particleRoute: 'optical_flow', bypassedParts: [] },
          receipt: 'Simulated $0 webcam optical flow',
        },
        switchToBuild: true,
        gearOverride: 'webcam-p5',
      };
    }
    if (modelId === 'particle-mirror' && /iphone|lidar|手机/.test(q)) {
      return {
        text: 'An iPhone Pro LiDAR stream gives you real depth masking at $0—your silhouette stays locked even when you freeze. Switched your Build guide to iPhone LiDAR + TouchDesigner.',
        stage: {
          mode: 'model3d',
          explode: 0.74,
          preset: 'iso',
          activePartId: 'p4',
          labPatch: { visitorAction: 'freeze', particleRoute: 'depth', bypassedParts: [] },
          receipt: 'Simulated iPhone LiDAR depth lock',
        },
        switchToBuild: true,
        gearOverride: 'iphone-lidar',
      };
    }
    return {
      text: 'Opened your tailored Build guide above—pick what you have on your desk to switch the hardware list, live preview, and starter code.',
      stage: {
        mode: 'model3d',
        explode: 0.48,
        preset: 'iso',
        isolate: false,
        receipt: 'Framed build architecture',
      },
      switchToBuild: true,
    };
  }

  if (/unplug|disconnect|remove|break|without|off|拔|断电|拆掉|去掉/.test(q)) {
    const targetId =
      pinnedPart?.id ||
      (modelId === null
        ? (work.parts.find(p => p.evidence === 'inferred') || work.parts[0])?.id
        : modelId === 'particle-mirror'
          ? 'p4'
          : modelId === 'moma-unsupervised'
            ? 'projector'
            : 'depth');
    const targetPart = work.parts.find(p => p.id === targetId);
    return {
      text: `Unplugged ${targetPart?.code || ''} ${targetPart?.name || 'module'} on the 3D stage. Watch how the downstream visual signal drops out immediately—proving its place in the hardware chain.`,
      stage: {
        mode: 'model3d',
        explode: 0.84,
        preset: 'side',
        activePartId: targetId,
        isolate: false,
        labPatch: { bypassedParts: [targetId] },
        receipt: `Unplugged ${targetPart?.code || targetId}`,
      },
    };
  }

  if (/restore|reset|reconnect|power.*on|恢复|还原|通电/.test(q)) {
    return {
      text: 'Restored power and default live state across all layers.',
      stage: {
        mode: 'model3d',
        explode: 0.74,
        preset: 'iso',
        isolate: false,
        labPatch: createInitialLabState(work),
        receipt: 'Restored default stage',
      },
    };
  }

  if (modelId === 'moma-unsupervised' && /shadow|projector|led|overturn|daylight|影子|投影|推翻|日光/.test(q)) {
    if (/led|overturn|swap|no shadow|推翻|换/.test(q) && !momaOverturned) {
      return {
        text: 'Swapped to the verified 6×6 modular LED wall and recessed 2U GPU server—zero cast shadow and vivid contrast even at 0.7 m under daylight.',
        stage: {
          mode: 'model3d',
          explode: 0.84,
          preset: 'iso',
          activePartId: 'projector',
          momaVerdict: 'refuted',
          labPatch: { visitorDistanceM: 0.7, ambientLux: 'daylight', bypassedParts: [] },
          receipt: 'Verified 6×6 LED wall + GPU server',
        },
      };
    }
    return {
      text: 'Moved the visitor to 0.7 m in lobby daylight. Under front ceiling projection, both sunlight washout and a cast visitor shadow appear immediately across the fluid.',
      stage: {
        mode: 'model3d',
        explode: 0.8,
        preset: 'iso',
        activePartId: 'screen',
        momaVerdict: 'open',
        labPatch: { visitorDistanceM: 0.7, ambientLux: 'daylight', bypassedParts: [] },
        receipt: 'Moved visitor to 0.7 m · Shadow test',
      },
    };
  }

  if (/side|cutaway|inside|behind|back|侧面|剖面|里面|后面/.test(q)) {
    return {
      text: 'Switched to side elevation at 90% explode so you can inspect the exact depth spacing between layers.',
      stage: {
        mode: 'model3d',
        explode: 0.9,
        preset: 'side',
        activePartId: pinnedPart?.id || null,
        isolate: false,
        receipt: 'Side elevation · 90% exploded',
      },
    };
  }

  const mentionedPart =
    pinnedPart ||
    work.parts.find(
      p => q.includes(p.code.toLowerCase()) || q.includes(p.name.toLowerCase().split(' ')[0]),
    );

  if (mentionedPart) {
    return {
      text: `${mentionedPart.code} ${mentionedPart.name} — ${mentionedPart.detail}`,
      stage: {
        mode: 'model3d',
        explode: 0.84,
        preset: 'iso',
        activePartId: mentionedPart.id,
        isolate: true,
        receipt: `Isolated ${mentionedPart.code} ${mentionedPart.name}`,
      },
    };
  }

  return {
    text: 'Framed the full 3D cutaway on the left. Click any module on the installation to isolate it, or name the gear on your desk to adapt the Build guide.',
    stage: {
      mode: 'model3d',
      explode: 0.76,
      preset: 'iso',
      isolate: false,
      receipt: 'Framed 3D cutaway',
    },
  };
}
