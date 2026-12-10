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
  key: 'capture' | 'catalog' | 'evidence' | 'hypotheses' | 'complete';
  label: string;
  detail: string;
  previewParts?: { id: string; code?: string; name: string; evidence: EvidenceKind; x?: number; y?: number }[];
  earlyQuestions?: RoomQuestion[];
  previewBuilds?: string[];
  work?: WorkRecord;
}

export type StageMode = 'photo' | 'exploded' | 'model3d';
export type PlaygroundDirection = 'monograph' | 'drafting' | 'darkroom';
