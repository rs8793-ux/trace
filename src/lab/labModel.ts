import type { WorkRecord } from '../types';

export type VisitorAction = 'wave' | 'freeze' | 'step_out';
export type ParticleRoute = 'depth' | 'optical_flow' | 'video_loop';
export type MeshVelocity = 'still' | 'slow' | 'snap';

export interface LabState {
  // PLATE 01: Particle Mirror
  visitorAction: VisitorAction;
  particleRoute: ParticleRoute;
  // PLATE 02: MoMA Unsupervised
  visitorDistanceM: number; // 0.4 .. 3.5 m
  ambientLux: 'dim' | 'daylight';
  // PLATE 03: Suspended Mesh
  scrimTransmittance: number; // 0.25 .. 0.75
  meshVelocity: MeshVelocity;
  // PLATE 04: Van Gogh Straw Hat
  layerStep: number; // 1 .. 5
  hiddenLayers: string[];
  viewDistanceCm: number; // 30 .. 250 cm
  loupePos: { x: number; y: number };
  // Universal across all works (including newly uploaded custom works)
  bypassedParts: string[];
  diagnoseMode: boolean;
  diagnoseSecret: string | null;
  diagnoseGuess: string | null;
  diagnoseSolved: boolean;
}

export interface SignalEdge {
  from: string;
  to: string;
  kind: 'signal' | 'optical' | 'structural' | 'layer';
  label: string;
}

export interface LabEvaluation {
  headline: string;
  tone: 'neutral' | 'warning' | 'verified';
  actionLabel?: string;
  actionType?: 'overturn_moma_led' | 'restore_parts' | 'reveal_diagnose';
}

export interface DiagnoseOption {
  id: string;
  label: string;
  explain: string;
}

export interface DiagnoseSpec {
  maskedPartId: string;
  prompt: string;
  hint: string;
  options: DiagnoseOption[];
}

export function createInitialLabState(work: WorkRecord): LabState {
  return {
    visitorAction: 'wave',
    particleRoute: 'depth',
    visitorDistanceM: 2.3,
    ambientLux: 'daylight',
    scrimTransmittance: 0.55,
    meshVelocity: 'slow',
    layerStep: 5,
    hiddenLayers: [],
    viewDistanceCm: 130,
    loupePos: { x: 0.51, y: 0.355 },
    bypassedParts: [],
    diagnoseMode: false,
    diagnoseSecret: pickDefaultSecret(work),
    diagnoseGuess: null,
    diagnoseSolved: false,
  };
}

export function pickDefaultSecret(work: WorkRecord): string | null {
  if (work.id === 'particle-mirror') return 'optical_flow';
  if (work.id === 'moma-unsupervised') return 'led_wall';
  if (work.id === 'mesh-projection') return 'live_depth';
  return null;
}

export function getQuestionPartId(work: WorkRecord, questionId: string): string | null {
  if (work.id === 'moma-unsupervised') {
    if (questionId === 'q1') return 'projector';
    if (questionId === 'q2') return 'screen';
  }
  if (work.id === 'particle-mirror') {
    if (questionId === 'q1' || questionId === 'q2') return 'p4';
    if (questionId === 'q3') return 'p3';
  }
  if (work.id === 'mesh-projection') {
    if (questionId === 'q1') return 'depth-cam';
    if (questionId === 'q2') return 'mesh';
    if (questionId === 'q3') return 'floor-spill';
  }
  if (work.id === 'vangogh-straw-hat') {
    if (questionId === 'q1') return 'face';
    if (questionId === 'q2') return 'canvas';
  }
  return work.parts[0]?.id || null;
}

