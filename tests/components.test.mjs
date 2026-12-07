import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.TRACE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-components-test-'));
const { importComponents, extractComponentCues, matchComponents, componentsForRecord, componentSchema } = await import('../server/components.mjs');
const { clampExploded } = await import('../server/vision.mjs');
const { db } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(process.env.TRACE_DATA_DIR, { recursive: true, force: true }); });

test('the component library validates and imports', () => {
  const counts = importComponents();
  assert.ok(counts.items >= 30 && counts.cues >= 35);
  const bad = JSON.parse(fs.readFileSync('data/component-profiles.json', 'utf8'));
  bad.components[0].capabilities.made_up = 2;
  assert.equal(componentSchema.safeParse(bad).success, false);
});

test('a vibrating controller with soft grips and a thumbstick ranks the matching parts', () => {
  const cues = extractComponentCues('It vibrates, has soft rubbery grips and a thumbstick, and you recharge it over USB-C');
  for (const id of ['vibrates', 'soft_grip', 'thumbstick', 'port', 'rechargeable']) assert.ok(cues.includes(id), id);
  const ids = matchComponents(cues, { limit: 6 }).candidates.map(c => c.id);
  for (const id of ['haptic_motor', 'overmolded_grip', 'potentiometer']) assert.ok(ids.includes(id), id);
});

test('one-piece metal rules out an injection-molded shell', () => {
  const { candidates } = matchComponents(extractComponentCues('整块金属，一体成型，没有接缝，很重'));
  assert.equal(candidates[0].id, 'cnc_unibody');
  assert.ok(!candidates.slice(0, 3).some(c => c.id === 'injection_molded_shell'));
});

test('components are only offered for products and installations', () => {
  const record = { notes: [{ text: 'It vibrates' }], questions: [], analysis: { semanticDomain: 'graphic_design' } };
  assert.equal(componentsForRecord(record).candidates.length, 0);
  assert.ok(componentsForRecord({ ...record, analysis: { semanticDomain: 'product_design' } }).candidates.length > 0);
});

const lookup = (library, id) => ({ component: { haptic_motor: { id: 'haptic_motor', name: 'Haptic vibration motor', shape: 'cylinder', source: { url: 'https://en.wikipedia.org/wiki/Haptic_technology' } } }, sensor: {} })[library][id] || null;

test('exploded views keep observed parts and drop hidden parts with no library entry', () => {
  const view = clampExploded({ kind: 'product', title: 'Controller', caveat: 'Internals unknown.', parts: [
    { id: 'top', name: 'Top shell', shape: 'shell', size: [16, 3, 10], position: [0, 2, 0], evidence: 'observed', color: '#ffffff' },
    { id: 'bottom', name: 'Bottom shell', shape: 'shell', size: [16, 3, 10], position: [0, -2, 0], evidence: 'observed' },
    { id: 'motor', name: 'Rumble motor', shape: 'cylinder', size: [2, 3, 2], position: [5, 0, 0], evidence: 'inferred', componentId: 'haptic_motor' },
    { id: 'mystery', name: 'Secret chip', shape: 'block', size: [1, 1, 1], position: [0, 0, 0], evidence: 'inferred' },
  ] }, { lookup });
  assert.deepEqual(view.parts.map(p => p.id), ['top', 'bottom', 'motor']);
  assert.equal(view.parts[2].libraryRef.id, 'haptic_motor');
  assert.equal(view.parts[2].libraryRef.sourceUrl, 'https://en.wikipedia.org/wiki/Haptic_technology');
});

test('exploded views survive sloppy model output', () => {
  const view = clampExploded({ kind: 'weird', parts: [
    { name: 'A', shape: 'hexagon', size: [1, 'x', 3], position: [0, 0], evidence: 'seen' },
    { id: 'A', name: 'B', shape: 'panel', size: [99999, 1, 1], position: [0, 1, 0], evidence: 'observed', color: 'red' },
  ] }, { lookup });
  // An unknown evidence level is treated as inferred and, with no library entry, dropped; one part is too few.
  assert.equal(view, null);
  const kept = clampExploded({ parts: [
    { id: 'a', name: 'A', shape: 'hexagon', size: [1, 'x', 3], position: [0, 0], evidence: 'observed' },
    { id: 'a', name: 'B', shape: 'panel', size: [99999, 1, 1], position: [0, 1, 0], evidence: 'observed', color: 'red' },
  ] }, { lookup });
  assert.equal(kept.kind, 'product');
  assert.equal(kept.parts[0].shape, 'block');
  assert.deepEqual(kept.parts[0].size, [1, 10, 3]);
  assert.deepEqual(kept.parts[0].position, [0, 0, 0]);
  assert.notEqual(kept.parts[0].id, kept.parts[1].id);
  assert.equal(kept.parts[1].size[0], 2000);
  assert.equal(kept.parts[1].color, undefined);
  assert.equal(clampExploded(null), null);
});
