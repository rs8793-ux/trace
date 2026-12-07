import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
// Never touch the real archive database.
process.env.TRACE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-catalog-test-'));
after(() => fs.rmSync(process.env.TRACE_DATA_DIR, { recursive: true, force: true }));
const { textCandidates } = await import('../server/analysis.mjs');

const works = [
  { id: 'met-1', title: 'Wheat Field with Cypresses', titleZh: '', artist: 'Vincent van Gogh', date: '1889' },
  { id: 'ng-1', title: 'Wheat Field with Cypresses', titleZh: '', artist: 'Vincent van Gogh', date: '1889' },
  { id: 'x-1', title: 'Untitled', titleZh: '', artist: 'Agnes Martin', date: '1977' },
  { id: 'x-2', title: 'Untitled', titleZh: '', artist: 'Cy Twombly', date: '1970' },
  { id: 'x-3', title: 'The Harvesters', titleZh: '', artist: 'Pieter Bruegel the Elder', date: '1565' },
];
const search = () => works;

test('title plus artist and year on the label is a confident match', () => {
  const [top] = textCandidates('The Harvesters\nPieter Bruegel the Elder, 1565\nOil on wood', search);
  assert.equal(top.artwork.id, 'x-3');
  assert.ok(top.score >= 0.83);
});

test('a long title alone needs confirmation', () => {
  const [top] = textCandidates('The Harvesters\nOil on wood', search);
  assert.equal(top.artwork.id, 'x-3');
  assert.ok(top.score < 0.83);
});

test('"Untitled" alone matches nothing; with the artist it finds the right one', () => {
  assert.equal(textCandidates('Untitled\nAcrylic on canvas', search).length, 0);
  const [top] = textCandidates('Untitled\nCy Twombly\n1970', search);
  assert.equal(top.artwork.id, 'x-2');
});

test('two records that fit the label equally are both left for confirmation', () => {
  const ranked = textCandidates('Wheat Field with Cypresses\nVincent van Gogh, 1889', search);
  assert.equal(ranked[0].ambiguous, true);
  assert.ok(ranked[0].score < 0.83 && ranked[1].score < 0.83);
});

test('typing the label details links the right record, or offers close ones', async () => {
  const { matchByName } = await import('../server/analysis.mjs');
  assert.equal(matchByName({ title: 'The Harvesters', artist: 'Pieter Bruegel the Elder', year: '1565' }, search).status, 'matched');
  const choose = matchByName({ title: 'Wheat Field with Cypresses', artist: 'Vincent van Gogh' }, search);
  assert.equal(choose.status, 'choose');
  assert.ok(choose.candidates.length >= 2);
  assert.equal(matchByName({ title: 'Murmur Field', artist: 'Studio Ostra' }, search).status, 'none');
  assert.equal(matchByName({ title: 'Harvesters', artist: 'Bruegel' }, search).candidates[0]?.artwork.id, 'x-3');
});