export function getDiagnoseSpec(work: WorkRecord): DiagnoseSpec | null {
  if (work.id === 'particle-mirror') {
    return {
      maskedPartId: 'p4',
      prompt: 'Run Freeze 10s or Step out on the diagram to deduce what drives the screen.',
      hint: 'Depth masks stay sharp when you freeze; optical flow collapses into static.',
      options: [
        {
          id: 'depth',
          label: 'Depth camera',
          explain: 'A depth sensor reads body distance even when you stand completely still, keeping the silhouette locked.',
        },
        {
          id: 'optical_flow',
          label: 'Optical-flow webcam',
          explain: 'Optical flow only tracks frame-to-frame pixel motion, so holding still for 10 seconds dissolves the silhouette into dark static.',
        },
        {
          id: 'video_loop',
          label: 'Pre-rendered video loop',
          explain: 'A pre-rendered loop ignores the room entirely, so the on-screen figure keeps waving even after you step out.',
        },
      ],
    };
  }
  if (work.id === 'moma-unsupervised') {
    return {
      maskedPartId: 'projector',
      prompt: 'Walk the visitor closer than 1 m and toggle Daylight to test whether projection holds up.',
      hint: 'Front projection casts a shadow on the artwork whenever a visitor steps into the cone.',
      options: [
        {
          id: 'led_wall',
          label: 'Self-emissive LED wall',
          explain: 'An emissive architectural LED wall casts zero close-range shadow and preserves cobalt-gold contrast in daylight.',
        },
        {
          id: 'ceiling_projector',
          label: 'Overhead short-throw projector',
          explain: 'Front projection creates a cast shadow inside 1.3 m and washes out under MoMA lobby daylight.',
        },
      ],
    };
  }
  if (work.id === 'mesh-projection') {
    return {
      maskedPartId: 'depth-cam',
      prompt: 'Trigger Fast snap and check whether the feedback trails respond to hand velocity.',
      hint: 'Unplugging or missing a live sensor leaves only a steady ambient trail loop.',
      options: [
        {
          id: 'live_depth',
          label: 'Live depth tracking',
          explain: 'Fast arm snaps inject energy into the TouchDesigner Feedback TOP, visibly widening bright color trails.',
        },
        {
          id: 'ambient_loop',
          label: 'Passive looped projection',
          explain: 'Without a sensor, projection trails drift at a constant rhythm regardless of visitor speed.',
        },
      ],
    };
  }
  return null;
}

export function getSignalEdges(work: WorkRecord, lab: LabState): SignalEdge[] {
  if (work.id === 'particle-mirror') {
    return [
      { from: 'p6', to: 'p4', kind: 'optical', label: 'Visitor pose' },
      { from: 'p4', to: 'p5', kind: 'signal', label: 'Depth / motion data' },
      { from: 'p5', to: 'p3', kind: 'signal', label: 'Pixel refresh bus' },
      { from: 'p3', to: 'p1', kind: 'optical', label: 'Emitted light' },
      { from: 'p2', to: 'p3', kind: 'structural', label: 'Cabinet rigging' },
    ];
  }
  if (work.id === 'moma-unsupervised') {
    const isLed = work.parts.find(p => p.id === 'projector')?.verdict === 'refuted';
    if (isLed) {
      return [
        { from: 'projector', to: 'screen', kind: 'optical', label: 'Self-emissive LED output' },
        { from: 'alcove', to: 'screen', kind: 'structural', label: 'Light-shielding reveal' },
        { from: 'screen', to: 'floor', kind: 'optical', label: 'Zero-shadow floor bounce' },
      ];
    }
    return [
      { from: 'projector', to: 'screen', kind: 'optical', label: 'Overhead throw beam' },
      { from: 'alcove', to: 'projector', kind: 'structural', label: 'Ceiling mount' },
      { from: 'floor', to: 'screen', kind: 'optical', label: lab.visitorDistanceM < 1.35 ? 'Visitor shadow obstruction' : 'Clear sightline' },
    ];
  }
  if (work.id === 'mesh-projection') {
    return [
      { from: 'depth-cam', to: 'projector', kind: 'signal', label: 'Hand velocity feedback' },
      { from: 'projector', to: 'mesh', kind: 'optical', label: 'Projected color field' },
      { from: 'mesh', to: 'floor-spill', kind: 'optical', label: `${Math.round(lab.scrimTransmittance * 100)}% transmitted spill` },
      { from: 'truss', to: 'mesh', kind: 'structural', label: 'Suspended rigging' },
    ];
  }
  if (work.id === 'vangogh-straw-hat') {
    return [
      { from: 'canvas', to: 'bg', kind: 'layer', label: 'Linen ground → background' },
      { from: 'bg', to: 'jacket', kind: 'layer', label: 'Background → garment' },
      { from: 'jacket', to: 'face', kind: 'layer', label: 'Garment → portrait' },
      { from: 'face', to: 'hat', kind: 'layer', label: 'Portrait → impasto hat' },
    ];
  }
  // Universal automatic chain for newly uploaded custom works
  const edges: SignalEdge[] = [];
  for (let i = 0; i < work.parts.length - 1; i++) {
    edges.push({
      from: work.parts[i].id,
      to: work.parts[i + 1].id,
      kind: work.category === 'Painting' ? 'layer' : 'signal',
      label: work.category === 'Painting' ? 'Paint layer order' : 'Functional dependency',
    });
  }
  return edges;
}

