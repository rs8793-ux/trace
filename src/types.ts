import type { InstallationCurriculum } from './tutor/tutorCurriculum';
export type EvidenceKind = 'observed' | 'inferred' | 'user_provided';
export type PartVerdict = 'open' | 'supported' | 'refuted';

export interface AnchorBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PartAnchor {
  x: number;
  y: number;
  side: 'left' | 'right';
  box: AnchorBox;
  thumbBox?: AnchorBox;
  /** Not on the drawing (e.g. a piece the CAD of a published arm does not contain): no pin or leader. */
  offPlate?: boolean;
}

export interface LibraryRef {
  library: 'sensor' | 'component' | 'technique';
  id: string;
  name: string;
  cost: string;
  setup: string;
}

export interface ClaimSnapshot {
  name: string;
  role: string;
  detail: string;
  evidence: EvidenceKind;
  libraryRef?: LibraryRef | null;
  anchorBox?: AnchorBox;
}

export interface WorkPart {
  id: string;
  code: string;
  name: string;
  role: string;
  evidence: EvidenceKind;
  verdict?: PartVerdict;
  originalClaim?: ClaimSnapshot;
  verifiedReplacement?: ClaimSnapshot;
  anchor: PartAnchor;
  detail: string;
  roomCheck: string;
  libraryRef: LibraryRef | null;
}

/** One piece inside a component, from "Look inside" (Claude lists it, OpenAI draws it). */
export type TeardownMake = '3D print' | 'Buy' | 'Cut or bend' | 'Reuse';
export interface TeardownPart extends WorkPart {
  make: TeardownMake;
  /** How many the build needs. */
  qty?: number;
  /** What the real installation's version is. */
  real?: string;
  /** How it attaches to the piece before it. */
  fit?: string;
  /** A quick check once it is fitted. */
  test?: string;
}
/** The build a teardown lists parts for: what it is, what it is based on, what else it needs. */
export interface TeardownBuild {
  goal: string;
  basedOn: string;
  /** The published design's page, when basedOn matches Trace's robot-arm reference library. */
  basedOnUrl?: string;
  needs: string;
  total: string;
}
export type TeardownStatus = 'listing' | 'drawing' | 'locating' | 'ready' | 'failed';
/** One piece built in 3D: OpenAI cuts it out of the teardown drawing, Tripo sculpts it. */
export interface TeardownPieceModel {
  status: 'queued' | 'drawing' | 'running' | 'ready' | 'failed';
  imageUrl?: string;
  glbUrl?: string;
  progress?: number;
  error?: string;
}
export interface Teardown {
  partId: string;
  status: TeardownStatus;
  title?: string;
  summary?: string;
  parts: TeardownPart[];
  build?: TeardownBuild;
  /** An engineer's checks of the list (torque, power, fits), each passing or needing attention. */
  checks?: { text: string; ok: boolean }[];
  plateUrl?: string;
  plateSize?: [number, number];
  /** Per piece id, once the pieces are being built in 3D. */
  models?: Record<string, TeardownPieceModel>;
  /** Set when the build is a published arm with real CAD: the drawing and 3D come from its geometry. */
  cad?: TeardownCad;
  /** What the 3D view shows, chosen by the user in Build: the reference design's CAD or the built pieces. */
  view3d?: 'cad' | 'pieces';
  /** The generated drawing the CAD drawing replaced, kept to go back to. */
  generatedPlateUrl?: string;
  error?: string;
  updatedAt?: string;
}
/** A published arm's own CAD, used for a teardown built on it. */
export interface TeardownCad {
  design: string;
  name: string;
  glbUrl: string;
  source: string;
  license: string;
  licenseUrl: string;
  credit: string;
  heightM: number;
  note?: string;
  /** Teardown piece id → CAD piece id (node name in the GLB). */
  pieces: Record<string, string>;
  cadPieces: { id: string; name: string }[];
  /** The drivetrain inside the housings, modelled from the design's parts list. */
  mechanics?: { glbUrl: string; note: string; items: { id: string; name: string; host: string; joint: string }[] };
  /** The makers' own printable files, packed by section of the arm. */
  print?: {
    source: string;
    license: string;
    licenseUrl: string;
    units: string;
    groups: { id: string; name: string; url: string; bytes: number; cad: string[]; parts: { file: string; size: number[] }[] }[];
  };
}

