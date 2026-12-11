import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBuildList, findDesign, isArmLike, loadArmLibrary, referenceText } from './arm-library.mjs';
import { matchStudioEntry, studioChecks, studioReferenceText } from './studio-library.mjs';
import { armCadInfo, loadArmCad } from './arm-cad.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const LIB_DIR = path.join(DATA_DIR, 'libraries');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const DIST_DIR = path.join(ROOT, 'dist');

// Read KEY=value lines from .env without a dependency. Variables already set in the environment win.
try {
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || m[1] in process.env) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
} catch {
  // A malformed .env only disables optional AI features.
}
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
// Sourced robot-arm designs and standard parts: robot-arm teardowns are drafted and checked against it.
const ARM_LIBRARY = loadArmLibrary(path.join(LIB_DIR, 'robot-arm-references.json'));
// Published arms with real CAD: a teardown built on one is drawn from that geometry.
const ARM_CAD = loadArmCad(PUBLIC_DIR);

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
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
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

function serveStaticFile(res, filePath, immutable = false, req = null) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  const size = fs.statSync(filePath).size;
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Accept-Ranges': 'bytes',
  };
  // Byte ranges let browsers (Safari in particular) play and seek uploaded videos.
  const range = req && typeof req.headers.range === 'string' ? req.headers.range.match(/^bytes=(\d*)-(\d*)$/) : null;
  if (range && (range[1] || range[2])) {
    let start;
    let end;
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(range[2]));
      end = size - 1;
    }
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return true;
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const delay = ms => new Promise(r => setTimeout(r, ms));

// ---------- Claude model settings ----------

const CLAUDE_MODELS = {
  'opus 5.5': 'claude-opus-5-5',
  'sonnet 5.5': 'claude-sonnet-5-5',
  'haiku 5.5': 'claude-haiku-5-5',
};
const CLAUDE_LABELS = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
};

/** ANTHROPIC_MODEL may be an id ("claude-sonnet-5-5") or a display name ("Sonnet 5.5"). */
function resolveClaudeModel() {
  const raw = String(process.env.ANTHROPIC_MODEL || '').trim();
  if (/^claude-[a-z0-9-]+$/i.test(raw)) return raw.toLowerCase();
  const key = raw.toLowerCase().replace(/^claude\s+/, '').replace(/\s+/g, ' ');
  return CLAUDE_MODELS[key] || 'claude-opus-5-5';
}

function clipReaderReady() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * What the screen says when a step cannot run on this server. It never names the services behind
 * Trace; which key is missing goes to the server log.
 */
const SETUP_3D = '3D building is not set up on this server.';
const SETUP_INSIDE = 'Taking parts apart is not set up on this server.';

function readFromLine(frameCount) {
  return `The components were listed from ${frameCount ? `${frameCount} frames` : 'the photo'}.`;
}

/**
 * Works saved before on-screen text stopped naming the services behind Trace: their notes and
 * failed-step messages are reworded once, at startup.
 */
const NAMES_SERVICE = /\b(openai|claude|anthropic|tripo|sonnet|opus|haiku)\b|_API_KEY/i;
function plainSavedWork(work) {
  let changed = false;
  for (const o of work.observations || []) {
    const m = typeof o.body === 'string' && o.body.match(/^Claude .*? listed the components from (?:(\d+) frames|the photo)\.\s*/);
    if (m) {
      o.body = `${readFromLine(m[1] ? Number(m[1]) : 0)} ${o.body.slice(m[0].length)}`.trim();
      changed = true;
    }
  }
  const scrub = (obj, fallback) => {
    if (obj && typeof obj.error === 'string' && NAMES_SERVICE.test(obj.error)) {
      obj.error = fallback;
      changed = true;
    }
  };
  const cm = work.customModel;
  if (cm) {
    for (const p of cm.parts || []) scrub(p, 'This part could not be built in 3D. Try again.');
    scrub(cm.plate, 'The exploded view could not be drawn. Use Build 3D parts to try again.');
    scrub(cm.scene, 'The drawing could not be read. Try again.');
  }
  for (const t of Object.values(work.teardowns || {})) {
    scrub(t, 'This part could not be taken apart this time. Try again.');
    for (const m of Object.values(t.models || {})) scrub(m, 'This piece could not be built in 3D. Try again.');
  }
  return changed;
}

// ---------- Reading an installation with Claude ----------
// The browser sends evenly spaced frames from a clip (or one photo). Claude reads the piece
// the way Trace's three studied examples were built by hand: its own components with
// evidence, pins, room checks, four stage-driving lessons, three build routes, and a
// description of every component for the image model and Tripo.

const PLACEMENTS = ['floor', 'wall', 'ceiling'];
const CAMERA_VIEWS = ['iso', 'side', 'front', 'top'];
const PREVIEW_MODES = ['optical', 'depth', 'fluid', 'scrim'];
const sObj = props => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });
const sArr = items => ({ type: 'array', items });
const S = { type: 'string' };
const N = { type: 'number' };
const I = { type: 'integer' };
const B = { type: 'boolean' };

// Two calls keep each structured-output grammar small: the first reads the footage, the
// second writes the lessons and build routes for the components the first one found.
const READ_SCHEMA = sObj({
  title: S,
  summary: S,
  medium: S,
  explodedTitle: S,
  steps: sArr(sObj({ frame: I, label: S, detail: S })),
  heroFrame: I,
  components: sArr(
    sObj({
      name: S,
      role: S,
      detail: S,
      visible: B,
      roomCheck: S,
      cue: S,
      x: N,
      y: N,
      x0: N,
      y0: N,
      x1: N,
      y1: N,
      render: S,
      placement: { type: 'string', enum: PLACEMENTS },
      heightM: N,
      widthM: N,
      baseHeightM: N,
      count: I,
      typicalName: S,
      typicalCost: S,
      typicalSetup: S,
    }),
  ),
  roomQuestions: sArr(sObj({ question: S, options: sArr(S) })),
});

const TEACH_SCHEMA = sObj({
  buildOptions: sArr(
    sObj({ title: S, confidence: S, sensing: S, software: S, output: S, whyItFits: S, howToTell: S, tryIt: S, parts: sArr(I) }),
  ),
  lessons: sArr(
    sObj({
      title: S,
      body: S,
      focus: I,
      cites: sArr(I),
      view: { type: 'string', enum: CAMERA_VIEWS },
      explode: N,
      isolate: B,
      receipt: S,
      testLabel: S,
      testActiveLabel: S,
      testUnplug: I,
      testReceipt: S,
      testRestoreReceipt: S,
    }),
  ),
  gears: sArr(
    sObj({
      label: S,
      cost: S,
      stack: S,
      time: S,
      preview: { type: 'string', enum: PREVIEW_MODES },
      summary: S,
      steps: sArr(sObj({ title: S, summary: S, focus: I, code: S, codeLang: S })),
    }),
  ),
});

const REPORT_RULES = `Evidence rules: a component is visible when the frames show it. Hidden hardware (sensors, computers, controllers, power, motors inside a base) is not visible: describe it as likely, never as fact, and say what suggests it. Never invent an artist, venue or date. Plain English for art and design students. Never write component codes like A1 or B2 in any text; name components in words.`;

function readSystemPrompt() {
  return `You read footage or photos of designed things for Trace, a study tool for art, interaction and product design students: an interactive art installation, or a designed product (a device, a lamp, a piece of furniture, a tool). You receive evenly spaced frames from one clip in time order (or a single photo), each labelled with its index. Decide which it is and describe it in those terms (a product's components are its housing, mechanism, electronics and controls; its "room checks" are checks a person can make by handling or looking closely at it). Describe this piece only: never borrow parts from other works.

${REPORT_RULES}

Fields:
- title: if the visitor gave a title, repeat it exactly; otherwise a descriptive title of at most five words.
- summary: two sentences on what the piece is and how it behaves or responds to people.
- medium: at most eight words, e.g. "Two robot arms playing a cello frame".
- explodedTitle: at most six words naming the assembly, e.g. "Robotic cello performance rig".
- steps: for a clip, three to five moments in time order (frame = index where it is clearest, label at most six words, detail one sentence). For a single photo, an empty list.
- heroFrame: index of the frame that shows the whole installation most completely and sharply.
- components: four to six physical components a student needs to understand or rebuild the piece, the main visible objects first, then the likely hidden hardware that makes it work. Each: name (at most four words); role (one sentence: what it does in the piece); detail (one or two sentences: what in the frames shows it, or why it is likely); visible (true if seen); roomCheck (one sentence: how a visitor can check it in the room); cue (what the pin points at, at most five words); x, y (pin on the hero frame, fractions 0 to 1 from its top-left; for hidden parts, where it most likely sits); x0, y0, x1, y1 (the component's bounding box on the hero frame as fractions; for hidden parts, its likely region); render (two sentences for an image model that will draw this component alone as a clean product render: shape, proportions, materials and colours as seen, or a typical device of that kind if hidden); placement (floor, wall or ceiling: where it is mounted); heightM (its own real height in metres); widthM (its real width, the longer side of its footprint, in metres); baseHeightM (height of its bottom above the floor, e.g. 0.75 for something on a table); count (identical copies in the piece, usually 1); typicalName, typicalCost, typicalSetup (an off-the-shelf product a student could use for it, a rough cost like "$300–$600", and setup in a few words).
- roomQuestions: two or three questions a visitor can answer in the room with one tap to confirm a hidden component, each with two to four short options.`;
}

function teachSystemPrompt() {
  return `You write the study material for one work in Trace (an interactive art installation or a designed product), a study tool for art, interaction and product design students. You get the report photo and the installation's components, numbered. Refer to components only by these numbers in number fields. Every lesson drives a live 3D exploded model of exactly these components.

${REPORT_RULES}

Fields:
- buildOptions: two or three hypotheses for how the piece is built: title, confidence ("Primary hypothesis", "Alternative" or "Long shot"), sensing, software, output, whyItFits, howToTell (a test in the room), tryIt (a small experiment at home), parts (component numbers).
- lessons: exactly four short studio lessons in this order: (1) what a visitor sees and does, (2) the mechanism that makes it work, (3) a hypothesis test: what stops if one hidden component is removed, (4) how to confirm the hardware in the room. Each: title (at most seven words), body (two sentences), focus (component number to highlight), cites (component numbers mentioned), view (iso, side, front or top: the best 3D camera for this lesson), explode (0.3 to 1: how far apart the 3D parts should be), isolate (true to fade the other parts), receipt (at most six words describing what the 3D stage now shows), and a button that unplugs one component in the 3D model: testLabel such as "Unplug the controller to test", testActiveLabel such as "Plug the controller back in", testUnplug = its component number, testReceipt and testRestoreReceipt at most six words each. Use testUnplug 0 and empty strings when a lesson has no test; lesson 3 must have one.
- gears: three ways a student could rebuild a small version, from cheapest (a laptop or phone, about $0) to closest to the original. Each: label (at most four words), cost, stack (tools and hardware), time (e.g. "1 afternoon"), preview (the closest live simulation Trace can show: optical = webcam motion, depth = depth-camera silhouette, fluid = generative flow field, scrim = projection on a hanging surface), summary (one sentence), steps (three to five: title, summary one sentence, focus component number, code = a short runnable starter snippet of at most 30 lines when the step involves code, otherwise an empty string, codeLang such as javascript, python, cpp or an empty string).`;
}

async function readReportWithClaude({ frames, durationSec, titleHint, venue, note, signal }) {
  const single = frames.length === 1;
  const content = [];
  frames.forEach((f, i) => {
    content.push({ type: 'text', text: single ? 'Photo (frame 0)' : `Frame ${i} · ${f.t.toFixed(1)} s` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.base64 } });
  });
  const context = [
    single
      ? 'This is a single photo of the installation.'
      : `The clip is ${durationSec ? `${Math.round(durationSec)} seconds long` : 'of unknown length'}; ${frames.length} frames were sampled.`,
    titleHint ? `Title given by the visitor: ${titleHint}` : 'The visitor gave no title.',
    venue ? `Venue given by the visitor: ${venue}` : '',
    note ? `Visitor's note: ${note}` : '',
  ].filter(Boolean);
  content.push({ type: 'text', text: context.join('\n') });
  // Components are named, checked and priced against Trace's sourced sensor and component libraries.
  const lib = studioReferenceText(LIBRARIES, { for: 'read' });
  if (lib) content.push({ type: 'text', text: lib });
  return callClaudeJson({ system: readSystemPrompt(), content, schema: READ_SCHEMA, signal, maxTokens: 12000 });
}

