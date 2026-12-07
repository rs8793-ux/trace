// Precision checks against the real installed knowledge library (data/knowledge-seed.json).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-retrieval-test-'));
process.env.TRACE_DATA_DIR = scratch;
const { importKnowledge, retrieveForRecord, searchKnowledge } = await import('../server/knowledge.mjs');
const { db } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(scratch, { recursive: true, force: true }); });
importKnowledge({ file: path.resolve('data/knowledge-seed.json') });

const oilPainting = { id: 'met-x', source: 'met', medium: 'Oil on canvas', sourceClassification: 'Paintings', tags: ['Painting'], domains: ['painting'] };
const record = (notes, extra = {}) => ({ notes: notes.map((text, i) => ({ id: String(i), text })), sections: [], artwork: oilPainting, analysis: {}, ...extra });

test('a typed question that the library does not cover returns no match, not the oil-painting entry', () => {
  const result = retrieveForRecord(record([]), { query: '我想重点练习这幅画的构图' });
  assert.equal(result.status, 'no_match');
  assert.equal(result.items.length, 0);
});

test('a covered question is answered from the question itself, ahead of record metadata', () => {
  const result = retrieveForRecord(record([]), { query: '这幅画的罩染是怎么做的' });
  assert.equal(result.tier, 'your question');
  assert.equal(result.items[0].id, 'painting-glazing');
});

test('when notes match nothing, record-based references say so plainly', () => {
  const result = retrieveForRecord(record(['我想重点练习这幅画的构图']));
  assert.equal(result.tier, 'the collection record');
  assert.match(result.items[0].retrievalReason, /Nothing in the library matched your notes/);
});

test('the newest matching note wins over an older one', () => {
  const result = retrieveForRecord(record(['画面里有很多厚涂笔触', '讲解员说用的是深度摄像头'], { artwork: null }));
  assert.equal(result.tier, 'your notes');
  assert.equal(result.items[0].id, 'interaction-kinect-depth');
});

test('Chinese study words reach English entries', () => {
  assert.ok(searchKnowledge('粒子效果怎么做').items.some(item => item.id === 'interaction-particle-system'));
  assert.ok(searchKnowledge('投影怎么对齐到墙面').items.some(item => item.id === 'interaction-projection-mapping'));
});

test("Trace's own question in an answer note does not drive retrieval", () => {
  const r = record(['Can you add the title, artist or a photo of the wall label?\nAdd a wall label'], { artwork: null, questions: [{ id: 'identity', question: '能补充作品名称、作者或一张展签照片吗？', options: [], answer: 'Add a wall label' }] });
  const result = retrieveForRecord(r);
  assert.ok(!result.items.some(item => item.id === 'graphic-type-roles'), 'the word "title" from Trace\'s question must not match typography');
});
