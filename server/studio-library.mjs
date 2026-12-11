// Trace's studio libraries (data/libraries/): sensors, components and processes, techniques, and
// knowledge references. Like the robot-arm library, they are used twice:
// 1. studioReferenceText() gives the reading and teardown calls the entries, so components are named,
//    checked in the room and built from known sensors and parts instead of the model's memory alone.
// 2. matchStudioEntry() / studioChecks() then match what came back against the entries with no model
//    involved: a matched component gets the library's id, and a teardown piece gets the library's test.

const KNOWLEDGE_DOMAINS = new Set(['interaction_design', 'product_design', 'sculpture']);

const clip = (s, max) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const list = v => (Array.isArray(v) ? v : []).filter(Boolean);

function sensorLine(s) {
  const ex = list(s.examples).join(', ');
  return `- ${s.name}${ex ? ` (e.g. ${ex})` : ''}: ${clip(s.detects, 160)} Range ${s.range || '?'}; cost ${s.cost || '?'}. Room test: ${clip(s.test, 180)}`;
}

function componentLine(c) {
  const aka = list(c.aka).join(', ');
  return `- ${c.name}${aka ? ` (${aka})` : ''}: ${clip(c.role, 120)} Looks like: ${clip(c.looksLike, 110)} Check: ${clip(c.test, 150)}`;
}

function techniqueLine(t) {
  return `- ${t.name} (${t.domain}): looks like ${clip(t.looksLike, 110)} Check: ${clip(t.test, 140)}`;
}

function knowledgeLine(k) {
  const no = list(k.cannotConclude).map(x => clip(x, 120)).join(' ');
  return `- ${k.title}: ${clip(k.summary, 170)}${no ? ` Cannot conclude: ${no}` : ''}`;
}

/**
 * The libraries as text for a Claude call. `for: 'read'` includes techniques (what a surface shows);
 * `for: 'teardown'` leaves them out, since a teardown is about what is inside.
 */
export function studioReferenceText(L, { for: use = 'read' } = {}) {
  const sensors = list(L.sensors);
  const components = list(L.components);
  const techniques = use === 'read' ? list(L.techniques).filter(t => t.domain !== 'painting') : [];
  const knowledge = list(L.knowledge).filter(k => KNOWLEDGE_DOMAINS.has(k.domain));
  if (!sensors.length && !components.length) return '';
  const how =
    use === 'read'
      ? `Use it as follows:
- When a component is one of the sensors or components below, name its typical product after that entry (typicalName = the entry's name or one of its examples) and base its roomCheck on the entry's room test or check.
- When choosing which hidden sensor is likely, weigh what the frames show against what each sensor detects and its range: pick the one that explains the behaviour, and say why.
- Respect every "Cannot conclude" note: never state as fact what it says a photo cannot show.`
      : `Use it as follows:
- When a piece is one of the sensors or components below, use that entry: its examples as the product to buy, its range and limits in the build, and its room test or check in the piece's test.
- Respect every "Cannot conclude" note: never state as fact what it says a photo cannot show.`;
  return [
    `Trace's studio library (sourced sensors, components and processes, and references for art and design students). ${how}`,
    sensors.length ? `Sensors:\n${sensors.map(sensorLine).join('\n')}` : '',
    components.length ? `Components and processes:\n${components.map(componentLine).join('\n')}` : '',
    techniques.length ? `Techniques and finishes:\n${techniques.map(techniqueLine).join('\n')}` : '',
    knowledge.length ? `References:\n${knowledge.map(knowledgeLine).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Words too generic to identify an entry on their own.
const STOP = new Set(['any webcam', 'webcam', 'main board', 'mic module', 'welded housing', 'diffuser', 'touchpad']);

// The short names people actually write for some entries, beside the library's own names.
const EXTRA = {
  pir: ['pir sensor', 'pir'],
  lidar2d: ['lidar'],
  depth_camera: ['kinect', 'realsense', 'depth sensor'],
  thermal: ['thermal camera', 'flir'],
  mmwave: ['mmwave', 'radar sensor'],
  load_cell: ['load cell'],
  pcb_mcu: ['microcontroller', 'arduino', 'esp32', 'raspberry pi pico'],
  dc_motor_mechanism: ['servo', 'stepper', 'gearmotor', 'nema 17', 'nema 23'],
  projector: ['projector'],
  aluminium_extrusion: ['t-slot', 'aluminium extrusion', 'aluminum extrusion', '2020 extrusion'],
  addressable_leds: ['ws2812', 'neopixel', 'led strip'],
  display_module: ['lcd', 'oled'],
  li_battery: ['lipo', 'battery pack'],
  speaker_driver: ['speaker'],
  fdm_print: ['3d printed', '3d-printed', 'petg', 'pla'],
  laser_cut_panel: ['laser-cut', 'laser cut'],
};

function termsOf(entry) {
  const raw = [entry.name, ...list(entry.examples), ...list(entry.aka), ...(EXTRA[entry.id] || [])];
  const out = new Set();
  for (const r of raw) {
    for (const piece of String(r).split(/\s*(?:,|\+|\/|\(|\))\s*/)) {
      const t = piece.toLowerCase().trim();
      if ((t.length >= 4 || t === 'pir' || t === 'lcd' || t === 'pla') && !STOP.has(t) && !t.startsWith('any ')) out.add(t);
    }
  }
  return [...out];
}

let indexCache = null;
function indexOf(L) {
  if (indexCache?.L === L) return indexCache.entries;
  const entries = [
    ...list(L.sensors).map(e => ({ library: 'sensor', e, terms: termsOf(e) })),
    ...list(L.components).map(e => ({ library: 'component', e, terms: termsOf(e) })),
  ];
  indexCache = { L, entries };
  return entries;
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The library entry a text names (sensor or component), or null: the longest matching name wins. */
export function matchStudioEntry(L, ...texts) {
  const text = texts.filter(Boolean).join(' ').toLowerCase();
  if (!text) return null;
  let best = null;
  for (const item of indexOf(L)) {
    for (const t of item.terms) {
      if (best && t.length <= best.term.length) continue;
      if (new RegExp(`(^|[^a-z0-9])${escapeRe(t)}($|[^a-z0-9])`).test(text)) best = { ...item, term: t };
    }
  }
  return best ? { library: best.library, entry: best.e } : null;
}

/** Check lines ({ text, ok }) for teardown pieces that match a library entry: the entry's own test. */
export function studioChecks(L, pieces, max = 3) {
  const checks = [];
  const seen = new Set();
  for (const p of list(pieces)) {
    const m = matchStudioEntry(L, p.product, p.name, p.real);
    if (!m || seen.has(m.entry.id) || !m.entry.test) continue;
    seen.add(m.entry.id);
    checks.push({ text: `${p.name}: matches ${m.entry.name} in Trace's ${m.library} library. Check it: ${m.entry.test}`, ok: true });
    if (checks.length >= max) break;
  }
  return checks;
}