export interface PhotoAnnotation {
  id: string;
  x: number;
  y: number;
  label: string;
  partId: string;
  evidence: EvidenceKind;
}

export interface BuildOption {
  id: string;
  title: string;
  confidence: string;
  sensing: string;
  software: string;
  output: string;
  whyItFits: string;
  howToTell: string;
  tryIt: string;
  partIds: string[];
}

export interface RoomQuestion {
  id: string;
  question: string;
  options: string[];
  answer: string;
}

export interface ObservationNote {
  title: string;
  body: string;
}

export interface FieldNote {
  id: string;
  text: string;
  partId?: string | null;
  createdAt: string;
}

export interface RevisionEntry {
  id: string;
  partId: string;
  partCode: string;
  action: 'supported' | 'refuted' | 'reset';
  summary: string;
  createdAt: string;
}

export interface InteractionStep {
  /** Seconds into the source clip. */
  t: number;
  label: string;
  detail: string;
}

/** How the piece behaves over time, read from frames of an uploaded clip. */
export interface InteractionRead {
  source: 'video';
  /** Model that read the frames, or 'local' when no AI is connected. */
  reader: string;
  framesRead: number;
  durationSec: number | null;
  summary: string;
  steps: InteractionStep[];
}

/**
 * queued: not sculpted yet · running: a Tripo API task is sculpting it · ready: its GLB is in
 * Trace · failed: the API run stopped (see error); a website export can still be imported.
 */
/** queued → drawing (OpenAI picture) → running (Tripo 3D) → ready, or failed. */
/** 'idle': not built yet; 3D is built only when the user asks. */
export type CustomPartStatus = 'idle' | 'queued' | 'drawing' | 'running' | 'ready' | 'failed';

/** One component of the installation, drawn by OpenAI and sculpted by Tripo. */
export interface CustomModelPart {
  /** The report part (WorkPart.id) this model shows. */
  partId: string;
  name: string;
  /** Claude's description of the component for the image model. */
  prompt: string;
  placement: 'floor' | 'wall' | 'ceiling';
  /** The component's own height in metres. */
  heightM: number;
  /** Height of its bottom above the floor in metres. */
  baseHeightM?: number;
  /** Its real width (largest footprint side) in metres. */
  widthM?: number;
  /** Horizontal position (0–1) in the report photo. */
  frameX: number;
  /** Identical copies in the piece (e.g. two robot arms). */
  count?: number;
  status: CustomPartStatus;
  /** OpenAI's picture of the component, the input for Tripo. */
  imageUrl?: string;
  glbUrl?: string;
  /** 0–100 while a Tripo API task runs. */
  progress?: number;
  error?: string;
  taskId?: string;
  /** The picture was cut out of the exploded drawing (Tripo then keeps the drawing's viewpoint). */
  fromPlate?: boolean;
  /** A structure the drawing shows that is not a report component (a stage, a cabinet). */
  extra?: boolean;
  /** The earlier picture and model drawn from the photo, kept when a part is rebuilt from the drawing. */
  photoImageUrl?: string;
  photoGlbUrl?: string;
}

export type PlateBox = AnchorBox;

/** One object on the exploded drawing and how it goes back together. */
export interface PlateSceneItem {
  /** WorkPart.id, or x1… for an extra structure. */
  id: string;
  name: string;
  extra?: boolean;
  /** Where it is drawn (fractions of the drawing). */
  box: PlateBox;
  /** The object it sits on, in or under once assembled; null when it stands on the floor. */
  on: string | null;
  seat: 'top' | 'inside' | 'under' | 'floor';
  /** Where its dashed lines meet that object on the drawing. */
  land: { x: number; y: number };
}