export function isPartBypassed(lab: LabState, partId: string): boolean {
  return lab.bypassedParts.includes(partId);
}

/**
 * Only active hardware / optical / sensing components can be unplugged (never concrete floors or plaster alcoves).
 * Paintings support layer hiding across all 5 paint layers.
 */
export function canBypassPart(work: WorkRecord, partId: string): boolean {
  if (work.category === 'Painting') return true;
  const passiveStructuralIds = new Set(['p1', 'p2', 'p6', 'alcove', 'screen', 'floor', 'mesh', 'truss', 'floor-spill']);
  return !passiveStructuralIds.has(partId);
}

export function getActiveParticleRoute(lab: LabState): ParticleRoute {
  if (lab.diagnoseMode && !lab.diagnoseSolved && lab.diagnoseSecret) {
    if (lab.diagnoseSecret === 'depth' || lab.diagnoseSecret === 'optical_flow' || lab.diagnoseSecret === 'video_loop') {
      return lab.diagnoseSecret;
    }
  }
  return lab.particleRoute;
}

export function mapBuildOptionToLabPatch(work: WorkRecord, buildId: string): Partial<LabState> | null {
  if (work.id === 'particle-mirror') {
    if (buildId === 'build-0') return { particleRoute: 'depth', bypassedParts: [] };
    if (buildId === 'build-1') return { particleRoute: 'optical_flow', bypassedParts: [] };
    if (buildId === 'build-2') return { particleRoute: 'video_loop', bypassedParts: ['p4'] };
  }
  if (work.id === 'mesh-projection') {
    if (buildId === 'build-0') return { meshVelocity: 'snap', bypassedParts: [] };
    if (buildId === 'build-1') return { meshVelocity: 'slow', bypassedParts: [] };
    if (buildId === 'build-2') return { meshVelocity: 'still', bypassedParts: ['depth-cam'] };
  }
  return null;
}

export function getMatchingBuildOptionId(work: WorkRecord, lab: LabState): string | null {
  if (work.id === 'particle-mirror') {
    const route = getActiveParticleRoute(lab);
    if (route === 'depth') return 'build-0';
    if (route === 'optical_flow') return 'build-1';
    return 'build-2';
  }
  if (work.id === 'moma-unsupervised') {
    const isLed = work.parts.find(p => p.id === 'projector')?.verdict === 'refuted';
    return isLed ? 'build-0' : 'build-1';
  }
  if (work.id === 'mesh-projection') {
    if (isPartBypassed(lab, 'depth-cam')) return 'build-2';
    return lab.meshVelocity === 'snap' ? 'build-0' : 'build-1';
  }
  return null;
}

