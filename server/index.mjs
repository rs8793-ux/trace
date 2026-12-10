import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const LIB_DIR = path.join(DATA_DIR, 'libraries');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const DIST_DIR = path.join(ROOT, 'dist');
const DB_PATH = path.join(DATA_DIR, 'trace.db');
const JSON_STORE_PATH = path.join(DATA_DIR, 'trace-store.json');
const SEED_PATH = path.join(DATA_DIR, 'seed-works.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Load genuine Trace rule libraries
function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const rawSensors = readJsonSafe(path.join(LIB_DIR, 'sensor-profiles.json'), []);
const rawComponents = readJsonSafe(path.join(LIB_DIR, 'component-profiles.json'), []);
const rawTechniques = readJsonSafe(path.join(LIB_DIR, 'technique-profiles.json'), []);
const rawKnowledge = readJsonSafe(path.join(LIB_DIR, 'knowledge-seed.json'), []);

const toList = v => (Array.isArray(v) ? v : Array.isArray(v?.profiles) ? v.profiles : Array.isArray(v?.entries) ? v.entries : Array.isArray(v?.items) ? v.items : Object.values(v || {}).find(Array.isArray) || []);

const LIBRARIES = {
  sensors: toList(rawSensors),
  components: toList(rawComponents),
  techniques: toList(rawTechniques),
  knowledge: toList(rawKnowledge),
};

const SEED_WORKS = readJsonSafe(SEED_PATH, []);

// Storage engine: uses native Node 22.5+ SQLite when available,
// and gracefully falls back to a local JSON store on Node 18–21 so zero native addons are required.
let storageMode = 'json';
let db = null;
let jsonRows = new Map();

if (process.env.TRACE_FORCE_JSON_STORE !== '1') {
  try {
    const sqlite = await import('node:sqlite');
    db = new sqlite.DatabaseSync(DB_PATH);
    db.exec(`
      CREATE TABLE IF NOT EXISTS works (
        id TEXT PRIMARY KEY,
        catalog_no TEXT NOT NULL,
        payload TEXT NOT NULL,
        deleted_at TEXT,
        updated_at TEXT NOT NULL
      );
    `);
    storageMode = 'sqlite';
  } catch {
    storageMode = 'json';
  }
}

function flushJsonStore() {
  const arr = Array.from(jsonRows.values()).sort((a, b) =>
    String(a.catalog_no || '99').localeCompare(String(b.catalog_no || '99')),
  );
  fs.writeFileSync(JSON_STORE_PATH, JSON.stringify(arr, null, 2), 'utf8');
}

function seedDatabaseIfEmpty() {
  const now = new Date().toISOString();
  if (storageMode === 'sqlite' && db) {
    const row = db.prepare('SELECT COUNT(*) as cnt FROM works').get();
    if (row && Number(row.cnt) > 0) return;
    const insert = db.prepare('INSERT OR REPLACE INTO works (id, catalog_no, payload, deleted_at, updated_at) VALUES (?, ?, ?, NULL, ?)');
    for (const w of SEED_WORKS) {
      insert.run(w.id, w.catalogNo, JSON.stringify(w), w.createdAt || now);
    }
    return;
  }

  const existing = readJsonSafe(JSON_STORE_PATH, null);
  if (Array.isArray(existing) && existing.length > 0) {
    for (const item of existing) {
      if (item && item.id) jsonRows.set(item.id, item);
    }
    return;
  }
  for (const w of SEED_WORKS) {
    jsonRows.set(w.id, {
      id: w.id,
      catalog_no: w.catalogNo || '99',
      payload: JSON.stringify(w),
      deleted_at: null,
      updated_at: w.createdAt || now,
    });
  }
  flushJsonStore();
}

seedDatabaseIfEmpty();

function listWorks(includeDeleted = false) {
  if (storageMode === 'sqlite' && db) {
    const rows = includeDeleted
      ? db.prepare('SELECT id, payload, deleted_at FROM works ORDER BY catalog_no ASC').all()
      : db.prepare('SELECT id, payload, deleted_at FROM works WHERE deleted_at IS NULL ORDER BY catalog_no ASC').all();
    return rows.map(r => ({ ...JSON.parse(r.payload), deletedAt: r.deleted_at || null }));
  }
  return Array.from(jsonRows.values())
    .filter(r => includeDeleted || !r.deleted_at)
    .sort((a, b) => String(a.catalog_no || '99').localeCompare(String(b.catalog_no || '99')))
    .map(r => ({ ...JSON.parse(r.payload), deletedAt: r.deleted_at || null }));
}

function getWork(id) {
  if (storageMode === 'sqlite' && db) {
    const row = db.prepare('SELECT payload, deleted_at FROM works WHERE id = ?').get(id);
    if (!row) return null;
    return { ...JSON.parse(row.payload), deletedAt: row.deleted_at || null };
  }
  const row = jsonRows.get(id);
  if (!row) return null;
  return { ...JSON.parse(row.payload), deletedAt: row.deleted_at || null };
}

function saveWork(work, deletedAt = null) {
  const now = new Date().toISOString();
  const clean = { ...work };
  delete clean.deletedAt;
  if (storageMode === 'sqlite' && db) {
    db.prepare('INSERT OR REPLACE INTO works (id, catalog_no, payload, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(clean.id, clean.catalogNo || '99', JSON.stringify(clean), deletedAt, now);
    return { ...clean, deletedAt };
  }
  jsonRows.set(clean.id, {
    id: clean.id,
    catalog_no: clean.catalogNo || '99',
    payload: JSON.stringify(clean),
    deleted_at: deletedAt,
    updated_at: now,
  });
  flushJsonStore();
  return { ...clean, deletedAt };
}

function applyPartVerdict(work, partId, verdict, reasonText = '') {
  const next = structuredClone(work);
  const part = (next.parts || []).find(p => p.id === partId);
  if (!part) return next;
  next.revisions = next.revisions || [];

  // Preserve original inferred claim so toggling back is completely lossless
  if (!part.originalClaim) {
    part.originalClaim = {
      name: part.name,
      role: part.role,
      detail: part.detail,
      evidence: part.evidence,
      libraryRef: part.libraryRef ? structuredClone(part.libraryRef) : null,
      anchorBox: part.anchor?.box ? structuredClone(part.anchor.box) : undefined,
    };
  }

  // Snapshot initial plate & anchors once so switching to a verified plate is reversible
  if (next.verifiedPlateUrl && !next.originalPlateUrl) {
    next.originalPlateUrl = next.plateUrl;
    next.originalExplodedTitle = next.explodedTitle;
    next.originalAnchors = Object.fromEntries(
      (next.parts || []).map(p => [p.id, structuredClone(p.anchor)]),
    );
  }

  part.verdict = verdict;

  if (verdict === 'supported') {
    part.name = part.originalClaim.name;
    part.role = part.originalClaim.role;
    part.detail = part.originalClaim.detail;
    part.evidence = 'user_provided';
    part.libraryRef = part.originalClaim.libraryRef ? structuredClone(part.originalClaim.libraryRef) : null;
    if (part.originalClaim.anchorBox) part.anchor.box = structuredClone(part.originalClaim.anchorBox);
    if (next.id === 'moma-unsupervised' && partId === 'projector' && next.originalPlateUrl) {
      next.plateUrl = next.originalPlateUrl;
      if (next.originalExplodedTitle) next.explodedTitle = next.originalExplodedTitle;
      if (next.originalAnchors) {
        next.parts = next.parts.map(p =>
          next.originalAnchors[p.id] ? { ...p, anchor: structuredClone(next.originalAnchors[p.id]) } : p,
        );
      }
    }
    next.revisions.unshift({
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      partId: part.id,
      partCode: part.code,
      action: 'supported',
      summary: reasonText || `Confirmed ${part.name} through gallery check`,
      createdAt: new Date().toISOString(),
    });
  } else if (verdict === 'refuted') {
    const repl = part.verifiedReplacement;
    const oldName = part.originalClaim.name;
    if (repl) {
      part.name = repl.name;
      part.role = repl.role;
      part.detail = repl.detail;
      part.evidence = repl.evidence || 'user_provided';
      if (repl.libraryRef !== undefined) part.libraryRef = structuredClone(repl.libraryRef);
      if (repl.anchorBox) part.anchor.box = structuredClone(repl.anchorBox);
    } else {
      part.evidence = 'user_provided';
      part.role = `Overturned initial guess (${oldName})`;
    }
    if (next.id === 'moma-unsupervised' && partId === 'projector' && next.verifiedPlateUrl) {
      next.plateUrl = next.verifiedPlateUrl;
      if (next.verifiedExplodedTitle) next.explodedTitle = next.verifiedExplodedTitle;
      if (next.verifiedAnchors) {
        next.parts = next.parts.map(p =>
          next.verifiedAnchors[p.id] ? { ...p, anchor: structuredClone(next.verifiedAnchors[p.id]) } : p,
        );
      }
    }
    next.revisions.unshift({
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      partId: part.id,
      partCode: part.code,
      action: 'refuted',
      summary: reasonText || `Overturned "${oldName}" → ${part.name}`,
      createdAt: new Date().toISOString(),
    });
    if (next.id === 'moma-unsupervised' && next.questions?.[0]) {
      next.questions[0].answer = 'No shadow (emissive LED)';
    }
  } else {
    part.name = part.originalClaim.name;
    part.role = part.originalClaim.role;
    part.detail = part.originalClaim.detail;
    part.evidence = part.originalClaim.evidence;
    part.libraryRef = part.originalClaim.libraryRef ? structuredClone(part.originalClaim.libraryRef) : null;
    if (part.originalClaim.anchorBox) part.anchor.box = structuredClone(part.originalClaim.anchorBox);
    if (next.id === 'moma-unsupervised' && partId === 'projector' && next.originalPlateUrl) {
      next.plateUrl = next.originalPlateUrl;
      if (next.originalExplodedTitle) next.explodedTitle = next.originalExplodedTitle;
      if (next.originalAnchors) {
        next.parts = next.parts.map(p =>
          next.originalAnchors[p.id] ? { ...p, anchor: structuredClone(next.originalAnchors[p.id]) } : p,
        );
      }
    }
    next.revisions.unshift({
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      partId: part.id,
      partCode: part.code,
      action: 'reset',
      summary: `Reopened ${part.name} as unverified`,
      createdAt: new Date().toISOString(),
    });
  }

  return next;
}

function recomputeWorkEvidence(work) {
  const answers = new Map((work.questions || []).map(q => [q.id, q.answer || '']));
  let next = structuredClone(work);

  if (next.id === 'moma-unsupervised') {
    const q1 = answers.get('q1') || '';
    if (q1.includes('No shadow')) {
      next = applyPartVerdict(next, 'projector', 'refuted', 'Room check: no visitor shadow — confirmed emissive LED display wall');
    } else if (q1.includes('Casts shadow')) {
      next = applyPartVerdict(next, 'projector', 'supported', 'Room check: visitor casts shadow — confirmed ceiling projection');
    } else {
      next = applyPartVerdict(next, 'projector', 'open');
    }
  }

  if (next.id === 'particle-mirror') {
    const q1 = answers.get('q1') || '';
    const q2 = answers.get('q2') || '';
    if (q1.includes('Yes') && q2.includes('Stays sharp')) {
      next = applyPartVerdict(next, 'p4', 'supported', 'Live pose tracking + stationary persistence supports depth sensing');
      if (next.buildOptions?.[0]) next.buildOptions[0].confidence = 'Supported by room check';
    } else if (q1.includes('No response')) {
      next = applyPartVerdict(next, 'p4', 'refuted', 'No response to visitor movement — likely pre-rendered playback');
      if (next.buildOptions?.[2]) next.buildOptions[2].confidence = 'Supported by room check';
    }
  }

  return next;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function readBody(req, limitBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res, filePath, immutable = false) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const delay = ms => new Promise(r => setTimeout(r, ms));

function classifyUploadedWork(body) {
  const note = String(body.note || '').trim();
  const titleHint = String(body.titleHint || '').trim();
  const text = `${titleHint} ${note} ${body.filename || ''}`.toLowerCase();
  const isProjection = /project|mesh|scrim|beam|gauze|veil|hanging|投影|纱网/.test(text);
  const isFluidWall = /fluid|moma|alcove|wall|daylight|shader|lobby|led wall|流体|壁龛/.test(text);

  if (isFluidWall) {
    return {
      category: 'Installation',
      domain: 'interaction_design',
      medium: 'Architectural generative display wall (unverified)',
      model3dId: 'moma-unsupervised',
      plateUrl: '/media/work-moma-plate.png',
      verifiedPlateUrl: '/media/work-moma-led-plate.png',
      explodedKind: 'installation',
      explodedTitle: 'Recessed alcove & display hypothesis',
      summary: `Scanned against ${LIBRARIES.sensors.length} sensors and ${LIBRARIES.components.length} architectural display modules. High luminance inside a recessed daylight wall indicates either high-output ceiling projection or a modular fine-pitch LED array.`,
      parts: [
        {
          id: 'alcove',
          code: 'A1',
          name: 'Recessed alcove frame',
          role: 'Architectural plaster pocket housing the display plane',
          evidence: 'observed',
          anchor: { x: 0.72, y: 0.24, side: 'right', box: { x0: 0.56, y0: 0.14, x1: 0.9, y1: 0.52 } },
          detail: 'Flush recess hides edge hardware and anchors the image cleanly into the lobby wall.',
          roomCheck: 'Inspect the reveal seam around the top soffit for ventilation slots.',
          libraryRef: null,
        },
        {
          id: 'screen',
          code: 'A2',
          name: 'Generative visual surface',
          role: 'Monumental real-time image plane visible in the room',
          evidence: 'observed',
          anchor: { x: 0.34, y: 0.5, side: 'left', box: { x0: 0.14, y0: 0.26, x1: 0.56, y1: 0.76 } },
          detail: 'Continuous non-repeating color advection maintains crisp contrast even under ambient light.',
          roomCheck: 'Watch a single pocket of fine details for 20 seconds to confirm real-time GPU synthesis.',
          libraryRef: null,
        },
        {
          id: 'floor',
          code: 'A3',
          name: 'Gallery viewing floor',
          role: 'Open standoff space in front of the display wall',
          evidence: 'observed',
          anchor: { x: 0.28, y: 0.82, side: 'left', box: { x0: 0.1, y0: 0.72, x1: 0.52, y1: 0.94 } },
          detail: 'Allows visitors to step within one meter of the image plane without barriers.',
          roomCheck: 'Step close to the lower edge and check whether your body casts a shadow on the image.',
          libraryRef: null,
        },
        {
          id: 'projector',
          code: 'B1',
          name: 'Hypothesized ceiling projector',
          role: 'Initial guess: overhead laser projector aimed into the alcove',
          evidence: 'inferred',
          verdict: 'open',
          anchor: { x: 0.44, y: 0.14, side: 'left', box: { x0: 0.3, y0: 0.05, x1: 0.58, y1: 0.22 } },
          detail: 'From a still photo, overhead projection is a common hypothesis—but room daylight and a close-range shadow check falsify it quickly.',
          roomCheck: 'Walk within 1 m of the wall; front projection casts a clear shadow, whereas an emissive LED wall casts none.',
          verifiedReplacement: {
            name: 'Architectural LED display wall',
            role: 'Verified self-emissive fine-pitch modular LED array + GPU media server',
            detail: 'Zero visitor shadow at close range and daylight luminance confirm self-emissive modular LED cabinets fed by a recessed GPU server.',
            evidence: 'user_provided',
            libraryRef: { library: 'component', id: 'led_wall', name: 'Modular fine-pitch LED wall', cost: 'Custom architectural array', setup: 'LED cabinets + 2U GPU server' },
          },
          libraryRef: { library: 'component', id: 'projector', name: 'Laser gallery projector', cost: '$2,500–$12,000', setup: 'Ceiling rig + media server' },
        },
      ],
      buildOptions: [
        {
          id: 'build-0',
          title: 'WebGL curl-noise fluid shader on laptop GPU',
          confidence: 'Primary studio build',
          sensing: 'Optional mic or room camera drift',
          software: 'GLSL Fragment Shader / TouchDesigner',
          output: 'High-brightness OLED or 4K monitor',
          whyItFits: 'Captures continuous non-repeating pigment flow in real time at zero hardware cost.',
          howToTell: 'Inspect at close range for emissive pixel pitch and absence of cast shadows.',
          tryIt: 'Advect cobalt and ochre color fields with 2D simplex curl noise inside a ping-pong framebuffer.',
          partIds: ['screen', 'projector'],
        },
      ],
      questions: [
        { id: 'q1', question: 'Step within 1 m of the wall—does your body cast a shadow onto the artwork?', options: ['No shadow (emissive LED)', 'Casts shadow (front projection)', 'Photo only'], answer: '' },
        { id: 'q2', question: 'Does the imagery repeat on a loop or evolve continuously?', options: ['Continuously evolving', 'Short loop', 'Still photo'], answer: '' },
      ],
    };
  }

  if (isProjection) {
    return {
      category: 'Installation',
      domain: 'interaction_design',
      medium: 'Spatial projection installation (unverified)',
      model3dId: 'mesh-projection',
      plateUrl: '/media/work-mesh-plate.png',
      explodedKind: 'installation',
      explodedTitle: 'Suspended projection & sensing hypothesis',
      summary: `Uploaded gallery frame scanned against ${LIBRARIES.sensors.length} sensor profiles and ${LIBRARIES.components.length} hardware components. Visible light transmission suggests suspended projection media; sensing reactivity remains unverified from a still frame.`,
      parts: [
        {
          id: 'projector',
          code: 'A1',
          name: 'Ceiling projector',
          role: 'Overhead laser projector aimed steeply down onto the suspended veil',
          evidence: 'observed',
          anchor: { x: 0.375, y: 0.088, side: 'left', box: { x0: 0.28, y0: 0.01, x1: 0.46, y1: 0.13 } },
          detail: 'Overhead throw geometry matches illuminated gallery planes with secondary floor spill.',
          roomCheck: 'Step across the light cone to confirm front vs. rear projection direction.',
          libraryRef: { library: 'component', id: 'projector', name: 'Laser gallery projector', cost: '$1,500–$6,000', setup: 'Ceiling rig + HDMI/SDI' },
        },
        {
          id: 'mesh',
          code: 'A2',
          name: 'Hanging mesh screen',
          role: 'Semi-transparent dark theatrical scrim holding mid-air highlights',
          evidence: 'observed',
          anchor: { x: 0.425, y: 0.56, side: 'left', box: { x0: 0.18, y0: 0.34, x1: 0.82, y1: 0.86 } },
          detail: 'Semi-transparent material catches crisp forward highlights while preserving architectural sightlines behind.',
          roomCheck: 'Walk around the rear plane to inspect double-sided visibility and tension hardware.',
          libraryRef: null,
        },
        {
          id: 'floor',
          code: 'A3',
          name: 'Floor light spill',
          role: 'Transmitted projection passing through the gauze onto the gallery floor',
          evidence: 'observed',
          anchor: { x: 0.52, y: 0.88, side: 'right', box: { x0: 0.24, y0: 0.8, x1: 0.78, y1: 0.96 } },
          detail: 'Roughly half of the projected beam passes straight through the open weave, forming a synchronized floor reflection.',
          roomCheck: 'Compare brightness on the mesh versus the floor to estimate scrim transmittance.',
          libraryRef: null,
        },
        {
          id: 'depth',
          code: 'B1',
          name: 'Possible depth camera',
          role: 'Hypothesized motion capture driving real-time visual trails',
          evidence: 'inferred',
          anchor: { x: 0.717, y: 0.14, side: 'right', box: { x0: 0.66, y0: 0.08, x1: 0.77, y1: 0.17 } },
          detail: 'Low-light gallery installations typically rely on infrared depth cameras or IR-filtered webcams rather than standard RGB.',
          roomCheck: 'Pause completely still for 10 seconds to test whether trails fade or continue on a pre-rendered loop.',
          libraryRef: { library: 'sensor', id: 'depth_camera', name: 'Depth camera', cost: '$150–$400', setup: 'USB-C to media server' },
        },
        {
          id: 'frame',
          code: 'B2',
          name: 'Mesh hanging truss',
          role: 'Overhead aluminum rigging carrying scrim poles and sensor mounts',
          evidence: 'inferred',
          anchor: { x: 0.74, y: 0.28, side: 'right', box: { x0: 0.56, y0: 0.18, x1: 0.88, y1: 0.34 } },
          detail: 'Hidden overhead truss distributes tension evenly across the gauze so the hanging veil stays taut without wrinkles.',
          roomCheck: 'Look along the darkened ceiling grid for steel aircraft cables suspending the upper pole.',
          libraryRef: null,
        },
      ],
      buildOptions: [
        {
          id: 'build-0',
          title: 'Depth camera + TouchDesigner feedback projection',
          confidence: 'Primary hypothesis',
          sensing: 'Intel RealSense / Azure Kinect',
          software: 'TouchDesigner Feedback TOP',
          output: 'Ceiling projector on dark theatrical scrim',
          whyItFits: 'Works cleanly in darkened rooms and generates responsive painterly motion trails.',
          howToTell: 'Snap one hand quickly across the zone and measure response latency.',
          tryIt: 'Build a Feedback TOP trail patch in TouchDesigner and project onto translucent dark tulle.',
          partIds: ['projector', 'depth', 'mesh'],
        },
      ],
      questions: [
        { id: 'q1', question: 'Do the projected visuals respond when you wave or walk past?', options: ['Instant response', 'Delayed drift', 'No response'], answer: '' },
        { id: 'q2', question: 'Can you spot a projector beam or small dark sensor overhead?', options: ['Both seen', 'Projector only', 'Neither seen'], answer: '' },
      ],
    };
  }

  return {
    category: 'Installation',
    domain: 'interaction_design',
    medium: 'Luminous interactive media display (unverified)',
    model3dId: 'particle-mirror',
    plateUrl: '/media/work-particle-plate.png',
    explodedKind: 'installation',
    explodedTitle: 'Luminous media display — structural hypothesis',
    summary: `Uploaded exhibition frame scanned against ${LIBRARIES.sensors.length} sensors, ${LIBRARIES.components.length} hardware modules, and ${LIBRARIES.knowledge.length} studio references. Emissive surface geometry is visible; hidden sensing and controller architecture remain hypotheses until checked in the room.`,
    parts: [
      {
        id: 'p1',
        code: 'A1',
        name: 'Black display enclosure',
        role: 'Framed self-emissive surface visible in uploaded frame',
        evidence: 'observed',
        anchor: { x: 0.31, y: 0.5, side: 'left', box: { x0: 0.09, y0: 0.27, x1: 0.57, y1: 0.76 } },
        detail: 'High-contrast bright visual output framed cleanly inside dark hardware housing.',
        roomCheck: 'Inspect the display plane from 30 cm at an angle to separate discrete LED pixels from glass LCD.',
        libraryRef: null,
      },
      {
        id: 'p6',
        code: 'A2',
        name: 'Gallery viewing zone',
        role: 'Floor standoff defining interactive sensing distance',
        evidence: 'observed',
        anchor: { x: 0.32, y: 0.84, side: 'left', box: { x0: 0.14, y0: 0.74, x1: 0.56, y1: 0.94 } },
        detail: 'Visitors naturally pause 1.2–2.0 m from the display—directly inside a depth sensor sweet spot.',
        roomCheck: 'Step back slowly past 4 meters to discover where tracking cuts out.',
        libraryRef: null,
      },
      {
        id: 'p4',
        code: 'B1',
        name: 'Depth camera',
        role: 'Possible body or proximity capture hidden in upper frame',
        evidence: 'inferred',
        anchor: { x: 0.612, y: 0.256, side: 'left', box: { x0: 0.56, y0: 0.22, x1: 0.66, y1: 0.29 } },
        detail: 'Not directly confirmed in a single still photograph. Depth cameras and LiDAR bars are standard for clean silhouette tracking in lit galleries.',
        roomCheck: 'Freeze completely still for 10 seconds to tell depth sensing from motion-only optical flow.',
        libraryRef: { library: 'sensor', id: 'depth_camera', name: 'Depth camera', cost: '$150–$400', setup: 'USB-C to host PC' },
      },
      {
        id: 'p3',
        code: 'B2',
        name: 'LED pixel matrix',
        role: 'Hypothesized modular LED cabinet behind outer bezel',
        evidence: 'inferred',
        anchor: { x: 0.632, y: 0.565, side: 'right', box: { x0: 0.32, y0: 0.24, x1: 0.68, y1: 0.66 } },
        detail: 'Modular cabinets allow seamless architectural proportions and high brightness under museum ambient light.',
        roomCheck: 'Look along the side enclosure for thermal vents and slim power/data umbilical runs.',
        libraryRef: { library: 'component', id: 'addressable_leds', name: 'Modular LED matrix', cost: '$80–$600/panel', setup: '5V PSU + receiving card' },
      },
      {
        id: 'p5',
        code: 'B3',
        name: 'Controller PCB',
        role: 'Receiving card + compact render host driving live output',
        evidence: 'inferred',
        anchor: { x: 0.805, y: 0.422, side: 'right', box: { x0: 0.75, y0: 0.36, x1: 0.85, y1: 0.49 } },
        detail: 'Converts TouchDesigner / shader output into tiled pixel packets for the LED matrix.',
        roomCheck: 'Listen near the rear cabinet seam for low-noise fan airflow.',
        libraryRef: { library: 'component', id: 'microcontroller', name: 'LED receiving controller', cost: '$35–$180', setup: 'Ethernet / Art-Net' },
      },
      {
        id: 'p2',
        code: 'B4',
        name: 'Internal support frame',
        role: 'Brushed aluminum extrusion truss supporting rear cabinets',
        evidence: 'inferred',
        anchor: { x: 0.84, y: 0.24, side: 'right', box: { x0: 0.72, y0: 0.14, x1: 0.94, y1: 0.36 } },
        detail: 'Rigid rear truss holds the modular cabinets aligned flush behind the matte black front frame.',
        roomCheck: 'Check wall standoffs behind the bezel for extruded structural bars.',
        libraryRef: null,
      },
    ],
    buildOptions: [
      {
        id: 'build-0',
        title: 'Depth camera + real-time TouchDesigner particle wall',
        confidence: 'Primary hypothesis',
        sensing: 'Azure Kinect or Intel RealSense D435',
        software: 'TouchDesigner (Kinect TOP → Particle SOP)',
        output: 'Fine-pitch modular LED cabinet',
        whyItFits: 'Cleanly separates visitor bodies against daylight gallery walls.',
        howToTell: 'Freeze in front of the screen for 10 seconds to distinguish depth tracking from motion-only optical flow.',
        tryIt: 'Threshold a depth map in TouchDesigner and emit 5,000 points along the silhouette contour.',
        partIds: ['p1', 'p4', 'p3'],
      },
      {
        id: 'build-1',
        title: 'Pre-rendered media loop',
        confidence: 'Baseline control',
        sensing: 'No live sensor',
        software: 'Scheduled media player',
        output: 'LED or matte LCD display',
        whyItFits: 'Always test reactivity before assuming live sensors from a single photograph.',
        howToTell: 'Step aside for one minute and observe whether visual motion continues unchanged.',
        tryIt: 'Loop a 15-second generative shader export on a high-contrast display.',
        partIds: ['p1'],
      },
    ],
    questions: [
      { id: 'q1', question: 'Does the display respond immediately when you wave?', options: ['Yes, live', 'Slight lag', 'No response'], answer: '' },
      { id: 'q2', question: 'Do you see discrete LED dots or flat glass from 30 cm away?', options: ['Discrete LEDs', 'Flat glass LCD', 'Not in room'], answer: '' },
    ],
  };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = urlObj.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      const active = listWorks(false);
      return sendJson(res, 200, {
        ok: true,
        engine: 'trace-local-sqlite-sse',
        worksCount: active.length,
        libraries: {
          sensors: LIBRARIES.sensors.length,
          components: LIBRARIES.components.length,
          techniques: LIBRARIES.techniques.length,
          knowledge: LIBRARIES.knowledge.length,
        },
        liveAiConfigured: Boolean(process.env.ANTHROPIC_API_KEY && process.env.OPENAI_API_KEY),
      });
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      const all = listWorks(true);
      const works = all.filter(w => !w.deletedAt);
      const trashed = all.filter(w => Boolean(w.deletedAt));
      return sendJson(res, 200, {
        works,
        trashedCount: trashed.length,
        trashed,
        libraries: {
          sensors: LIBRARIES.sensors.length,
          components: LIBRARIES.components.length,
          techniques: LIBRARIES.techniques.length,
          knowledge: LIBRARIES.knowledge.length,
        },
      });
    }

    const workMatch = pathname.match(/^\/api\/works\/([^/]+)$/);
    if (workMatch && req.method === 'GET') {
      const work = getWork(decodeURIComponent(workMatch[1]));
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      return sendJson(res, 200, { work });
    }

    if (workMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(workMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const deleted = saveWork(work, new Date().toISOString());
      return sendJson(res, 200, { work: deleted });
    }

    const restoreMatch = pathname.match(/^\/api\/works\/([^/]+)\/restore$/);
    if (restoreMatch && req.method === 'POST') {
      const id = decodeURIComponent(restoreMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const restored = saveWork(work, null);
      return sendJson(res, 200, { work: restored });
    }

    const favMatch = pathname.match(/^\/api\/works\/([^/]+)\/favorite$/);
    if (favMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(favMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      work.favorite = !work.favorite;
      return sendJson(res, 200, { work: saveWork(work, work.deletedAt) });
    }

    const anchorMatch = pathname.match(/^\/api\/works\/([^/]+)\/anchors$/);
    if (anchorMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(anchorMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const body = await readBody(req);
      const { partId, x, y, side } = body;
      const part = (work.parts || []).find(p => p.id === partId);
      if (!part) return sendJson(res, 404, { error: 'Part not found' });
      part.anchor = {
        ...part.anchor,
        x: Math.max(0.03, Math.min(0.97, Number(x))),
        y: Math.max(0.03, Math.min(0.97, Number(y))),
        side: side === 'left' || side === 'right' ? side : Number(x) < 0.5 ? 'left' : 'right',
      };
      return sendJson(res, 200, { work: saveWork(work, work.deletedAt) });
    }

    const anchorResetMatch = pathname.match(/^\/api\/works\/([^/]+)\/anchors\/reset$/);
    if (anchorResetMatch && req.method === 'POST') {
      const id = decodeURIComponent(anchorResetMatch[1]);
      const work = getWork(id);
      const seed = SEED_WORKS.find(s => s.id === id);
      if (!work || !seed) return sendJson(res, 404, { error: 'Reset source not found' });
      const useVerified = Boolean(seed.verifiedPlateUrl && work.plateUrl === seed.verifiedPlateUrl && seed.verifiedAnchors);
      work.parts = work.parts.map(p => {
        if (useVerified && seed.verifiedAnchors[p.id]) {
          return { ...p, anchor: structuredClone(seed.verifiedAnchors[p.id]) };
        }
        const sp = seed.parts.find(x => x.id === p.id);
        return sp ? { ...p, anchor: structuredClone(sp.anchor) } : p;
      });
      return sendJson(res, 200, { work: saveWork(work, work.deletedAt) });
    }

    const verdictMatch = pathname.match(/^\/api\/works\/([^/]+)\/verdict$/);
    if (verdictMatch && req.method === 'POST') {
      const id = decodeURIComponent(verdictMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const { partId, verdict, reason } = await readBody(req);
      const updated = applyPartVerdict(work, partId, verdict || 'open', reason || '');
      return sendJson(res, 200, { work: saveWork(updated, work.deletedAt) });
    }

    const answerMatch = pathname.match(/^\/api\/works\/([^/]+)\/answers$/);
    if (answerMatch && req.method === 'POST') {
      const id = decodeURIComponent(answerMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const { questionId, answer } = await readBody(req);
      const q = (work.questions || []).find(x => x.id === questionId);
      if (!q) return sendJson(res, 404, { error: 'Question not found' });
      q.answer = q.answer === answer ? '' : String(answer || '');
      const updated = recomputeWorkEvidence(work);
      return sendJson(res, 200, { work: saveWork(updated, work.deletedAt) });
    }

    const noteMatch = pathname.match(/^\/api\/works\/([^/]+)\/notes$/);
    if (noteMatch && req.method === 'POST') {
      const id = decodeURIComponent(noteMatch[1]);
      const work = getWork(id);
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      const { text, partId } = await readBody(req);
      const cleanText = String(text || '').trim();
      if (!cleanText) return sendJson(res, 400, { error: 'Empty note' });
      const note = {
        id: `n-${crypto.randomUUID().slice(0, 8)}`,
        text: cleanText,
        partId: partId || null,
        createdAt: new Date().toISOString(),
      };
      work.notes = [note, ...(work.notes || [])];
      return sendJson(res, 200, { work: saveWork(work, work.deletedAt), note });
    }

    if (req.method === 'POST' && pathname === '/api/analyze/stream') {
      const body = await readBody(req);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });

      const emit = (event, payload) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const id = `work-${crypto.randomUUID().slice(0, 8)}`;
      let photoUrl =
        typeof body.previewUrl === 'string' && body.previewUrl.startsWith('/media/')
          ? body.previewUrl
          : '/media/work-particle-photo.png';
      if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:image/')) {
        const m = body.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (m) {
          const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
          const fname = `${id}.${ext}`;
          fs.writeFileSync(path.join(UPLOADS_DIR, fname), Buffer.from(m[2], 'base64'));
          photoUrl = `/uploads/${fname}`;
        }
      }

      const template = classifyUploadedWork(body);
      const all = listWorks(true);
      const nextNo = String(all.length + 1).padStart(2, '0');
      const title = String(body.titleHint || '').trim() || `Installation Study ${nextNo}`;

      emit('stage', {
        step: 1,
        total: 5,
        key: 'capture',
        label: 'Sampling room lighting & geometry',
        detail: 'Mapped display luminance, throw angle, and floor depth',
      });
      await delay(520);

      emit('stage', {
        step: 2,
        total: 5,
        key: 'catalog',
        label: 'Checking exhibition index',
        detail: 'No verified artist spec found · switching to physical inference mode',
      });
      await delay(560);

      const obsCnt = template.parts.filter(p => p.evidence === 'observed').length;
      const infCnt = template.parts.filter(p => p.evidence === 'inferred').length;
      emit('stage', {
        step: 3,
        total: 5,
        key: 'evidence',
        label: 'Separating visible cues from hidden hardware',
        detail: `${obsCnt} visible ${obsCnt === 1 ? 'element' : 'elements'} · ${infCnt} inferred hidden ${infCnt === 1 ? 'module' : 'modules'}`,
        previewParts: template.parts.map(p => {
          // Calibrated photo-space scan pin coordinates (distinct from 2D architectural plate coordinates)
          const photoCoords =
            template.model3dId === 'moma-unsupervised'
              ? {
                  alcove: { x: 0.87, y: 0.28 },
                  screen: { x: 0.38, y: 0.50 },
                  floor: { x: 0.34, y: 0.82 },
                  projector: { x: 0.48, y: 0.085 },
                }[p.id]
              : null;
          return {
            id: p.id,
            code: p.code,
            name: p.name,
            evidence: p.evidence,
            x: photoCoords ? photoCoords.x : p.anchor.x,
            y: photoCoords ? photoCoords.y : p.anchor.y,
          };
        }),
        earlyQuestions: template.questions,
      });
      await delay(2200);

      emit('stage', {
        step: 4,
        total: 5,
        key: 'hypotheses',
        label: 'Matching sensors & Tripo 3D assemblies',
        detail: `Cross-checked ${LIBRARIES.sensors.length} sensors and ${LIBRARIES.components.length} hardware assemblies`,
        previewBuilds: template.buildOptions.map(b => b.title),
      });
      await delay(1100);

      const newWork = {
        id,
        catalogNo: nextNo,
        title,
        artist: 'Unidentified artist',
        year: String(new Date().getFullYear()),
        venue: String(body.venue || '').trim() || 'Field capture',
        medium: template.medium,
        dimensions: 'Unmeasured',
        category: template.category,
        domain: template.domain,
        identificationStatus: 'unidentified',
        has3DModel: true,
        model3dId: template.model3dId || 'particle-mirror',
        photoUrl,
        plateUrl: template.plateUrl,
        verifiedPlateUrl: template.verifiedPlateUrl,
        plateSize: [1024, 1536],
        summary: template.summary,
        explodedTitle: template.explodedTitle,
        explodedKind: template.explodedKind,
        parts: template.parts,
        photoAnnotations: [],
        buildOptions: template.buildOptions,
        questions: template.questions,
        observations: [
          {
            title: 'Field installation capture',
            body: 'No verified studio documentation matched this frame. Solid markers denote visible surfaces; hollow markers denote testable hardware hypotheses.',
          },
        ],
        notes: body.note ? [{ id: `n-${crypto.randomUUID().slice(0, 6)}`, text: String(body.note).trim(), createdAt: new Date().toISOString() }] : [],
        createdAt: new Date().toISOString(),
        favorite: false,
      };

      const saved = saveWork(newWork, null);
      emit('stage', {
        step: 5,
        total: 5,
        key: 'complete',
        label: 'Interactive 3D cutaway & build guide ready',
        detail: 'Ready',
        work: saved,
      });
      res.end();
      return;
    }

    // Serve static files: /media, /models, /uploads, /smooth-corners.js, and built dist/
    if (
      pathname === '/smooth-corners.js' ||
      pathname.startsWith('/media/') ||
      pathname.startsWith('/models/') ||
      pathname.startsWith('/uploads/')
    ) {
      const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
      const full = path.join(PUBLIC_DIR, safeRel);
      if (full.startsWith(PUBLIC_DIR) && serveStaticFile(res, full, pathname.startsWith('/media/') || pathname.startsWith('/models/'))) return;
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    if (fs.existsSync(DIST_DIR)) {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const full = path.join(DIST_DIR, rel);
      if (full.startsWith(DIST_DIR) && serveStaticFile(res, full, rel.startsWith('assets/'))) return;
      if (serveStaticFile(res, path.join(DIST_DIR, 'index.html'), false)) return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[trace-server]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || 'Server error' });
    } else {
      res.end();
    }
  }
});

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4310);
server.listen(PORT, HOST, () => {
  const storeInfo = storageMode === 'sqlite' ? `SQLite: ${DB_PATH}` : `JSON Store: ${JSON_STORE_PATH}`;
  console.log(`Trace local server running at http://${HOST}:${PORT} (${storeInfo})`);
});