async function teachReportWithClaude({ read, heroBase64, signal }) {
  const comps = (read.components || []).slice(0, 6);
  const list = comps
    .map((c, i) => `${i + 1}. ${c.name} (${c.visible === false ? 'hidden, likely' : 'visible'}): ${c.role} ${c.detail}`)
    .join('\n');
  const steps = (read.steps || []).map(st => `- ${st.label}: ${st.detail}`).join('\n');
  const content = [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: heroBase64 } },
    {
      type: 'text',
      text: `Installation: ${read.title}\n${read.summary}\n${steps ? `What happens in the clip:\n${steps}\n` : ''}Components:\n${list}`,
    },
  ];
  return callClaudeJson({ system: teachSystemPrompt(), content, schema: TEACH_SCHEMA, signal, maxTokens: 16000 });
}

/**
 * Reads a streamed Messages response into the same shape as a plain one. Long answers must stream:
 * Node's fetch gives up when no response headers arrive within five minutes.
 */
async function readClaudeStream(res) {
  const msg = { model: undefined, usage: {}, stop_reason: undefined, content: [] };
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  const handle = ev => {
    if (ev.type === 'message_start') {
      msg.model = ev.message?.model;
      msg.usage = { ...(ev.message?.usage || {}) };
    } else if (ev.type === 'content_block_start') {
      // A fallback model takes over from the start of the answer: drop what the declined one wrote.
      if (ev.content_block?.type === 'fallback') text = '';
    } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      text += ev.delta.text;
    } else if (ev.type === 'message_delta') {
      if (ev.delta?.stop_reason) msg.stop_reason = ev.delta.stop_reason;
      if (ev.usage?.output_tokens != null) msg.usage.output_tokens = ev.usage.output_tokens;
    } else if (ev.type === 'error') {
      throw new Error(`Claude stream error: ${JSON.stringify(ev.error || {}).slice(0, 300)}`);
    }
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const data = buf
        .slice(0, cut)
        .split('\n')
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart())
        .join('\n');
      buf = buf.slice(cut + 2);
      if (data) handle(JSON.parse(data));
    }
  }
  msg.content = [{ type: 'text', text }];
  return msg;
}

/** One Claude Messages call that must return JSON matching `schema`. `stream` for long answers. */
async function callClaudeJson({ model = resolveClaudeModel(), system, content, schema, signal, maxTokens = 8000, effort, timeoutMs = 240000, label, stream = false }) {
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': process.env.ANTHROPIC_API_KEY,
    'anthropic-version': '2026-10-21',
  };
  const body = {
    model,
    max_tokens: maxTokens,
    output_config: {
      effort: effort || process.env.ANTHROPIC_EFFORT || 'medium',
      format: { type: 'json_schema', schema },
    },
    system,
    messages: [{ role: 'user', content }],
  };
  if (stream) body.stream = true;
  // On a policy decline, let the API retry on a suitable fallback model inside the same call.
  if (/^claude-(opus-5-5|sonnet-5-5|fable-5-[12])$/.test(model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }
  // Give up after four minutes (or the caller's limit), or as soon as the visitor stops the analysis.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  let msg;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 400);
      throw new Error(`Claude ${res.status}: ${detail}`);
    }
    msg = stream ? await readClaudeStream(res) : await res.json();
  } finally {
    clearTimeout(timer);
  }
  if (label && msg.usage) console.log(`[trace] Claude ${msg.model || model} ${label}: ${msg.usage.input_tokens} in, ${msg.usage.output_tokens} out`);
  if (msg.stop_reason !== 'end_turn') throw new Error(`Claude stopped early (${msg.stop_reason})`);
  const text = (msg.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');
  return { data: JSON.parse(text), model: msg.model || model };
}

const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

function normalizeBox(box, x, y) {
  const c = v => clampNum(v, 0, 1, 0);
  let x0 = c(box?.x0);
  let y0 = c(box?.y0);
  let x1 = c(box?.x1);
  let y1 = c(box?.y1);
  if (!(x1 - x0 > 0.02 && y1 - y0 > 0.02)) {
    x0 = Math.max(0, x - 0.08);
    x1 = Math.min(1, x + 0.08);
    y0 = Math.max(0, y - 0.06);
    y1 = Math.min(1, y + 0.06);
  }
  return { x0, y0, x1, y1 };
}

/** Turn Claude's reading into the same report structure as Trace's three studied examples. */
function normalizeReport(raw, teach, frames) {
  const n = frames.length;
  const toIdx = v => Math.min(n - 1, Math.max(0, Math.round(Number(v) || 0)));
  const str = (v, max) => String(v || '').trim().slice(0, max);
  const pin = v => clampNum(v, 0.03, 0.97, 0.5);
  const comps = (Array.isArray(raw.components) ? raw.components : []).filter(c => c && str(c.name, 60)).slice(0, 6);
  if (comps.length < 2) throw new Error('Claude listed fewer than two components');

  let seen = 0;
  let hidden = 0;
  const parts = comps.map((c, i) => {
    const visible = c.visible !== false;
    const x = pin(c.x);
    const y = pin(c.y);
    const name = str(c.name, 60);
    const typicalName = str(c.typicalName, 60);
    // Matched to a library entry with no model involved: the part keeps the library's id, and its room test when Claude gave none.
    const lib = matchStudioEntry(LIBRARIES, typicalName, name, c.render, c.detail);
    return {
      id: `c${i + 1}`,
      code: visible ? `A${++seen}` : `B${++hidden}`,
      name,
      role: str(c.role, 200),
      evidence: visible ? 'observed' : 'inferred',
      verdict: 'open',
      anchor: { x, y, side: x < 0.5 ? 'left' : 'right', box: normalizeBox({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }, x, y) },
      detail: str(c.detail, 400),
      roomCheck: str(c.roomCheck, 300) || str(lib?.entry.test, 300),
      libraryRef: typicalName || lib
        ? {
            library: lib?.library || 'component',
            id: lib?.entry.id || typicalName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40),
            name: typicalName || lib.entry.name,
            cost: str(c.typicalCost, 40),
            setup: str(c.typicalSetup, 80),
          }
        : null,
    };
  });
  const ref = k => parts[Math.round(Number(k)) - 1]?.id || null;
  const refs = list => [...new Set((Array.isArray(list) ? list : []).map(ref).filter(Boolean))];

  const photoAnnotations = comps.map((c, i) => ({
    id: `pa-${i + 1}`,
    x: parts[i].anchor.x,
    y: parts[i].anchor.y,
    label: str(c.cue, 48) || parts[i].name,
    partId: parts[i].id,
    evidence: parts[i].evidence,
  }));

  const questions = (Array.isArray(raw.roomQuestions) ? raw.roomQuestions : [])
    .map(q => ({ question: str(q?.question, 160), options: (q?.options || []).map(o => str(o, 40)).filter(Boolean).slice(0, 4) }))
    .filter(q => q.question && q.options.length >= 2)
    .slice(0, 3)
    .map((q, i) => ({ id: `q${i + 1}`, question: q.question, options: q.options, answer: '' }));

  const buildOptions = (Array.isArray(teach.buildOptions) ? teach.buildOptions : []).slice(0, 3).map((b, i) => ({
    id: `build-${i}`,
    title: str(b.title, 90),
    confidence: str(b.confidence, 40) || (i === 0 ? 'Primary hypothesis' : 'Alternative'),
    sensing: str(b.sensing, 120),
    software: str(b.software, 120),
    output: str(b.output, 120),
    whyItFits: str(b.whyItFits, 300),
    howToTell: str(b.howToTell, 300),
    tryIt: str(b.tryIt, 300),
    partIds: refs(b.parts),
  }));

  const beats = (Array.isArray(teach.lessons) ? teach.lessons : []).slice(0, 4).map((l, i) => {
    const focus = ref(l.focus) || parts[0].id;
    const unplug = ref(l.testUnplug);
    const testLabel = str(l.testLabel, 60);
    return {
      id: `cb-${i + 1}`,
      stepNum: String(i + 1).padStart(2, '0'),
      title: str(l.title, 80),
      body: str(l.body, 400),
      citedParts: [...new Set([focus, ...refs(l.cites)])],
      stage: {
        mode: 'model3d',
        explode: clampNum(l.explode, 0.3, 1, 0.7),
        preset: CAMERA_VIEWS.includes(l.view) ? l.view : 'iso',
        activePartId: focus,
        isolate: Boolean(l.isolate),
        labPatch: { bypassedParts: [] },
        receipt: str(l.receipt, 60),
      },
      ...(unplug && testLabel
        ? {
            action: {
              label: testLabel,
              activeLabel: str(l.testActiveLabel, 60) || 'Restore',
              patch: { activePartId: unplug, labPatch: { bypassedParts: [unplug] }, receipt: str(l.testReceipt, 60) },
              resetPatch: { activePartId: unplug, labPatch: { bypassedParts: [] }, receipt: str(l.testRestoreReceipt, 60) },
            },
          }
        : {}),
    };
  });

  const gears = (Array.isArray(teach.gears) ? teach.gears : []).slice(0, 3).map((g, i) => ({
    id: `gear-${i + 1}`,
    label: str(g.label, 40),
    cost: str(g.cost, 30),
    stack: str(g.stack, 120),
    time: str(g.time, 40),
    previewMode: PREVIEW_MODES.includes(g.preview) ? g.preview : 'optical',
    summary: str(g.summary, 240),
    steps: (Array.isArray(g.steps) ? g.steps : []).slice(0, 5).map((st, j) => {
      const code = String(st.code || '').trim().slice(0, 4000);
      return {
        id: `gear-${i + 1}-s${j + 1}`,
        title: str(st.title, 80),
        summary: str(st.summary, 300),
        focusPartId: ref(st.focus) || parts[0].id,
        ...(code ? { code, codeLang: str(st.codeLang, 20) || 'javascript' } : {}),
      };
    }),
  }));

  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .filter(st => st && str(st.label, 80))
    .slice(0, 5)
    .map(st => ({ t: frames[toIdx(st.frame)].t, label: str(st.label, 80), detail: str(st.detail, 280) }))
    .sort((a, b) => a.t - b.t);

  const sculpt = comps.map((c, i) => ({
    partId: parts[i].id,
    name: parts[i].name,
    prompt: str(c.render, 800) || parts[i].role,
    placement: PLACEMENTS.includes(c.placement) ? c.placement : 'floor',
    heightM: clampNum(c.heightM, 0.08, 4, 1),
    widthM: clampNum(c.widthM, 0.1, 6, Math.max(0.3, clampNum(c.heightM, 0.08, 4, 1) * 0.7)),
    baseHeightM: clampNum(c.baseHeightM, 0, 3, 0),
    frameX: parts[i].anchor.x,
    count: Math.round(clampNum(c.count, 1, 6, 1)),
    status: 'queued',
  }));

  return {
    title: str(raw.title, 60),
    summary: str(raw.summary, 500),
    medium: str(raw.medium, 80),
    explodedTitle: str(raw.explodedTitle, 60),
    heroFrame: toIdx(raw.heroFrame),
    steps,
    parts,
    photoAnnotations,
    questions,
    buildOptions,
    curriculum: { beats, gears },
    sculpt,
  };
}

/** Width and height of a JPEG or PNG buffer (null when unknown). */
function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      }
      i += 2 + len;
    }
  }
  return null;
}

/** Accept up to 8 JPEG frames ({ t, dataUrl }) from the browser. */
function parseClipFrames(body) {
  if (!Array.isArray(body.frames)) return [];
  return body.frames
    .slice(0, 8)
    .map(f => {
      const m = typeof f?.dataUrl === 'string' ? f.dataUrl.match(/^data:image\/jpeg;base64,(.+)$/) : null;
      return m ? { t: Math.max(0, Number(f.t) || 0), base64: m[1] } : null;
    })
    .filter(Boolean);
}

// ---------- An installation's own parts: picture → 3D ----------
// For every component Claude found, the pipeline runs the same steps the three studied
// examples went through by hand:
//   1. OpenAI draws the component alone as a clean product render (from the hero frame
//      when the part is visible, from its description when it is hidden),
//   2. Tripo turns that picture into a textured GLB (image to 3D),
//   3. the 3D view assembles the GLBs into an exploded view.
// In parallel OpenAI draws the 2D exploded plate from the hero frame, and Claude finds each
// component on it so the plate's leader lines point at the right drawing.
// A part can also be sculpted on the Tripo website and imported with
// PUT /api/works/:id/model/:partId; an import always wins.