export function evaluateLabStatus(work: WorkRecord, lab: LabState): LabEvaluation {
  // Check universal unplug/bypass failures first
  if (work.id === 'particle-mirror') {
    const route = getActiveParticleRoute(lab);
    if (isPartBypassed(lab, 'p5')) {
      return {
        headline: 'B3 controller unplugged · pixel refresh bus halted, LED wall dark',
        tone: 'warning',
        actionLabel: 'Reconnect all',
        actionType: 'restore_parts',
      };
    }
    if (isPartBypassed(lab, 'p3')) {
      return {
        headline: 'B2 LED matrix removed · controller runs with no emissive output',
        tone: 'warning',
        actionLabel: 'Reconnect all',
        actionType: 'restore_parts',
      };
    }
    if (isPartBypassed(lab, 'p4') && route !== 'video_loop') {
      return {
        headline: 'B1 sensor unplugged · no pose input reaches PCB, screen falls back to idle grain',
        tone: 'warning',
        actionLabel: 'Reconnect all',
        actionType: 'restore_parts',
      };
    }
    if (lab.diagnoseMode && !lab.diagnoseSolved) {
      if (lab.visitorAction === 'freeze') {
        return {
          headline:
            route === 'depth'
              ? 'Observe A1: silhouette stayed solid while visitor froze for 10 s'
              : route === 'optical_flow'
                ? 'Observe A1: silhouette collapsed into dark static once motion stopped'
                : 'Observe A1: on-screen figure kept gesturing while visitor stood frozen',
          tone: 'neutral',
        };
      }
      if (lab.visitorAction === 'step_out') {
        return {
          headline:
            route === 'video_loop'
              ? 'Observe A1: visitor left the room, yet figure keeps waving on its own'
              : 'Observe A1: screen cleared to dark grain when visitor stepped out',
          tone: 'neutral',
        };
      }
      return {
        headline: 'Hidden hardware active · try Freeze 10s or Step out, then pick your deduction',
        tone: 'neutral',
      };
    }
    if (route === 'depth') {
      if (lab.visitorAction === 'freeze') {
        return { headline: 'Depth mask locks silhouette steady at zero motion', tone: 'verified' };
      }
      if (lab.visitorAction === 'step_out') {
        return { headline: 'Depth threshold clears to idle grain with empty viewing zone', tone: 'neutral' };
      }
      return { headline: 'IR depth cone tracks limb silhouette live across B1 → B3 → B2 → A1', tone: 'neutral' };
    }
    if (route === 'optical_flow') {
      if (lab.visitorAction === 'freeze') {
        return { headline: 'Zero pixel velocity · optical flow dissolves silhouette back into dark noise', tone: 'warning' };
      }
      if (lab.visitorAction === 'step_out') {
        return { headline: 'Empty frame produces zero motion vectors', tone: 'neutral' };
      }
      return { headline: 'Optical flow trails fast hand motion, leaving static torso dimmer', tone: 'neutral' };
    }
    return {
      headline:
        lab.visitorAction === 'step_out'
          ? 'Visitor stepped out, yet pre-rendered loop keeps waving independently'
          : 'Pre-rendered playback ignores live visitor pose and sensor input',
      tone: 'warning',
    };
  }

  if (work.id === 'moma-unsupervised') {
    const isLed = work.parts.find(p => p.id === 'projector')?.verdict === 'refuted';
    if (isPartBypassed(lab, 'projector')) {
      return {
        headline: isLed
          ? 'B1 LED array powered off · recessed Gund Lobby wall goes dark'
          : 'B1 ceiling projector powered off · alcove wall shows bare matte white',
        tone: 'warning',
        actionLabel: 'Restore power',
        actionType: 'restore_parts',
      };
    }
    if (!isLed) {
      if (lab.visitorDistanceM < 1.35) {
        return {
          headline: `Visitor blocks ceiling beam at ${lab.visitorDistanceM.toFixed(1)} m · dark shadow falls onto artwork`,
          tone: 'warning',
          actionLabel: 'No shadow in room → Overturn to LED wall',
          actionType: 'overturn_moma_led',
        };
      }
      if (lab.ambientLux === 'daylight') {
        return {
          headline: `Daylight washes out front projection at ${lab.visitorDistanceM.toFixed(1)} m · drag visitor under 1.3 m to test shadow`,
          tone: 'warning',
          actionLabel: 'Overturn to LED wall',
          actionType: 'overturn_moma_led',
        };
      }
      return {
        headline: `Ceiling projection cone clear at ${lab.visitorDistanceM.toFixed(1)} m · walk visitor closer to test cast shadow`,
        tone: 'neutral',
      };
    }
    return {
      headline:
        lab.visitorDistanceM < 1.35
          ? `Self-emissive LED wall at ${lab.visitorDistanceM.toFixed(1)} m · zero visitor shadow, crisp daylight luminance`
          : `Verified modular LED wall · full saturation maintained in ${lab.ambientLux === 'daylight' ? 'lobby daylight' : 'dim gallery'}`,
      tone: 'verified',
    };
  }

  if (work.id === 'mesh-projection') {
    const tx = Math.round(lab.scrimTransmittance * 100);
    if (isPartBypassed(lab, 'projector')) {
      return {
        headline: 'A1 ceiling projector off · hanging scrim and floor pool both go dark',
        tone: 'warning',
        actionLabel: 'Restore power',
        actionType: 'restore_parts',
      };
    }
    if (isPartBypassed(lab, 'depth-cam')) {
      return {
        headline: `B1 camera off · projection runs passive loop with ${tx}% light spilling to floor`,
        tone: 'warning',
        actionLabel: 'Reconnect sensor',
        actionType: 'restore_parts',
      };
    }
    if (lab.meshVelocity === 'snap') {
      return {
        headline: `Fast snap boosts TouchDesigner feedback trails · ${tx}% transmitted beam lights A3 floor`,
        tone: 'verified',
      };
    }
    return {
      headline: `Scrim passes ${tx}% light to A3 floor · ${100 - tx}% scatters onto hanging mesh`,
      tone: 'neutral',
    };
  }

  if (work.id === 'vangogh-straw-hat') {
    const hiddenCount = lab.hiddenLayers.length + (5 - lab.layerStep);
    if (lab.viewDistanceCm <= 65) {
      return {
        headline: `${lab.viewDistanceCm} cm close inspection · unblended green, ochre, and vermilion strokes stay separate`,
        tone: 'neutral',
      };
    }
    if (lab.viewDistanceCm >= 180) {
      return {
        headline: `${(lab.viewDistanceCm / 100).toFixed(1)} m gallery distance · complementary marks fuse optically into luminous skin`,
        tone: 'verified',
      };
    }
    if (hiddenCount > 0) {
      return {
        headline: `Showing ${Math.max(1, lab.layerStep - lab.hiddenLayers.length)} of 5 paint layers · scrub distance or toggle layers`,
        tone: 'neutral',
      };
    }
    return {
      headline: `${(lab.viewDistanceCm / 100).toFixed(1)} m viewing distance · drag loupe or peel layers 1 → 5`,
      tone: 'neutral',
    };
  }

  // Generic custom upload evaluation
  if (lab.bypassedParts.length > 0) {
    const names = work.parts
      .filter(p => lab.bypassedParts.includes(p.id))
      .map(p => `${p.code} ${p.name}`)
      .join(', ');
    return {
      headline: `Simulated removal: ${names} disabled · downstream elements lose input`,
      tone: 'warning',
      actionLabel: 'Restore all',
      actionType: 'restore_parts',
    };
  }
  return {
    headline: 'Select any component to trace dependencies or simulate removing it',
    tone: 'neutral',
  };
}
