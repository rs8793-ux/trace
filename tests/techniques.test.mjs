import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.TRACE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-techniques-test-'));
const { importTechniques, extractCues, matchTechniques, techniquesForRecord, techniqueSchema } = await import('../server/techniques.mjs');
const { db } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(process.env.TRACE_DATA_DIR, { recursive: true, force: true }); });

test('the library validates and imports', () => {
  const counts = importTechniques();
  assert.ok(counts.items >= 25 && counts.cues >= 30);
  const bad = JSON.parse(fs.readFileSync('data/technique-profiles.json', 'utf8'));
  bad.techniques[0].capabilities.made_up = 2;
  assert.equal(techniqueSchema.safeParse(bad).success, false);
});

test('thick raised paint with visible strokes on an oil painting ranks impasto first', () => {
  const cues = extractCues('颜料很厚，笔触很明显，是油画');
  for (const id of ['raised_paint', 'visible_strokes', 'medium_oil']) assert.ok(cues.includes(id), id);
  const { candidates } = matchTechniques(cues);
  assert.equal(candidates[0].id, 'impasto');
  assert.equal(candidates[0].fit, 'strong');
  assert.ok(!candidates.some(c => c.id === 'sfumato'));
});

test('glowing see-through color points to glazing', () => {
  assert.equal(matchTechniques(extractCues('The colours glow, almost translucent, like jewels')).candidates[0].id, 'glazing');
});

test('a print with fine hatching and a plate mark points to etching, not woodcut', () => {
  const ids = matchTechniques(extractCues('Etching. Fine cross-hatching and a plate mark around the image')).candidates.map(c => c.id);
  assert.equal(ids[0], 'etching');
  assert.ok(!ids.slice(0, 2).includes('woodcut'));
});

test('flat colour layers that do not line up point to screenprint or risograph', () => {
  const ids = matchTechniques(extractCues('海报，平涂的色块，套色有点错位')).candidates.map(c => c.id);
  assert.ok(ids.slice(0, 2).includes('screenprint'));
});

test('the medium alone (context) does not produce a technique list', () => {
  assert.equal(matchTechniques(extractCues('Oil on canvas')).candidates.length, 0);
});

test('label text adds context; the student and model add what is visible', () => {
  const record = { notes: [{ text: '远处的山越来越淡' }], questions: [], analysis: { ocrText: 'Oil on canvas', visualCues: ['visible_strokes'] }, artwork: null };
  const result = techniquesForRecord(record);
  assert.ok(result.described);
  assert.ok(result.cues.some(c => c.id === 'medium_oil'), 'label adds the medium');
  assert.ok(result.candidates.some(c => c.id === 'aerial_perspective'));
});

test('every one-tap phrase on the report is understood', () => {
  const expected = {
    'Thick raised paint.': 'raised_paint', 'Visible brushstrokes.': 'visible_strokes', 'The color seems to glow.': 'luminous_depth',
    'Soft, smoky edges.': 'soft_edges', 'Separate dots of color.': 'dots', 'Fine cross-hatching.': 'fine_etched_lines',
    'Flat color layers, slightly misregistered.': 'flat_color_layers', 'A printed dot pattern up close.': 'halftone_dots',
    'Fine layer lines on the surface.': 'layer_lines', 'Chisel marks.': 'tool_marks', 'Finger marks in the clay.': 'finger_marks', 'Crackle in the glaze.': 'glaze_crackle',
  };
  for (const [phrase, id] of Object.entries(expected)) assert.ok(extractCues(phrase).includes(id), `${phrase} -> ${id}`);
});

test('an oil painting never lists printmaking techniques', () => {
  const ids = matchTechniques(['visible_strokes', 'raised_paint', 'medium_oil']).candidates.map(c => c.id);
  assert.equal(ids[0], 'impasto');
  for (const id of ['monotype', 'etching', 'woodcut', 'screenprint']) assert.ok(!ids.includes(id), id);
});

test('interactive works get no painting or print techniques', () => {
  const record = { notes: [], questions: [], analysis: { semanticDomain: 'interaction_design', visualCues: ['luminous_depth', 'visible_strokes'] }, artwork: null };
  assert.equal(techniquesForRecord(record).candidates.length, 0);
});