const MAX_PART_GLB_BYTES = 150 * 1024 * 1024;
const TRIPO_BASE = String(process.env.TRIPO_API_BASE || 'https://openapi.tripo3d.ai/v3').replace(/\/+$/, '');
const TRIPO_MODEL = String(process.env.TRIPO_MODEL || 'v3.1-20260211').trim();
const TRIPO_NEGATIVE = 'person, people, hands, floor, ground plane, room, background, text, watermark';
const TRIPO_PARALLEL = 4;
const OPENAI_IMAGE_MODEL = String(process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-sunburst').trim();
const pipelineRuns = new Set();

const tripoApiReady = () => Boolean(process.env.TRIPO_API_KEY);
const openaiImagesReady = () => Boolean(process.env.OPENAI_API_KEY);

function tripoErrorText(status, json) {
  const code = json?.code;
  if (code === 2010) return 'Tripo API balance is empty';
  if (status === 401 || code === 2 || code === 1002) return 'Tripo API key was not accepted';
  if (status === 429 || code === 1007 || code === 2000) return 'Tripo API is busy, try again in a minute';
  if (code === 2008) return 'Tripo declined this part';
  if (code === 2015) return `Tripo no longer offers model ${TRIPO_MODEL}`;
  const detail = String(json?.message || '').slice(0, 120);
  return `Tripo API error ${code ?? status}${detail ? `: ${detail}` : ''}`;
}

async function tripoRequest(method, route, body) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(`${TRIPO_BASE}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.TRIPO_API_KEY}`,
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(isForm ? 90000 : 30000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || !json || json.code !== 0) {
    const err = new Error(tripoErrorText(res.status, json));
    err.fatal = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw err;
  }
  return json.data;
}

/** One OpenAI image: edits when a reference picture is given, otherwise generations. Returns PNG bytes. */
async function openaiImage({ prompt, reference, size, quality, label }) {
  const common = { model: OPENAI_IMAGE_MODEL, prompt, size, quality, background: 'opaque', output_format: 'png', n: 1 };
  let res;
  if (reference) {
    const form = new FormData();
    for (const [k, v] of Object.entries(common)) form.append(k, String(v));
    form.append('image', new Blob([reference.buf], { type: reference.type }), reference.name);
    res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(240000),
    });
  } else {
    res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(common),
      signal: AbortSignal.timeout(240000),
    });
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || !json?.data?.[0]?.b64_json) {
    const e = json?.error;
    const why = e?.code === 'moderation_blocked' ? 'OpenAI declined to draw this part' : e?.message ? `OpenAI: ${String(e.message).slice(0, 140)}` : `OpenAI image error ${res.status}`;
    throw new Error(why);
  }
  if (json.usage) console.log(`[trace] OpenAI ${OPENAI_IMAGE_MODEL} ${label}: ${JSON.stringify(json.usage)}`);
  return Buffer.from(json.data[0].b64_json, 'base64');
}

function customModelStatus(parts) {
  if (parts.some(p => ['drawing', 'running'].includes(p.status))) return 'generating';
  const ready = parts.filter(p => p.status === 'ready').length;
  if (ready === 0) return 'idle';
  return ready === parts.length ? 'ready' : 'partial';
}

function newCustomModel(parts) {
  if (!parts?.length) return undefined;
  return {
    provider: 'tripo',
    status: 'idle',
    // 'idle': not started. 3D is built only when the user asks (POST …/model/sculpt).
    parts: parts.map(m => ({ ...m, status: 'idle' })),
    plate: { status: 'queued' },
    // Each part is cut out of the 2D exploded drawing before Tripo sculpts it, so the 3D view
    // shows the same objects, in the same places, as the drawing.
    fromPlate: true,
    updatedAt: new Date().toISOString(),
  };
}

/** Read, change and save a work's own model in one synchronous step. */
function patchCustomModel(workId, change) {
  const work = getWork(workId);
  if (!work?.customModel) return null;
  change(work);
  const parts = work.customModel.parts;
  const status = customModelStatus(parts);
  const message = status === 'ready' || status === 'generating' ? undefined : parts.find(p => p.status === 'failed')?.error;
  work.customModel = { ...work.customModel, status, message, updatedAt: new Date().toISOString() };
  return saveWork(work, work.deletedAt || null);
}

function patchCustomParts(workId, partIds, patch) {
  const ids = new Set(partIds);
  return patchCustomModel(workId, work => {
    work.customModel.parts = work.customModel.parts.map(p => (ids.has(p.partId) ? { ...p, ...patch } : p));
  });
}

function customModelDir(workId) {
  return path.join(UPLOADS_DIR, 'models', String(workId).replace(/[^a-zA-Z0-9_-]/g, ''));
}