/** Claude's reading of the exploded drawing, the blueprint for the 3D view. */
export interface PlateScene {
  status: 'reading' | 'ready' | 'failed';
  items?: PlateSceneItem[];
  /** The scale figure on the drawing. */
  person?: PlateBox | null;
  error?: string;
}

/** The installation's own 3D parts and 2D exploded plate, built after it is read. */
export interface CustomModel {
  provider: 'tripo';
  /** generating: a part is being drawn or sculpted · idle: none ready yet · partial: some · ready: all. */
  status: 'idle' | 'generating' | 'partial' | 'ready';
  /** Why the last run stopped, e.g. an empty Tripo API balance. */
  message?: string;
  parts: CustomModelPart[];
  /** The 2D exploded plate drawn from the report photo. */
  plate?: { status: 'queued' | 'drawing' | 'locating' | 'ready' | 'failed'; error?: string };
  /** Parts are cut out of the plate, and the 3D view rebuilds the plate from `scene`. */
  fromPlate?: boolean;
  scene?: PlateScene;
  updatedAt: string;
}

export interface WorkRecord {
  id: string;
  catalogNo: string;
  title: string;
  artist: string;
  year: string;
  venue: string;
  medium: string;
  dimensions: string;
  category: 'Installation' | 'Painting' | 'Sculpture';
  domain: 'interaction_design' | 'painting_technique' | string;
  identificationStatus: 'identified' | 'unidentified';
  has3DModel: boolean;
  model3dId: 'particle-mirror' | 'moma-unsupervised' | 'mesh-projection' | null;
  photoUrl: string;
  plateUrl: string;
  originalPlateUrl?: string;
  verifiedPlateUrl?: string;
  verifiedExplodedTitle?: string;
  verifiedAnchors?: Record<string, PartAnchor>;
  plateSize: [number, number];
  summary: string;
  explodedTitle: string;
  explodedKind: 'installation' | 'layers' | 'product';
  parts: WorkPart[];
  photoAnnotations: PhotoAnnotation[];
  buildOptions: BuildOption[];
  questions: RoomQuestion[];
  observations: ObservationNote[];
  /** Present when the work was analysed from a video clip. */
  interaction?: InteractionRead;
  customModel?: CustomModel;
  /** Lessons and build routes Claude wrote for this installation (works read from your own upload). */
  curriculum?: InstallationCurriculum;
  /** Set once someone drags a plate anchor, so a redrawn plate keeps their calibration. */
  anchorsEdited?: boolean;
  /** Teardowns of single components, keyed by part id. */
  teardowns?: Record<string, Teardown>;
  notes: FieldNote[];
  revisions?: RevisionEntry[];
  createdAt: string;
  favorite: boolean;
  deletedAt?: string | null;
}

export interface LibraryStats {
  sensors: number;
  components: number;
  techniques: number;
  knowledge: number;
}

export interface AppStatePayload {
  works: WorkRecord[];
  trashedCount: number;
  trashed: WorkRecord[];
  libraries: LibraryStats;
}

export interface StreamStageEvent {
  step: number;
  total: number;
  key: 'capture' | 'catalog' | 'evidence' | 'hypotheses' | 'complete' | 'error';
  /** Set when the analysis stopped; shown to the visitor. */
  error?: string;
  label: string;
  detail: string;
  previewParts?: { id: string; code?: string; name: string; evidence: EvidenceKind; x?: number; y?: number }[];
  earlyQuestions?: RoomQuestion[];
  previewBuilds?: string[];
  /** The still chosen as the report photo (for clips: the most complete frame). */
  photoUrl?: string;
  /** The installation's name once it has been read. */
  title?: string;
  work?: WorkRecord;
}

export type StageMode = 'photo' | 'exploded' | 'model3d';
export type PlaygroundDirection = 'monograph' | 'drafting' | 'darkroom';
