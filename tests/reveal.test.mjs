import { test } from 'node:test';
import assert from 'node:assert/strict';
const { bandsFor, bandOffset, revealFrame, labelsShown } = await import('../app/reveal.ts');

test('one band per part; cuts go through the emptiest row between parts', () => {
  const bands = bandsFor([{ y: 0.6 }, { y: 0.1 }, { y: 0.9 }, { y: 0.3 }, { y: 0.14 }]);
  assert.equal(bands.length, 4); // parts at 0.10 and 0.14 share a band
  const round = list => list.map(band => [band.y0, band.y1].map(value => Math.round(value * 1000) / 1000));
  assert.deepEqual(round(bands), [[0, 0.22], [0.22, 0.45], [0.45, 0.75], [0.75, 1]]);
  assert.equal(bandsFor([]).length, 4); // no anchors: even slices
  // With ink: rows are inked except one blank row at 0.70, so the cut between 0.6 and 0.9 moves there.
  const ink = Array.from({ length: 100 }, (_, row) => row === 70 ? 0 : 0.2);
  assert.equal(round(bandsFor([{ y: 0.6 }, { y: 0.9 }], ink))[0][1], 0.705);
  // Bands start pulled toward the middle: the top one down, the bottom one up.
  assert.ok(bandOffset(bands[0]) > 0 && bandOffset(bands[3]) < 0);
});

test('the sequence goes photo → drawing → apart → labels, and settles at both ends', () => {
  const start = revealFrame(0), end = revealFrame(1);
  assert.deepEqual([start.photoOpacity, start.drawingOpacity, start.explode, start.photoBlur], [1, 0, 0, 0]);
  assert.deepEqual([end.photoOpacity, end.drawingOpacity, end.explode, end.photoBlur], [0, 1, 1, 0]);
  const middle = revealFrame(0.25);
  assert.ok(middle.photoOpacity < 1 && middle.drawingOpacity > 0 && middle.explode === 0); // handover before parts move
  assert.ok(middle.photoBlur > 0 && middle.photoBlur <= 3);
  let last = -1;
  for (let p = 0; p <= 1; p += 0.05) { const { explode } = revealFrame(p); assert.ok(explode >= last); last = explode; }
  assert.equal(labelsShown(0.86, false), false);
  assert.equal(labelsShown(0.9, false), true);
  assert.equal(labelsShown(0.86, true), true); // no flicker on the way back
  assert.equal(labelsShown(0.8, true), false);
});