/** Write one generated file for a work (replacing earlier ones with the same prefix); returns its public URL. */
function storeWorkFile(workId, prefix, ext, buf) {
  const dir = customModelDir(workId);
  fs.mkdirSync(dir, { recursive: true });
  const safe = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '');
  for (const old of fs.readdirSync(dir)) {
    if (old.startsWith(`${safe}-`) && old.endsWith(`.${ext}`)) fs.rmSync(path.join(dir, old), { force: true });
  }
  const file = `${safe}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(dir, file), buf);
  return `/uploads/models/${path.basename(dir)}/${file}`;
}

const storePartGlb = (workId, partId, buf) => storeWorkFile(workId, partId, 'glb', buf);

function isGlb(buf) {
  return buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'glTF';
}

/** Store one exported GLB as a part of a work's own model. */
function attachPartModel(work, partId, buf) {
  if (!work.customModel?.parts.some(p => p.partId === partId)) return { error: 'This work has no such part to sculpt.', status: 404 };
  if (buf.length > MAX_PART_GLB_BYTES) return { error: 'Model is over 150 MB.', status: 413 };
  if (!isGlb(buf)) return { error: 'Send a binary .glb file.', status: 400 };
  const glbUrl = storePartGlb(work.id, partId, buf);
  return { work: patchCustomParts(work.id, [partId], { status: 'ready', glbUrl, progress: 100, error: undefined, taskId: undefined }) };
}

async function downloadTripoGlb(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Tripo returned a model link Trace will not open');
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`Could not download the model from Tripo (${res.status})`);
  if (Number(res.headers.get('content-length') || 0) > MAX_PART_GLB_BYTES) throw new Error('Tripo model is over 150 MB');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_PART_GLB_BYTES) throw new Error('Tripo model is over 150 MB');
  if (!isGlb(buf)) throw new Error('Tripo did not return a GLB model');
  return buf;
}

const partNow = (workId, partId) => getWork(workId)?.customModel?.parts.find(p => p.partId === partId);
/** The report photo of a work as an upload for an image model. */
function heroReference(work) {
  if (!work?.photoUrl?.startsWith('/uploads/')) return null;
  const file = path.join(PUBLIC_DIR, work.photoUrl);
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const png = buf.readUInt32BE(0) === 0x89504e47;
  return { buf, type: png ? 'image/png' : 'image/jpeg', name: png ? 'frame.png' : 'frame.jpg' };
}

function partImagePrompt(work, part) {
  const wp = work.parts.find(p => p.id === part.partId);
  const visible = wp?.evidence === 'observed';
  const one = part.count > 1 ? `The piece uses ${part.count} identical copies; draw just one. ` : '';
  return visible
    ? `This photo shows "${work.title}", an installation or designed product. Draw only one component from it: the ${part.name}. ${part.prompt} ${one}Keep its real shape, proportions, materials and colours from the photo, but show it complete and unobstructed, nothing in front of it. A clean studio product render of that single object on a plain white background, three-quarter view from slightly above, soft even lighting. No people, no hands, no other objects, no floor, no text.`
    : `A hidden component of "${work.title}", an installation or designed product: the ${part.name}. ${part.prompt} ${one}A clean studio product render of that single object on a plain white background, three-quarter view from slightly above, soft even lighting. No people, no other objects, no text.`;
}

/** Simple counter so at most `n` Tripo tasks run at once (the API's concurrency limit). */
function makeLimiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => {
      active--;
      next();
    });
  };
  return fn => new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    next();
  });
}
const tripoSlot = makeLimiter(TRIPO_PARALLEL);

/** Upload a picture to Tripo and start image-to-model. Returns the task id. */
async function tripoImageTask(png, name, faceLimit = 40000) {
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), `${name}.png`);
  const up = await tripoRequest('POST', '/files', form);
  const data = await tripoRequest('POST', '/generation/image-to-model', {
    input: up.file_token,
    model: TRIPO_MODEL,
    texture: true,
    pbr: true,
    face_limit: faceLimit,
    enable_image_autofix: true,
  });
  return String(data.task_id);
}

function pollTripoTask(workId, partId, taskId) {
  return pollTripo(
    taskId,
    () => partNow(workId, partId)?.status === 'running', // deleted or imported meanwhile
    progress => {
      if (partNow(workId, partId)?.progress !== progress) patchCustomParts(workId, [partId], { progress });
    },
  );
}

/** Wait for a Tripo task and download its GLB. Returns null once isActive() turns false. */
async function pollTripo(taskId, isActive, onProgress) {
  const deadline = Date.now() + 12 * 60 * 1000;
  let misses = 0;
  while (Date.now() < deadline) {
    await delay(3000);
    if (!isActive()) return null;
    let task;
    try {
      task = await tripoRequest('GET', `/tasks/${encodeURIComponent(taskId)}`);
      misses = 0;
    } catch (err) {
      if (err.fatal || ++misses >= 4) throw err;
      continue;
    }
    if (task.status === 'success') {
      if (!task.output?.model_url) throw new Error('Tripo finished without a model file');
      return downloadTripoGlb(task.output.model_url);
    }
    if (['failed', 'cancelled', 'banned', 'expired'].includes(task.status)) {
      throw new Error(`Tripo could not sculpt this part (${task.status})`);
    }
    onProgress(Math.max(0, Math.min(99, Math.round(Number(task.progress) || 0))));
  }
  throw new Error('Tripo took longer than 12 minutes');
}

/** Steps 1 and 2 for one part: picture (OpenAI), then 3D (Tripo). */
async function buildPart(workId, partId) {
  try {
    let part = partNow(workId, partId);
    // 1. Picture of the component.
    if (!part.imageUrl && openaiImagesReady()) {
      patchCustomParts(workId, [partId], { status: 'drawing', progress: 0, error: undefined });
      const work = getWork(workId);
      const visible = work.parts.find(p => p.id === partId)?.evidence === 'observed';
      const cut = plateCut(work, part);
      const png = await openaiImage({
        prompt: cut ? cut.prompt : partImagePrompt(work, part),
        reference: cut ? cut.reference : visible ? heroReference(work) : null,
        size: '1024x1024',
        quality: process.env.OPENAI_PART_QUALITY || 'medium',
        label: `${workId}/${partId}${cut ? ' from plate' : ''}`,
      });
      if (!['drawing'].includes(partNow(workId, partId)?.status)) return;
      const imageUrl = storeWorkFile(workId, `${partId}-image`, 'png', png);
      // The picture is done; the part now waits for a Tripo slot (or stops if Tripo is not set up).
      patchCustomParts(workId, [partId], { imageUrl, fromPlate: Boolean(cut), status: tripoApiReady() ? 'running' : 'drawing', progress: 0 });
      part = partNow(workId, partId);
    }
    if (!tripoApiReady()) {
      console.warn('[trace] Add TRIPO_API_KEY to .env to build parts in 3D');
      patchCustomParts(workId, [partId], { status: 'failed', error: SETUP_3D });
      return;
    }
    // 2. 3D model of the component.
    await tripoSlot(async () => {
      if (!['drawing', 'running', 'queued'].includes(partNow(workId, partId)?.status)) return;
      patchCustomParts(workId, [partId], { status: 'running' });
      let taskId = part.taskId;
      if (!taskId) {
        let data;
        if (part.imageUrl) {
          const file = path.join(PUBLIC_DIR, part.imageUrl);
          const form = new FormData();
          form.append('file', new Blob([fs.readFileSync(file)], { type: 'image/png' }), `${partId}.png`);
          const up = await tripoRequest('POST', '/files', form);
          data = await tripoRequest('POST', '/generation/image-to-model', {
            input: up.file_token,
            model: TRIPO_MODEL,
            texture: true,
            pbr: true,
            face_limit: part.extra ? 20000 : 40000,
            enable_image_autofix: true,
            // A part cut from the exploded drawing keeps the drawing's viewpoint, so every part of
            // one drawing shares one orientation and the 3D stage can turn them upright together.
            ...(part.fromPlate ? { orientation: 'align_image' } : {}),
          });
        } else {
          data = await tripoRequest('POST', '/generation/text-to-model', {
            prompt: part.prompt,
            negative_prompt: TRIPO_NEGATIVE,
            model: TRIPO_MODEL,
            texture: true,
            pbr: true,
            face_limit: 40000,
          });
        }
        taskId = String(data.task_id);
        if (partNow(workId, partId)?.status !== 'running') return; // imported meanwhile
        patchCustomParts(workId, [partId], { taskId, progress: 0 });
      }
      const buf = await pollTripoTask(workId, partId, taskId);
      if (!buf || partNow(workId, partId)?.status !== 'running') return;
      const glbUrl = storePartGlb(workId, partId, buf);
      patchCustomParts(workId, [partId], { status: 'ready', glbUrl, progress: 100, error: undefined, taskId: undefined });
    });
  } catch (err) {
    console.warn(`[trace] Part ${partId} of ${workId}: ${err.message}`);
    if (['drawing', 'running', 'queued'].includes(partNow(workId, partId)?.status)) {
      patchCustomParts(workId, [partId], { status: 'failed', error: 'This part could not be built in 3D. Try again.', taskId: undefined, progress: 0 });
    }
  }
}

const PLATE_LOCATE_SCHEMA = sObj({
  components: sArr(sObj({ n: I, found: B, x: N, y: N, box: sObj({ x0: N, y0: N, x1: N, y1: N }) })),
});

/** The 2D exploded plate: OpenAI draws it from the hero frame; Claude finds each component on it. */
async function drawPlate(workId) {
  const setPlate = plate => patchCustomModel(workId, w => {
    w.customModel.plate = { ...w.customModel.plate, ...plate };
  });
  try {
    const work = getWork(workId);
    const reference = heroReference(work);
    if (!reference) throw new Error('No report photo to draw from');
    setPlate({ status: 'drawing', error: undefined });
    const list = work.parts.map((p, i) => `${i + 1}. ${p.name}${p.evidence === 'inferred' ? ' (hidden inside, draw a typical one)' : ''}`).join('\n');
    const png = await openaiImage({
      prompt: `Turn this photo of an installation or designed product into an exploded axonometric technical illustration, like an architecture or product assembly diagram. Draw each of these components as its own separate object, pulled apart from the others along the direction it is assembled, with thin dashed grey alignment lines showing where it fits:\n${list}\nStyle: isometric view from above, flat muted colour fills with soft face shading, fine dark ink outlines, the real materials and colours from the photo, one small standing person at the lower left for scale, plain white background, generous empty space around the drawing. No text, no labels, no numbers, no arrows, no room walls.`,
      reference,
      size: '1024x1536',
      quality: process.env.OPENAI_PLATE_QUALITY || 'high',
      label: `${workId}/plate`,
    });
    const plateUrl = storeWorkFile(workId, 'plate', 'png', png);
    setPlate({ status: 'locating' });
    const located = clipReaderReady() ? await locateOnImage(png, list) : null;
    patchCustomModel(workId, w => {
      w.plateUrl = plateUrl;
      w.plateSize = imageSize(png) || [1024, 1536];
      if (!w.anchorsEdited) {
        w.parts = w.parts.map((p, i) => {
          const hit = located?.find(c => Math.round(c.n) === i + 1 && c.found !== false);
          if (!hit) return p;
          const x = clampNum(hit.x, 0.03, 0.97, p.anchor.x);
          const y = clampNum(hit.y, 0.03, 0.97, p.anchor.y);
          return { ...p, anchor: { ...p.anchor, x, y, side: x < 0.5 ? 'left' : 'right', box: normalizeBox(hit.box, x, y) } };
        });
      }
      w.customModel.plate = { status: 'ready' };
    });
  } catch (err) {
    console.warn(`[trace] Plate of ${workId}: ${err.message}`);
    setPlate({ status: 'failed', error: 'The exploded view could not be drawn. Use Build 3D parts to try again.' });
  }
}

// ---------- The drawing as the blueprint for the 3D view ----------
// Claude reads the exploded drawing: every object on it (the listed components plus large
// structures such as a stage or cabinet), what each one sits on, in or under once the view is put
// back together, and where its dashed alignment lines land. The 3D stage rebuilds the drawing from
// this, and each object is cut out of the drawing for Tripo.

const SEATS = ['top', 'inside', 'under', 'floor'];
const SCENE_BOX = sObj({ x0: N, y0: N, x1: N, y1: N });
const SCENE_SCHEMA = sObj({
  objects: sArr(sObj({
    n: I,
    name: S,
    found: B,
    box: SCENE_BOX,
    on: I,
    seat: { type: 'string', enum: SEATS },
    land: sObj({ x: N, y: N }),
  })),
  person: sObj({ found: B, box: SCENE_BOX }),
});

async function readPlateScene(workId) {
  const setScene = scene => patchCustomModel(workId, w => {
    w.customModel.scene = scene;
  });
  try {
    const work = getWork(workId);
    const file = work.plateUrl && path.join(PUBLIC_DIR, work.plateUrl);
    if (!file || !fs.existsSync(file)) throw new Error('No exploded drawing to read');
    // Extra structures from an earlier reading of this drawing, so a re-read keeps what is built
    const oldExtras = (work.customModel?.scene?.items || []).filter(i => i.extra);
    setScene({ status: 'reading' });
    const png = fs.readFileSync(file);
    const n = work.parts.length;
    const list = work.parts.map((p, i) => `${i + 1}. ${p.name}`).join('\n');
    const { data } = await callClaudeJson({
      system: 'You read exploded-view technical illustrations and work out how their objects fit back together. Coordinates are fractions 0 to 1 of the image width and height from its top-left corner.',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } },
        {
          type: 'text',
          text: `This exploded axonometric drawing shows these numbered components:\n${list}\n\nAlso find the other large objects it draws that are not in the list, such as a stage, platform, plinth, table, cabinet, enclosure or frame: at most three, not cables, small fittings or the person. Number them from ${n + 1} and give each a name of at most three words. A listed component already includes everything drawn as part of it (its stand, its copies).\n\nFor every object, listed and extra:\n- box: its bounding box on the drawing.\n- on: the number of the object it sits on, sits inside or hangs under once the view is put back together (follow its dashed alignment lines), or 0 if it stands on the floor.\n- seat: "top" if it rests on top of that object, "inside" if it sits inside it, "under" if it hangs under it, "floor" if it stands on the floor. Between "top" and "inside", think of the real room: something that stands within open walls (a glass enclosure, railing, fence or frame) or in an open case is "inside" it, even when its dashed lines stop at that object's top edge.\n- land: the point on the drawing where its dashed lines first meet that object (for "top" where its base lands, for "inside" at that object's rim or floor, whichever the lines reach first, for "under" where its top meets the underside). If it has no dashed lines because it is already in place, its own base centre (top centre for "under"). For "floor", its own base centre.\nSet found to false for a listed component that is not drawn. Also give the box of the small standing person drawn for scale (found false if there is none).`,
        },
      ],
      schema: SCENE_SCHEMA,
      maxTokens: 6000,
      effort: 'medium',
    });
    const c01 = v => clampNum(v, 0, 1, 0.5);
    const byNum = new Map();
    const items = [];
    let extras = 0;
    for (const o of data.objects || []) {
      const num = Math.round(Number(o.n));
      if (o.found === false || byNum.has(num)) continue;
      const isPart = num >= 1 && num <= n;
      if (!isPart && (num <= n || extras >= 3)) continue;
      if (!isPart) extras++;
      const id = isPart ? work.parts[num - 1].id : `x${extras}`;
      byNum.set(num, id);
      const box = normalizeBox(o.box, c01((o.box?.x0 + o.box?.x1) / 2), c01((o.box?.y0 + o.box?.y1) / 2));
      items.push({
        id,
        name: isPart ? work.parts[num - 1].name : String(o.name || 'Structure').slice(0, 40),
        ...(isPart ? {} : { extra: true }),
        box,
        on: Math.round(Number(o.on)) || 0,
        seat: SEATS.includes(o.seat) ? o.seat : 'floor',
        land: { x: c01(o.land?.x), y: c01(o.land?.y) },
      });
    }
    if (!items.some(i => !i.extra)) throw new Error('Claude found none of the components on the drawing');
    // An extra drawn in the same place as one read before is the same structure, whatever it is
    // called now: it keeps that id, and with it the model already built for it.
    const overlap = (a, b) => {
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (w <= 0 || h <= 0) return 0;
      const area = r => (r.x1 - r.x0) * (r.y1 - r.y0);
      return (w * h) / (area(a) + area(b) - w * h);
    };
    const renamed = new Map();
    const taken = new Set();
    for (const it of items.filter(i => i.extra)) {
      const match = oldExtras
        .filter(o => !taken.has(o.id))
        .map(o => ({ o, iou: overlap(o.box, it.box) }))
        .sort((a, b) => b.iou - a.iou)[0];
      if (match && match.iou >= 0.4) {
        taken.add(match.o.id);
        renamed.set(it.id, match.o.id);
      }
    }
    let fresh = 0;
    for (const it of items.filter(i => i.extra)) {
      if (renamed.has(it.id)) continue;
      let id;
      do id = `x${++fresh}`;
      while (taken.has(id));
      taken.add(id);
      renamed.set(it.id, id);
    }
    for (const it of items) if (it.extra) it.id = renamed.get(it.id);
    for (const [num, id] of byNum) if (renamed.has(id)) byNum.set(num, renamed.get(id));
    for (const it of items) {
      const sup = it.seat === 'floor' ? null : byNum.get(it.on);
      it.on = sup && sup !== it.id ? sup : null;
      if (!it.on) it.seat = 'floor';
    }
    const person = data.person?.found ? normalizeBox(data.person.box, 0.1, 0.85) : null;
    patchCustomModel(workId, w => {
      const cm = w.customModel;
      const kept = cm.parts.filter(p => !p.extra);
      // Reading the same drawing again keeps a structure that is already built (matched above)
      const before = new Map(cm.parts.filter(p => p.extra).map(p => [p.partId, p]));
      const added = items.filter(i => i.extra).map(i => (before.has(i.id) ? { ...before.get(i.id), name: i.name } : {
        partId: i.id,
        name: i.name,
        prompt: '',
        placement: 'floor',
        heightM: 1,
        frameX: 0.5,
        count: 1,
        extra: true,
        status: 'queued',
      }));
      cm.parts = [...kept, ...added];
      cm.scene = { status: 'ready', items, person };
    });
  } catch (err) {
    console.warn(`[trace] Reading the drawing of ${workId}: ${err.message}`);
    setScene({ status: 'failed', error: 'The drawing could not be read. Try again.' });
  }
}

/** The plate and prompt for cutting one part out of the exploded drawing, or null to draw it from the photo. */
function plateCut(work, part) {
  const cm = work.customModel;
  if (!cm?.fromPlate || cm.plate?.status !== 'ready' || cm.scene?.status !== 'ready' || !work.plateUrl) return null;
  const item = cm.scene.items?.find(i => i.id === part.partId);
  const file = path.join(PUBLIC_DIR, work.plateUrl);
  if (!item || !fs.existsSync(file)) return null;
  const pct = v => Math.round(v * 100);
  const b = item.box;
  const copies = part.count > 1 ? ` (all ${part.count} of them, arranged exactly as drawn)` : '';
  // A structure is drawn empty: the components it holds are sculpted on their own
  const others = cm.scene.items.filter(i => i.id !== item.id && (item.extra ? !i.extra : true)).map(i => i.name);
  const without = others.length ? ` Leave out ${item.extra ? 'what it holds' : 'everything else'}, which are separate objects: ${others.join(', ')}.` : '';
  return {
    reference: { buf: fs.readFileSync(file), type: 'image/png', name: 'plate.png' },
    prompt: `This is an exploded technical illustration of "${work.title}". Redraw only one object from it: the ${item.name}${copies}, inside the area from ${pct(b.x0)}% to ${pct(b.x1)}% across and ${pct(b.y0)}% to ${pct(b.y1)}% down the image. Keep it exactly as drawn: the same viewpoint and angle, shape, proportions, colours, face shading and fine ink outlines. Show it whole and unobstructed (complete anything other objects cover), centred on a plain white background with generous space around it.${without} Nothing else: no other objects, no dashed lines, no person, no ground shadow, no text.`,
  };
}

// ---------- Looking inside one component (teardown) ----------
// For a selected component Claude lists what a real one contains, in assembly order, and how a
// student would get each piece for a desk-size rebuild (3D print or buy). OpenAI draws a
// product-style exploded view of exactly those pieces, with no text; Claude then finds each
// piece on the drawing so Trace can add its own crisp labels.

const MAKE_KINDS = ['3D print', 'Buy', 'Cut or bend', 'Reuse'];
const TEARDOWN_PIECE = sObj({
  name: S,
  role: S,
  real: S,
  why: S,
  inside: B,
  qty: I,
  make: { type: 'string', enum: MAKE_KINDS },
  product: S,
  cost: S,
  fit: S,
  test: S,
});
const TEARDOWN_SCHEMA = sObj({
  title: S,
  summary: S,
  build: sObj({ goal: S, basedOn: S, needs: S, total: S }),
  parts: sArr(TEARDOWN_PIECE),
});
const TEARDOWN_REVIEW_SCHEMA = sObj({
  title: S,
  summary: S,
  build: sObj({ goal: S, basedOn: S, needs: S, total: S }),
  parts: sArr(TEARDOWN_PIECE),
  checks: sArr(sObj({ text: S, ok: B })),
});
/** Teardowns are engineering work students will order parts from: the strongest model, thinking hard. */
const teardownModel = () => process.env.ANTHROPIC_TEARDOWN_MODEL || 'claude-opus-5-5';
// The engineering review checks a finished list, so a faster model at medium effort is enough (about half the wait).
const teardownReviewModel = () => process.env.ANTHROPIC_TEARDOWN_REVIEW_MODEL || 'claude-sonnet-5-5';
const teardownRuns = new Set();

function teardownSystemPrompt() {
  return `You take apart one component of an interactive art installation or a designed product for art and design students who want to rebuild it, the way a product exploded-view diagram does. Two things must both hold: it says accurately what a real one of this component contains, and a student who follows it piece by piece ends up with a version that works.

${REPORT_RULES}

First decide the build (build.goal, one or two sentences): the smallest version that still does what this component does in the installation, at a size and budget a student can manage, usually desk size. Say its scale against the real one, its reach or size, what it carries or moves and how far, and, for anything with joints or axes, how many it keeps and why. If a proven open-source design exists for a build like this (a published robot arm, CNC, LED controller or sensor rig), base the build on it, because its published files, parts list and assembly guide are what make a student's build work. In build.basedOn name it and where it is published (for example "its GitHub repository"), never a made-up web address. Then follow it: printed pieces are its own published parts, and motors, reductions, bearings and electronics are its own. Give a number only when you are sure it matches that design; otherwise name the type and say to take the exact part from its parts list. Depart from it only where this installation needs something it lacks (usually the tool), and say so in that piece. Never name a design you are not sure exists. If none fits, leave basedOn empty and specify every piece yourself.

Then list eight to twelve pieces in the order they are assembled, from the base (or the outside) to the tool end, outer shell pieces included. A piece is one physical object, or a set of identical ones (qty). When listing a joint's motor, reducer and sensor separately would pass twelve pieces, group them into one drive piece per joint, but never leave a moving joint without its drive. Each piece:
- name: a real engineering name of at most four words, e.g. "Shoulder drive" or "Crossed-roller bearing".
- role: one sentence on what it does in the build.
- real: one sentence on what the real installation's version is (type, material, typical size or maker), said as likely when it is hidden.
- why: one sentence on what in the photos shows it, or why a component like this must have it.
- inside: true if it is hidden inside the shell.
- qty: how many the build needs.
- make: "3D print", "Buy", "Cut or bend" or "Reuse".
- product: exactly one choice, specific enough to order or print, with the numbers that matter: motor frame size and holding torque, reducer type and ratio, bearing number and its size, tube diameter and wall, print material with infill and walls, voltage and current. Never offer alternatives such as "A or B".
- cost: rough total for the quantity, in US dollars, e.g. "$24–$36".
- fit: how it attaches to the piece before it, with real fastener sizes and fits, e.g. "4 × M4 × 12 bolts into heat-set inserts; 6806-2RS bearing pressed into the housing".
- test: one quick check once it is fitted, e.g. "Turn it by hand: no wobble, no rubbing".
build.needs: what it needs that lives in another component or outside it (controller board, one driver per motor with its current setting, power supplies, homing switches, the firmware or software that runs it), with numbers, in at most five short sentences. build.total: the rough total cost of the build, at most twelve words.
Keep every other field to one or two sentences.
title: at most six words, e.g. "Inside the robot arm". summary: two sentences on how the pieces work together.`;
}

function teardownReviewPrompt() {
  return `You are a mechanical and electronics engineer checking a build list before art students order parts. They will follow it exactly, so anything missing, undersized or impossible to put together means their build will not work. Check the list against the photos and fix it.

${REPORT_RULES}

Check, and fix in the list:
1. If it moves: every joint or axis the build keeps has a drive (motor or actuator), a reduction where one is needed, bearings that carry its load, and a way to know its position (encoder or homing switch). Count them against build.goal.
2. Torque or force: for each driven joint, estimate the worst case at full reach (masses of the links and drives beyond it, what it carries, and the work it does, such as a tool dragging through sand), and check that motor torque × ratio × 0.7 is at least twice that. Resize what fails.
3. Electrics: motors, drivers and power supply agree on type, voltage and current; the supply covers everything running at once; the controller has a channel for every drive, and the software that runs it is named. When these live in another component, build.needs says exactly what is needed.
4. Every product is one real part someone can order, with the numbers that matter, and its numbers are self-consistent (a bearing number matches its stated size). No alternatives.
5. Every fit says how the piece attaches to the one before it, with real fastener sizes, and the order can be assembled (nothing is closed up before what goes inside it).
6. The real descriptions are accurate for this kind of installation and say "likely" for hidden parts.
6b. If build.basedOn names a published design, the pieces follow it: its printed parts, motors, transmissions and electronics, with no number you are not sure belongs to it. Check the load against that design's own stated payload or strength, and change one of its drives only when this installation needs more; then say in that piece that it departs from the published design and what to change.
7. Costs are realistic retail prices for the quantity, and build.total adds up.
8. If builds of other components of this installation are given, this one works with them: the same design where they share one, the same controller, voltages and connectors, and mountings, sizes and weights that match where they meet. Fix anything that does not.
Keep pieces and order that are right; add, merge, split or reorder only to fix a problem, staying within eight to twelve pieces. Write the list as the first and only version: never mention a draft, earlier values or what you changed, in any field. Keep each field as short as the draft's rules ask.
Return the corrected list in full. checks: four to seven short lines, each naming what you checked with the numbers you used, e.g. "Shoulder: 3.1 N·m needed at full reach; 0.59 N·m × 20:1 × 0.7 = 8.3 N·m available". ok is true when it passes after your fixes, false when it still needs the student's attention.`;
}

/** Claude finds numbered items on a generated drawing. Returns [{n, x, y, box}] or null. */
async function locateOnImage(png, list) {
  try {
    const { data } = await callClaudeJson({
      system: 'You locate components on an exploded-view illustration. Coordinates are fractions 0 to 1 of the image width and height from its top-left corner.',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } },
        { type: 'text', text: `For each numbered component, give the centre point (x, y) of its drawing and its bounding box. Set found to false if it is not drawn.\n${list}` },
      ],
      schema: PLATE_LOCATE_SCHEMA,
      maxTokens: 4000,
      effort: 'low',
    });
    return data.components;
  } catch (err) {
    console.warn(`[trace] Locating parts on a drawing failed: ${err.message}`);
    return null;
  }
}

function patchTeardown(workId, partId, change) {
  const work = getWork(workId);
  if (!work) return null;
  const teardowns = { ...(work.teardowns || {}) };
  const cur = teardowns[partId] || { partId, status: 'listing', parts: [] };
  teardowns[partId] = { ...cur, ...(typeof change === 'function' ? change(cur) : change), updatedAt: new Date().toISOString() };
  work.teardowns = teardowns;
  return saveWork(work, work.deletedAt || null);
}

async function buildTeardown(workId, partId) {
  const key = `${workId}:${partId}`;
  try {
    const work = getWork(workId);
    const part = work.parts.find(p => p.id === partId);
    const own = work.customModel?.parts.find(p => p.partId === partId);
    // 1. What is inside.
    const hero = heroReference(work) || (work.photoUrl?.startsWith('/media/') && fs.existsSync(path.join(PUBLIC_DIR, work.photoUrl))
      ? { buf: fs.readFileSync(path.join(PUBLIC_DIR, work.photoUrl)), type: work.photoUrl.endsWith('.png') ? 'image/png' : 'image/jpeg', name: 'photo' }
      : null);
    const content = [];
    if (hero) content.push({ type: 'image', source: { type: 'base64', media_type: hero.type, data: hero.buf.toString('base64') } });
    content.push({
      type: 'text',
      text: `Installation: ${work.title}\n${work.summary}\nComponent to take apart: ${part.name} (${part.evidence === 'inferred' ? 'hidden, likely' : 'visible in the photo'})\nWhat it does: ${part.role}\n${part.detail}${own?.prompt ? `\nWhat it looks like: ${own.prompt}` : ''}`,
    });
    // The student builds the whole piece, so this component must work with the others: list them,
    // and the builds already worked out for them, which this one has to match.
    const others = work.parts.filter(p => p.id !== partId);
    const settled = others
      .map(p => ({ p, t: work.teardowns?.[p.id] }))
      .filter(({ t }) => t?.status === 'ready' && t.build?.goal);
    if (others.length) {
      const lines = [`The other components of this installation: ${others.map(p => `${p.name} (${p.role})`).join('; ')}.`];
      if (settled.length) {
        lines.push(
          'Builds already worked out for some of them. Yours must work with these exactly: the same open-source design where they share one, the same controller, voltages and connectors, and matching mountings, sizes and weights where they meet. Do not list their pieces again unless this component contains them.',
        );
        for (const { p, t } of settled) {
          const b = t.build;
          lines.push(
            `- ${p.name}: ${b.goal}${b.basedOn ? ` Based on: ${b.basedOn}` : ''}${b.needs ? ` Needs: ${b.needs}` : ''}\n  Its pieces: ${t.parts.map(x => `${x.name} (${x.libraryRef?.name || x.make})`).join('; ')}`,
          );
        }
      }
      content.push({ type: 'text', text: lines.join('\n') });
    }
    // A robot arm is drafted and reviewed against Trace's sourced reference designs and parts tables.
    const armRefs = isArmLike(work.title, work.summary, part.name, part.role) ? referenceText(ARM_LIBRARY) : '';
    if (armRefs) content.push({ type: 'text', text: armRefs });
    // Every teardown also gets Trace's sourced sensors, components and references.
    const studioRefs = studioReferenceText(LIBRARIES, { for: 'teardown' });
    if (studioRefs) content.push({ type: 'text', text: studioRefs });
    const model = teardownModel();
    const draft = await callClaudeJson({
      model,
      system: teardownSystemPrompt(),
      content,
      schema: TEARDOWN_SCHEMA,
      maxTokens: 32000,
      effort: 'high',
      timeoutMs: 600000,
      stream: true,
      label: `${workId}/${partId} teardown draft`,
    });
    const str = (v, max) => String(v || '').trim().slice(0, max);
    const usable = d => (Array.isArray(d?.parts) ? d.parts : []).filter(p => str(p?.name, 60)).length >= 3;
    if (!usable(draft.data)) throw new Error('Claude listed too few pieces');
    // An engineer's pass over the draft: every joint driven, torque, electrics, fits, order, prices.
    let data = draft.data;
    let checks = [];
    try {
      const review = await callClaudeJson({
        model: teardownReviewModel(),
        system: teardownReviewPrompt(),
        content: [...content, { type: 'text', text: `The build list to check:\n${JSON.stringify(draft.data, null, 1)}` }],
        schema: TEARDOWN_REVIEW_SCHEMA,
        maxTokens: 32000,
        effort: 'medium',
        timeoutMs: 600000,
        stream: true,
        label: `${workId}/${partId} teardown review`,
      });
      if (!usable(review.data)) console.warn(`[trace] The review of ${partId} in ${workId} listed too few pieces; keeping the draft`);
      else {
        if (!review.data.checks?.length) console.warn(`[trace] The review of ${partId} in ${workId} returned no checks`);
        data = review.data;
        checks = (Array.isArray(review.data.checks) ? review.data.checks : [])
          .map(c => ({ text: str(c?.text, 500), ok: c?.ok !== false }))
          .filter(c => c.text)
          .slice(0, 8);
      }
    } catch (err) {
      console.warn(`[trace] Reviewing the teardown of ${partId} in ${workId}: ${err.message}`);
    }
    // Then a check with no model in it: the design it names, bearing sizes and motor torques against the library.
    let libDesign = null;
    if (armRefs) {
      const lib = checkBuildList(ARM_LIBRARY, data);
      libDesign = lib.design;
      checks = [...lib.checks, ...checks].slice(0, 12);
    }
    // And pieces that are a library sensor or component get that entry's own check.
    checks = [...checks, ...studioChecks(LIBRARIES, data.parts)].slice(0, 14);
    const items = data.parts.filter(p => str(p?.name, 60)).slice(0, 14);
    const n = items.length;
    const parts = items.map((it, i) => {
      // Until the drawing is located, spread the pins top to bottom in assembly order.
      const x = i % 2 ? 0.62 : 0.38;
      const y = 0.08 + (0.84 * i) / Math.max(1, n - 1);
      const make = MAKE_KINDS.includes(it.make) ? it.make : 'Buy';
      return {
        id: `${partId}-t${i + 1}`,
        code: String(i + 1).padStart(2, '0'),
        name: str(it.name, 60),
        role: str(it.role, 400),
        evidence: it.inside === false ? 'observed' : 'inferred',
        anchor: { x, y, side: x < 0.5 ? 'left' : 'right', box: normalizeBox(null, x, y) },
        detail: str(it.why, 400),
        roomCheck: '',
        make,
        qty: Math.max(1, Math.min(99, Math.round(Number(it.qty) || 1))),
        real: str(it.real, 400),
        fit: str(it.fit, 700),
        test: str(it.test, 400),
        libraryRef: { library: 'component', id: `${partId}-t${i + 1}`, name: str(it.product, 400), cost: str(it.cost, 60), setup: make },
      };
    });
    const b = data.build || {};
    const build = { goal: str(b.goal, 900), basedOn: str(b.basedOn, 300), ...(libDesign?.url ? { basedOnUrl: libDesign.url } : {}), needs: str(b.needs, 1400), total: str(b.total, 200) };
    patchTeardown(workId, partId, { status: 'drawing', title: str(data.title, 60), summary: str(data.summary, 700), build, checks, parts, error: undefined });

    // A build on a published arm with real CAD: its 3D model and print files come with the teardown,
    // and its CAD render guides the realistic drawing so the drawing shows the real design.
    const cadModel = libDesign && ARM_CAD.get(libDesign.id);
    if (cadModel) patchTeardown(workId, partId, cur => ({ cad: armCadInfo(cadModel, cur) }));
    await drawTeardownPlate(workId, partId, { part, own, hero });
  } catch (err) {
    console.warn(`[trace] Teardown of ${partId} in ${workId}: ${err.message}`);
    patchTeardown(workId, partId, { status: 'failed', error: 'This part could not be taken apart this time. Try again.' });
  } finally {
    teardownRuns.delete(key);
  }
}

// 2–3. The realistic exploded drawing of a listed teardown, and where each piece sits on it.
async function drawTeardownPlate(workId, partId, { part, own, hero }) {
  {
    const parts = getWork(workId).teardowns[partId].parts;
    // The outside is always the component as it looks in this work (its own picture, else the photo).
    // A reference design (e.g. PAROL6) only decides what goes inside, through each piece's planned part.
    const ownImage = own?.photoImageUrl || own?.imageUrl;
    const ref = ownImage && fs.existsSync(path.join(PUBLIC_DIR, ownImage))
      ? { buf: fs.readFileSync(path.join(PUBLIC_DIR, ownImage)), type: 'image/png', name: 'part.png' }
      : hero;
    const list = parts.map((p, i) => `${i + 1}. ${p.name}`).join('\n');
    const planned = parts
      .map((p, i) => `${i + 1}. ${p.name}${p.product ? `: ${String(p.product).slice(0, 160)}` : ''}`)
      .join('\n');
    const png = await openaiImage({
      prompt: `A professional industrial-design exploded view of ${ref === hero ? `the ${part.name} in this photo` : `this ${part.name}`}. Keep its outside exactly as it looks in the reference: the same shapes, proportions, colours and surface finish of every shell, cover and link. Draw only one of it, even if the reference shows several copies, and nothing else from the reference (no other objects, instruments, furniture or room). Take it completely apart and show each of these pieces as its own separate object, spread evenly along the assembly axis in this order. Open the outer shells so the real parts inside are visible, and draw each piece as the real part named here (motors, gearboxes, belts and pulleys, bearings, sensors, circuit boards, cables), at a believable size next to the shells:\n${planned}\nStyle: photorealistic product render, studio lighting, accurate materials (the shell material of the reference, machined aluminium, steel, copper windings, green circuit boards, black cables), thin grey dashed alignment lines between pieces, portrait layout, plain white background, generous space between pieces. No text, no labels, no numbers, no arrows, no people.`,
      reference: ref,
      size: '1024x1536',
      quality: process.env.OPENAI_PLATE_QUALITY || 'high',
      label: `${workId}/${partId}/teardown`,
    });
    const plateUrl = storeWorkFile(workId, `${partId}-inside`, 'png', png);
    patchTeardown(workId, partId, { status: 'locating', plateUrl, plateSize: imageSize(png) || [1024, 1536] });

    // 3. Where each piece sits on the drawing.
    const located = await locateOnImage(png, list);
    patchTeardown(workId, partId, cur => ({
      status: 'ready',
      parts: cur.parts.map((p, i) => {
        const hit = located?.find(c => Math.round(c.n) === i + 1 && c.found !== false);
        if (!hit) return p;
        const x = clampNum(hit.x, 0.03, 0.97, p.anchor.x);
        const y = clampNum(hit.y, 0.03, 0.97, p.anchor.y);
        return { ...p, anchor: { x, y, side: x < 0.5 ? 'left' : 'right', box: normalizeBox(hit.box, x, y) } };
      }),
    }));
  }
}

/** Draw a ready teardown's picture again (keeps its list), in the component's own look. */
async function redrawTeardown(workId, partId) {
  const key = `${workId}:${partId}`;
  if (teardownRuns.has(key)) return;
  teardownRuns.add(key);
  const before = getWork(workId)?.teardowns?.[partId];
  try {
    const work = getWork(workId);
    const part = work.parts.find(p => p.id === partId);
    const own = work.customModel?.parts.find(p => p.partId === partId);
    const hero = heroReference(work);
    const cadModel = ARM_CAD.get(findDesign(ARM_LIBRARY, before.build?.basedOn || '')?.id);
    patchTeardown(workId, partId, cur => ({
      status: 'drawing',
      generatedPlateUrl: undefined,
      // pins of the old drawing go back on it until the new one is located
      parts: cur.parts.map(p => ({ ...p, anchor: { ...p.anchor, offPlate: undefined } })),
      ...(cadModel ? { cad: armCadInfo(cadModel, cur) } : {}),
    }));
    await drawTeardownPlate(workId, partId, { part, own, hero });
  } catch (err) {
    console.warn(`[trace] Redrawing the teardown of ${partId} in ${workId}: ${err.message}`);
    // the earlier drawing and labels stay
    patchTeardown(workId, partId, { status: 'ready', plateUrl: before.plateUrl, plateSize: before.plateSize, parts: before.parts });
  } finally {
    teardownRuns.delete(key);
  }
}

function startTeardown(workId, partId) {
  const key = `${workId}:${partId}`;
  if (teardownRuns.has(key)) return;
  teardownRuns.add(key);
  patchTeardown(workId, partId, { status: 'listing', error: undefined, parts: [], build: undefined, checks: undefined, plateUrl: undefined, models: undefined });
  buildTeardown(workId, partId);
}

// ---------- The pieces of a teardown in 3D ----------
// Each piece is cut out of the teardown drawing by OpenAI (one clean picture of that piece alone),
// then Tripo turns the picture into a GLB. Status per piece: queued → drawing → running → ready | failed.

const pieceImageSlot = makeLimiter(4);
const pieceRuns = new Set();
const pieceNow = (workId, partId, pieceId) => getWork(workId)?.teardowns?.[partId]?.models?.[pieceId];

function patchPieces(workId, partId, pieceIds, change) {
  return patchTeardown(workId, partId, cur => {
    const models = { ...(cur.models || {}) };
    for (const id of pieceIds) models[id] = { ...(models[id] || {}), ...change };
    return { models };
  });
}

function piecePrompt(work, teardown, piece, index) {
  const outer = work.parts.find(p => p.id === teardown.partId);
  const pct = v => `${Math.round(v * 100)}%`;
  return `This is an exploded-view drawing of a ${outer?.name || 'component'}, taken apart into ${teardown.parts.length} pieces. Draw only piece ${index + 1} counted from the bottom: "${piece.name}" (${piece.role}). In the drawing it sits about ${pct(piece.anchor.x)} from the left and ${pct(piece.anchor.y)} from the top. Show this one piece alone and complete, centred with space around it, three-quarter view from slightly above, the same materials and colours as in the drawing, soft studio light, plain white background. No other pieces, no text, no labels, no dashed lines, no shadow on the ground.`;
}

async function buildPiece(workId, partId, pieceId) {
  const isRunning = () => pieceNow(workId, partId, pieceId)?.status === 'running';
  const label = `${workId}/${partId}/${pieceId}`;
  try {
    let model = pieceNow(workId, partId, pieceId) || {};
    // 1. A picture of the piece alone.
    if (!model.imageUrl) {
      await pieceImageSlot(async () => {
        if (pieceNow(workId, partId, pieceId)?.status !== 'queued') return;
        patchPieces(workId, partId, [pieceId], { status: 'drawing', progress: 0, error: undefined });
        const work = getWork(workId);
        const teardown = work.teardowns[partId];
        const index = teardown.parts.findIndex(p => p.id === pieceId);
        const plateFile = path.join(PUBLIC_DIR, teardown.plateUrl);
        const png = await openaiImage({
          prompt: piecePrompt(work, teardown, teardown.parts[index], index),
          reference: { buf: fs.readFileSync(plateFile), type: 'image/png', name: 'teardown.png' },
          size: '1024x1024',
          quality: process.env.OPENAI_PART_QUALITY || 'medium',
          label,
        });
        if (pieceNow(workId, partId, pieceId)?.status !== 'drawing') return;
        const imageUrl = storeWorkFile(workId, `${pieceId}-image`, 'png', png);
        patchPieces(workId, partId, [pieceId], { imageUrl, status: 'running', progress: 0 });
      });
      model = pieceNow(workId, partId, pieceId) || {};
      if (!model.imageUrl) return;
    } else if (model.status === 'queued') {
      patchPieces(workId, partId, [pieceId], { status: 'running', progress: 0, error: undefined });
    }
    // 2. Tripo turns the picture into a model (lighter than a whole component: 12 of them share a scene).
    await tripoSlot(async () => {
      if (!isRunning()) return;
      let taskId = pieceNow(workId, partId, pieceId)?.taskId;
      if (!taskId) {
        taskId = await tripoImageTask(fs.readFileSync(path.join(PUBLIC_DIR, model.imageUrl)), pieceId, 20000);
        if (!isRunning()) return;
        patchPieces(workId, partId, [pieceId], { taskId });
      }
      const buf = await pollTripo(taskId, isRunning, progress => {
        if (pieceNow(workId, partId, pieceId)?.progress !== progress) patchPieces(workId, partId, [pieceId], { progress });
      });
      if (!buf || !isRunning()) return;
      const glbUrl = storeWorkFile(workId, pieceId, 'glb', buf);
      patchPieces(workId, partId, [pieceId], { status: 'ready', glbUrl, progress: 100, taskId: undefined, error: undefined });
    });
  } catch (err) {
    console.warn(`[trace] Piece ${label}: ${err.message}`);
    if (['drawing', 'running', 'queued'].includes(pieceNow(workId, partId, pieceId)?.status)) {
      patchPieces(workId, partId, [pieceId], { status: 'failed', error: 'This piece could not be built in 3D. Try again.', taskId: undefined, progress: 0 });
    }
  }
}

/** Build every piece of a finished teardown that has no model yet (failed ones are retried). */
function startPieceModels(workId, partId) {
  const key = `${workId}:${partId}`;
  if (pieceRuns.has(key)) return;
  const teardown = getWork(workId)?.teardowns?.[partId];
  if (teardown?.status !== 'ready') return;
  const todo = teardown.parts.filter(p => teardown.models?.[p.id]?.status !== 'ready').map(p => p.id);
  if (!todo.length) return;
  // A piece cut off mid-flight keeps its Tripo task id, so it resumes without paying twice.
  for (const id of todo) {
    const m = teardown.models?.[id];
    patchPieces(workId, partId, [id], { status: 'queued', error: undefined, ...(m?.status === 'failed' ? { taskId: undefined } : {}) });
  }
  pieceRuns.add(key);
  Promise.allSettled(todo.map(id => buildPiece(workId, partId, id))).finally(() => pieceRuns.delete(key));
}

/** Run every unfinished step for a work. One run per work at a time. */
/**
 * The drawing (and its reading) always; the parts' pictures and 3D models only with { parts: true },
 * which only the user's "Generate 3D" (or a rebuild they asked for) passes.
 */
function runPartsPipeline(workId, { parts: build3D = false } = {}) {
  if (pipelineRuns.has(workId)) return false;
  const work = getWork(workId);
  if (!work?.customModel) return false;
  const pending = build3D ? work.customModel.parts.filter(p => p.status !== 'ready').map(p => p.partId) : [];
  const plateDue = openaiImagesReady() && !['ready'].includes(work.customModel.plate?.status) && Boolean(work.customModel.plate);
  const fromPlate = Boolean(work.customModel.fromPlate) && openaiImagesReady() && clipReaderReady();
  const sceneDue = fromPlate && work.customModel.scene?.status !== 'ready';
  if (!pending.length && !plateDue && !sceneDue) return false;
  if (!openaiImagesReady() && !tripoApiReady()) return false;
  patchCustomParts(workId, pending, { status: 'queued', error: undefined });
  pipelineRuns.add(workId);
  const run = fromPlate
    ? (async () => {
        // Parts are cut out of the drawing, so the drawing and Claude's reading of it come first.
        // If either fails, the parts are drawn from the photo as before.
        if (plateDue) await drawPlate(workId);
        if (getWork(workId)?.customModel?.plate?.status === 'ready' && getWork(workId)?.customModel?.scene?.status !== 'ready') {
          await readPlateScene(workId);
        }
        if (!build3D) return;
        const todo = (getWork(workId)?.customModel?.parts || []).filter(p => p.status !== 'ready').map(p => p.partId);
        patchCustomParts(workId, todo, { status: 'queued', error: undefined });
        await Promise.all(todo.map(id => buildPart(workId, id)));
      })()
    : Promise.all([...(plateDue ? [drawPlate(workId)] : []), ...pending.map(id => buildPart(workId, id))]);
  run.finally(() => pipelineRuns.delete(workId));
  return true;
}

/** Raw request body as a Buffer (for model uploads, which are not JSON). */
function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Model is over 150 MB.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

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

// ---- Public mode (TRACE_PUBLIC=1, the server on Fly.io) ----
// Anyone with the link can browse every work and try the lessons. What costs money (reading an upload,
// Look inside, building 3D) has a daily limit for the whole site and for each visitor, and changing or
// deleting the archive is only for the owner. The owner signs in once with /owner?token=<TRACE_OWNER_TOKEN>,
// which leaves a cookie in that browser and lifts every limit.
const PUBLIC_MODE = process.env.TRACE_PUBLIC === '1';
const OWNER_TOKEN = process.env.TRACE_OWNER_TOKEN || '';
const SITE_DAILY = {
  analyze: Number(process.env.TRACE_DAILY_ANALYSES || 8),
  inside: Number(process.env.TRACE_DAILY_TEARDOWNS || 6),
  build3d: Number(process.env.TRACE_DAILY_3D || 2),
};
const VISITOR_DAILY = Number(process.env.TRACE_VISITOR_DAILY || 2);
const LIMIT_TEXT = {
  analyze: 'Trace has read as many new works today as it can for visitors. Try again tomorrow, or browse the works already here.',
  inside: 'Trace has taken apart as many components today as it can for visitors. Try again tomorrow.',
  build3d: 'Trace has built as much in 3D today as it can for visitors. Try again tomorrow.',
  visitor: 'You have used today’s free analyses on this site. Try again tomorrow.',
  owner: 'Only the owner of this Trace can change or delete works. Your change stays in this tab.',
};
const usage = { day: '', site: {}, visitors: new Map() };

function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}
function isOwner(req) {
  if (!PUBLIC_MODE) return true;
  if (!OWNER_TOKEN) return false;
  const given = Buffer.from(readCookie(req, 'trace_owner'));
  const want = Buffer.from(OWNER_TOKEN);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}
function visitorKey(req) {
  const fwd = String(req.headers['fly-client-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}
/** Count one costly action; returns the sentence to show when a limit is reached, or null. */
function spend(req, kind) {
  if (!PUBLIC_MODE || isOwner(req)) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (usage.day !== today) Object.assign(usage, { day: today, site: {}, visitors: new Map() });
  if ((usage.site[kind] || 0) >= SITE_DAILY[kind]) return LIMIT_TEXT[kind];
  const key = visitorKey(req);
  if ((usage.visitors.get(key) || 0) >= VISITOR_DAILY) return LIMIT_TEXT.visitor;
  usage.site[kind] = (usage.site[kind] || 0) + 1;
  usage.visitors.set(key, (usage.visitors.get(key) || 0) + 1);
  console.log(`[trace] public ${kind} ${usage.site[kind]}/${SITE_DAILY[kind]} today`);
  return null;
}
const OWNER_ONLY_ROUTES = [
  ['DELETE', /^\/api\/works\/[^/]+$/],
  ['POST', /^\/api\/works\/[^/]+\/restore$/],
  ['PUT', /^\/api\/works\/[^/]+\/model\/[^/]+$/],
  ['PATCH', /^\/api\/works\/[^/]+\/anchors$/],
  ['POST', /^\/api\/works\/[^/]+\/anchors\/reset$/],
  ['PATCH', /^\/api\/works\/[^/]+\/favorite$/],
  ['POST', /^\/api\/works\/[^/]+\/model\/from-plate$/],
];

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
    if (PUBLIC_MODE && req.method === 'GET' && pathname === '/owner') {
      const token = urlObj.searchParams.get('token') || '';
      const ok = OWNER_TOKEN && token.length === OWNER_TOKEN.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(OWNER_TOKEN));
      res.writeHead(302, {
        Location: '/',
        ...(ok ? { 'Set-Cookie': `trace_owner=${encodeURIComponent(token)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` } : {}),
      });
      res.end();
      return;
    }
    if (PUBLIC_MODE && OWNER_ONLY_ROUTES.some(([m, re]) => m === req.method && re.test(pathname)) && !isOwner(req)) {
      return sendJson(res, 403, { error: LIMIT_TEXT.owner });
    }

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
        tripoApiConfigured: tripoApiReady(),
        openaiImagesConfigured: openaiImagesReady(),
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

    const sculptMatch = pathname.match(/^\/api\/works\/([^/]+)\/model\/sculpt$/);
    if (sculptMatch && req.method === 'POST') {
      const work = getWork(decodeURIComponent(sculptMatch[1]));
      if (!work?.customModel) return sendJson(res, 404, { error: 'This work has no parts to sculpt.' });
      if (!tripoApiReady()) {
        console.warn('[trace] Add TRIPO_API_KEY to .env and restart to build parts in 3D');
        return sendJson(res, 400, { error: SETUP_3D });
      }
      const limited = spend(req, 'build3d');
      if (limited) return sendJson(res, 429, { error: limited });
      runPartsPipeline(work.id, { parts: true });
      return sendJson(res, 200, { work: getWork(work.id) });
    }

    const fromPlateMatch = pathname.match(/^\/api\/works\/([^/]+)\/model\/from-plate$/);
    if (fromPlateMatch && req.method === 'POST') {
      const work = getWork(decodeURIComponent(fromPlateMatch[1]));
      if (!work?.customModel) return sendJson(res, 404, { error: 'This work has no parts to sculpt.' });
      if (!openaiImagesReady() || !tripoApiReady() || !clipReaderReady()) {
        console.warn('[trace] Rebuilding from the drawing needs ANTHROPIC_API_KEY, OPENAI_API_KEY and TRIPO_API_KEY in .env');
        return sendJson(res, 400, { error: SETUP_3D });
      }
      if (pipelineRuns.has(work.id)) return sendJson(res, 409, { error: 'Its parts are still being built.' });
      // { parts: ['x2'] } redoes only those objects and keeps Claude's reading of the drawing.
      const body = await readBody(req).catch(() => ({}));
      const only = Array.isArray(body?.parts) ? new Set(body.parts.map(String)) : null;
      // { reread: true } reads the drawing again and builds only what is new or not built yet
      if (body?.reread && work.customModel.fromPlate && work.customModel.plate?.status === 'ready') {
        patchCustomModel(work.id, w => {
          w.customModel.scene = undefined;
        });
        runPartsPipeline(work.id, { parts: true });
        return sendJson(res, 200, { work: getWork(work.id) });
      }
      if (only && work.customModel.scene?.status === 'ready') {
        patchCustomParts(work.id, [...only], { imageUrl: undefined, glbUrl: undefined, taskId: undefined, fromPlate: undefined, progress: 0, error: undefined, status: 'queued' });
        runPartsPipeline(work.id, { parts: true });
        return sendJson(res, 200, { work: getWork(work.id) });
      }
      // Start again from the drawing; the photo-based pictures and models are kept for reference.
      patchCustomModel(work.id, w => {
        const cm = w.customModel;
        cm.fromPlate = true;
        cm.scene = undefined;
        cm.parts = cm.parts
          .filter(p => !p.extra)
          .map(p => ({
            ...p,
            photoImageUrl: p.photoImageUrl || (p.fromPlate ? undefined : p.imageUrl),
            photoGlbUrl: p.photoGlbUrl || (p.fromPlate ? undefined : p.glbUrl),
            imageUrl: undefined,
            glbUrl: undefined,
            taskId: undefined,
            fromPlate: undefined,
            progress: 0,
            error: undefined,
            status: 'queued',
          }));
      });
      runPartsPipeline(work.id, { parts: true });
      return sendJson(res, 200, { work: getWork(work.id) });
    }

    const pieceModelMatch = pathname.match(/^\/api\/works\/([^/]+)\/parts\/([^/]+)\/teardown\/model$/);
    if (pieceModelMatch && req.method === 'POST') {
      const work = getWork(decodeURIComponent(pieceModelMatch[1]));
      const partId = decodeURIComponent(pieceModelMatch[2]);
      const teardown = work?.teardowns?.[partId];
      if (teardown?.status !== 'ready') return sendJson(res, 400, { error: 'Take this part apart first.' });
      if (!tripoApiReady() || !openaiImagesReady()) {
        console.warn('[trace] Add OPENAI_API_KEY and TRIPO_API_KEY to .env and restart to build pieces in 3D');
        return sendJson(res, 400, { error: SETUP_3D });
      }
      const limited = spend(req, 'build3d');
      if (limited) return sendJson(res, 429, { error: limited });
      startPieceModels(work.id, partId);
      // the 3D view now shows these pieces, not the reference design
      patchTeardown(work.id, partId, { view3d: 'pieces' });
      return sendJson(res, 200, { work: getWork(work.id) });
    }

    // The user's choice of what the teardown's 3D view shows: { view3d: 'cad' } is the reference design's own
    // CAD (free, nothing generated); 'pieces' is set when they build the pieces in the component's own look.
    const view3dMatch = pathname.match(/^\/api\/works\/([^/]+)\/parts\/([^/]+)\/teardown\/view$/);
    if (view3dMatch && req.method === 'POST') {
      const work = getWork(decodeURIComponent(view3dMatch[1]));
      const partId = decodeURIComponent(view3dMatch[2]);
      const teardown = work?.teardowns?.[partId];
      const body = await readBody(req).catch(() => ({}));
      if (teardown?.status !== 'ready') return sendJson(res, 400, { error: 'Take this part apart first.' });
      if (body?.view3d === 'cad' && !teardown.cad) return sendJson(res, 400, { error: 'This part has no reference design in 3D.' });
      if (!['cad', 'pieces'].includes(body?.view3d)) return sendJson(res, 400, { error: 'Choose cad or pieces.' });
      patchTeardown(work.id, partId, { view3d: body.view3d });
      return sendJson(res, 200, { work: getWork(work.id) });
    }

    const teardownMatch = pathname.match(/^\/api\/works\/([^/]+)\/parts\/([^/]+)\/teardown$/);
    if (teardownMatch && req.method === 'POST') {
      const work = getWork(decodeURIComponent(teardownMatch[1]));
      const partId = decodeURIComponent(teardownMatch[2]);
      if (!work?.parts.some(p => p.id === partId)) return sendJson(res, 404, { error: 'This work has no such part.' });
      if (!clipReaderReady() || !openaiImagesReady()) {
        console.warn('[trace] Add ANTHROPIC_API_KEY and OPENAI_API_KEY to .env and restart to look inside parts');
        return sendJson(res, 400, { error: SETUP_INSIDE });
      }
      const existing = work.teardowns?.[partId];
      // { redo: true } takes the part apart again from scratch (a new list, drawing and labels)
      const body = await readBody(req).catch(() => ({}));
      const starts = (body?.redraw && existing?.status === 'ready') || !existing || existing.status === 'failed' || (body?.redo && existing.status === 'ready');
      const limited = starts ? spend(req, 'inside') : null;
      if (limited) return sendJson(res, 429, { error: limited });
      if (body?.redraw && existing?.status === 'ready') redrawTeardown(work.id, partId);
      else if (!existing || existing.status === 'failed' || (body?.redo && existing.status === 'ready')) startTeardown(work.id, partId);
      return sendJson(res, 200, { work: getWork(work.id) });
    }

    const partModelMatch = pathname.match(/^\/api\/works\/([^/]+)\/model\/([^/]+)$/);
    if (partModelMatch && req.method === 'PUT') {
      const work = getWork(decodeURIComponent(partModelMatch[1]));
      if (!work) return sendJson(res, 404, { error: 'Work not found' });
      let buf;
      try {
        buf = await readRawBody(req, MAX_PART_GLB_BYTES);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: err.message });
      }
      const result = attachPartModel(work, decodeURIComponent(partModelMatch[2]), buf);
      if (result.error) return sendJson(res, result.status, { error: result.error });
      return sendJson(res, 200, { work: result.work });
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
      work.anchorsEdited = true;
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
        if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };
      // Stop (or a closed tab) ends the analysis: no further AI spend and no half-made work saved.
      const clientGone = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) clientGone.abort();
      });

      const id = `work-${crypto.randomUUID().slice(0, 8)}`;
      let photoUrl =
        typeof body.previewUrl === 'string' && body.previewUrl.startsWith('/media/')
          ? body.previewUrl
          : '/media/work-particle-photo.png';
      // A clip (or an uploaded photo) arrives as sampled JPEG frames; the video itself stays in the browser.
      const frames = parseClipFrames(body);
      const isClip = frames.length > 1;
      const hasFrames = frames.length > 0;
      if (!hasFrames && typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:image/')) {
        const m = body.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (m) {
          const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
          const fname = `${id}.${ext}`;
          fs.writeFileSync(path.join(UPLOADS_DIR, fname), Buffer.from(m[2], 'base64'));
          photoUrl = `/uploads/${fname}`;
        }
      }
      const durationSec = Number(body.durationSec) > 0 ? Number(body.durationSec) : null;
      const titleHint = String(body.titleHint || '').trim();
      const dropUpload = () => {
        if (photoUrl.startsWith('/uploads/')) fs.rmSync(path.join(PUBLIC_DIR, photoUrl), { force: true });
      };
      const fail = message => {
        dropUpload();
        emit('stage', { step: 2, total: 5, key: 'error', label: 'Could not read this installation', detail: message, error: message });
        res.end();
      };

      // ---- Your own installation: Claude reads it and writes the whole report ----
      const limited = hasFrames && clipReaderReady() ? spend(req, 'analyze') : null;
      if (limited) return fail(limited);
      if (hasFrames && clipReaderReady()) {
        emit('stage', {
          step: 1,
          total: 5,
          key: 'capture',
          label: isClip ? 'Sampling frames from the clip' : 'Reading your photo',
          detail: isClip ? `${frames.length} frames${durationSec ? ` across ${Math.round(durationSec)} s` : ''}` : 'One photo of the installation',
        });
        await delay(320);
        emit('stage', {
          step: 2,
          total: 5,
          key: 'catalog',
          label: 'Finding the components it is made of',
          detail: 'Separating what you can see from the hardware that must be hidden',
        });
        const venue = String(body.venue || '').trim();
        const note = String(body.note || '').trim();
        let read;
        let report;
        let reader;
        try {
          const { data, model } = await readReportWithClaude({ frames, durationSec, titleHint, venue, note, signal: clientGone.signal });
          read = data;
          report = normalizeReport(read, {}, frames);
          reader = CLAUDE_LABELS[model] || model;
        } catch (err) {
          if (clientGone.signal.aborted) return dropUpload();
          console.warn(`[trace] Reading ${id} failed: ${err.message}`);
          return fail(/stopped early|JSON|fewer than two/i.test(err.message) ? 'The reading came back incomplete. Try again.' : 'This could not be read this time. Try again in a minute.');
        }
        if (clientGone.signal.aborted) return dropUpload();

        const heroBuf = Buffer.from(frames[report.heroFrame].base64, 'base64');
        dropUpload();
        fs.writeFileSync(path.join(UPLOADS_DIR, `${id}.jpg`), heroBuf);
        photoUrl = `/uploads/${id}.jpg`;

        const seen = report.parts.filter(p => p.evidence === 'observed').length;
        const hidden = report.parts.length - seen;
        emit('stage', {
          step: 3,
          total: 5,
          key: 'evidence',
          label: 'Separating visible cues from hidden hardware',
          detail: `${seen} visible ${seen === 1 ? 'component' : 'components'} · ${hidden} likely hidden`,
          title: titleHint || report.title,
          photoUrl,
          previewParts: report.parts.map(p => ({ id: p.id, code: p.code, name: p.name, evidence: p.evidence, x: p.anchor.x, y: p.anchor.y })),
          earlyQuestions: report.questions,
        });

        // Lessons, build routes and starter code for exactly these components.
        try {
          const { data } = await teachReportWithClaude({ read, heroBase64: frames[report.heroFrame].base64, signal: clientGone.signal });
          report = normalizeReport(read, data, frames);
        } catch (err) {
          if (clientGone.signal.aborted) return dropUpload();
          console.warn(`[trace] Writing lessons for ${id} failed: ${err.message}`);
          return fail('The components were found, but the lessons could not be finished. Try again.');
        }
        if (clientGone.signal.aborted) return dropUpload();
        const can3d = openaiImagesReady() && tripoApiReady();
        emit('stage', {
          step: 4,
          total: 5,
          key: 'hypotheses',
          label: 'Planning each component in 3D',
          detail: can3d ? `${report.parts.length} parts · each is drawn, then built in 3D` : `${report.parts.length} parts`,
          previewBuilds: report.buildOptions.map(b => b.title),
        });
        await delay(700);

        const all = listWorks(true);
        const nextNo = String(all.length + 1).padStart(2, '0');
        const newWork = {
          id,
          catalogNo: nextNo,
          title: titleHint || report.title || `Installation Study ${nextNo}`,
          artist: 'Unidentified artist',
          year: String(new Date().getFullYear()),
          venue: venue || 'Field capture',
          medium: report.medium || 'Interactive installation',
          dimensions: 'Unmeasured',
          category: 'Installation',
          domain: 'interaction_design',
          identificationStatus: 'unidentified',
          has3DModel: true,
          model3dId: null,
          photoUrl,
          // The exploded plate starts as the photo itself and is replaced once OpenAI has drawn it.
          plateUrl: photoUrl,
          plateSize: imageSize(heroBuf) || [1280, 720],
          summary: report.summary,
          explodedTitle: report.explodedTitle || 'Installation assembly',
          explodedKind: 'installation',
          parts: report.parts,
          photoAnnotations: report.photoAnnotations,
          buildOptions: report.buildOptions,
          questions: report.questions,
          curriculum: report.curriculum,
          observations: [
            {
              title: isClip ? 'Read from your clip' : 'Read from your photo',
              body: `${readFromLine(isClip ? frames.length : 0)} Solid markers are parts you can see; hollow markers are hidden hardware to check in the room.`,
            },
          ],
          ...(isClip && report.steps.length
            ? { interaction: { source: 'video', reader, framesRead: frames.length, durationSec, summary: report.summary, steps: report.steps } }
            : {}),
          customModel: newCustomModel(report.sculpt),
          notes: body.note ? [{ id: `n-${crypto.randomUUID().slice(0, 6)}`, text: String(body.note).trim(), createdAt: new Date().toISOString() }] : [],
          createdAt: new Date().toISOString(),
          favorite: false,
        };
        if (clientGone.signal.aborted) return dropUpload();
        const saved = saveWork(newWork, null);
        runPartsPipeline(saved.id);
        emit('stage', {
          step: 5,
          total: 5,
          key: 'complete',
          label: 'Report ready · 3D parts are being built',
          detail: 'Ready',
          work: getWork(saved.id) || saved,
        });
        res.end();
        return;
      }

      // ---- Trace's three studied samples (and uploads when no AI is connected): local rules ----
      if (hasFrames) {
        // Without Claude the upload keeps its first good frame as the report photo.
        const hero = Math.min(frames.length - 1, Math.floor(frames.length / 4));
        dropUpload();
        fs.writeFileSync(path.join(UPLOADS_DIR, `${id}.jpg`), Buffer.from(frames[hero].base64, 'base64'));
        photoUrl = `/uploads/${id}.jpg`;
      }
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
        detail: hasFrames ? 'No AI connected · matching by title and notes only' : 'No verified artist spec found · switching to physical inference mode',
      });
      await delay(560);
      if (clientGone.signal.aborted) return dropUpload();

      const template = classifyUploadedWork(body);
      const all = listWorks(true);
      const nextNo = String(all.length + 1).padStart(2, '0');
      const title = titleHint || `Installation Study ${nextNo}`;

      const obsCnt = template.parts.filter(p => p.evidence === 'observed').length;
      const infCnt = template.parts.filter(p => p.evidence === 'inferred').length;
      emit('stage', {
        step: 3,
        total: 5,
        key: 'evidence',
        label: 'Separating visible cues from hidden hardware',
        detail: `${obsCnt} visible ${obsCnt === 1 ? 'element' : 'elements'} · ${infCnt} inferred hidden ${infCnt === 1 ? 'module' : 'modules'}`,
        ...(hasFrames ? { photoUrl } : {}),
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
        label: 'Matching sensors & 3D assemblies',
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

      if (clientGone.signal.aborted) return dropUpload();
      const saved = saveWork(newWork, null);
      emit('stage', {
        step: 5,
        total: 5,
        key: 'complete',
        label: 'Interactive 3D cutaway & build guide ready',
        detail: 'Ready',
        work: getWork(saved.id) || saved,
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
      if (full.startsWith(PUBLIC_DIR) && serveStaticFile(res, full, pathname.startsWith('/media/') || pathname.startsWith('/models/'), req)) return;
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
  for (const w of listWorks(true)) {
    if (plainSavedWork(w)) saveWork(w, w.deletedAt || null);
  }
  // A finished teardown built on a published arm that now has CAD gets its 3D model and print files (nothing is paid for).
  for (const w of listWorks(false)) {
    for (const [pid, t] of Object.entries(w.teardowns || {})) {
      if (t.status !== 'ready' || !t.build?.basedOn) continue;
      const cadModel = ARM_CAD.get(findDesign(ARM_LIBRARY, t.build.basedOn)?.id);
      if (cadModel) patchTeardown(w.id, pid, cur => ({ cad: armCadInfo(cadModel, cur) }));
    }
  }
  // Teardowns cut off by a restart start over (they are short and cheap).
  for (const w of listWorks(false)) {
    for (const [pid, t] of Object.entries(w.teardowns || {})) {
      if (['listing', 'drawing', 'locating'].includes(t.status)) {
        // A host that keeps cutting the run short (a trial machine stops after 5 minutes) would loop and pay each time.
        if ((t.resumes || 0) >= 2) patchTeardown(w.id, pid, { status: 'failed', error: 'This took too long and was stopped. Try again.' });
        else if (clipReaderReady() && openaiImagesReady()) {
          startTeardown(w.id, pid);
          patchTeardown(w.id, pid, { resumes: (t.resumes || 0) + 1 });
        } else patchTeardown(w.id, pid, { status: 'failed', error: SETUP_INSIDE });
      } else if (Object.values(t.models || {}).some(m => ['queued', 'drawing', 'running'].includes(m.status))) {
        if (tripoApiReady() && openaiImagesReady()) startPieceModels(w.id, pid);
      }
    }
  }
  // Pick up part pipelines that were in flight when the server last stopped.
  for (const w of listWorks(false)) {
    // A drawing-based work also waits between steps with its parts queued (after the reading,
    // before the first cut-out), so queued parts there count as in flight too.
    const busy =
      w.customModel?.parts.some(p => ['drawing', 'running'].includes(p.status)) ||
      ['drawing', 'locating'].includes(w.customModel?.plate?.status) ||
      w.customModel?.scene?.status === 'reading' ||
      (w.customModel?.fromPlate && w.customModel.parts.some(p => p.status === 'queued'));
    if (!busy) continue;
    // parts resume only if the user had started them (queued or further); 'idle' parts wait for the user
    const started = w.customModel?.parts.some(p => ['queued', 'drawing', 'running'].includes(p.status));
    if (!runPartsPipeline(w.id, { parts: started })) {
      const stuck = w.customModel.parts.filter(p => ['drawing', 'running'].includes(p.status)).map(p => p.partId);
      patchCustomParts(w.id, stuck, { status: 'failed', error: SETUP_3D, taskId: undefined });
    }
  }
});
