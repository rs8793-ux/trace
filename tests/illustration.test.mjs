import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.TRACE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-illustration-test-'));
const { illustrationPrompt, illustrationStatus, ensureIllustration, signatureOf, clampAnchors, drawIllustration, pngSize, LOCATE_VERSION, ILLUSTRATIONS } = await import('../server/illustration.mjs');
const { layoutCallouts } = await import('../app/callouts.ts');
const { db, DATA } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(process.env.TRACE_DATA_DIR, { recursive: true, force: true }); });

const view = { kind: 'product', title: 'Controller', caveat: '', parts: [
  { id: 'top', name: 'Top shell', role: '', shape: 'shell', size: [16, 3, 10], position: [0, 2, 0], evidence: 'observed' },
  { id: 'motor', name: 'Rumble motor', role: '', shape: 'cylinder', size: [2, 2, 2], position: [5, 0, 0], evidence: 'inferred' },
] };
const photo = path.join(DATA, 'photo.png');
fs.writeFileSync(photo, Buffer.from('89504e470d0a1a0a', 'hex'));
db.prepare('INSERT INTO assets(id,name,type,path,sha256,bytes,created_at) VALUES(?,?,?,?,?,?,?)').run('asset1', 'photo.png', 'image/png', photo, 'x', 8, new Date().toISOString());
const record = { id: 'r1', assets: [{ id: 'asset1' }], exploded: view };
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test('the prompt follows the work’s style, lists the grounded parts and forbids text', () => {
  const product = illustrationPrompt(view);
  assert.match(product, /photorealistic studio product render/);
  assert.match(product, /1\. Top shell\n2\. Rumble motor \(hidden inside/);
  assert.match(product, /no text, letters, numbers, labels/);
  assert.match(product, /pure white \(#FFFFFF\) background/);
  assert.doesNotMatch(illustrationPrompt({ ...view, kind: 'installation' }), /paper background|paper grain|warm-grey/);
  assert.match(illustrationPrompt({ ...view, kind: 'installation' }), /isometric exploded technical illustration[\s\S]*standing visitor/);
});

test('without an OpenAI key the report says so and nothing is drawn', () => {
  delete process.env.OPENAI_API_KEY;
  assert.equal(illustrationStatus(record).status, 'unavailable');
  assert.equal(ensureIllustration(record).status, 'unavailable');
  assert.equal(illustrationStatus({ id: 'x' }).status, 'none');
});

test('a drawing runs in the background, then shows with callout anchors', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-real';
  let draws = 0;
  const draw = async () => { draws++; return { file: 'drawn.png', model: 'test-model' }; };
  const locate = async () => [{ id: 'motor', x: 0.7, y: 0.4 }, { id: 'top', x: 0.3, y: 0.2 }];
  assert.equal(illustrationStatus(record).status, 'missing');
  assert.equal(ensureIllustration(record, { draw, locate }).status, 'pending');
  assert.equal(ensureIllustration(record, { draw, locate }).status, 'pending'); // no second job
  await settle();
  const ready = illustrationStatus(record);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.file, 'drawn.png');
  assert.equal(ready.anchors.length, 2);
  assert.equal(draws, 1);
  ensureIllustration(record, { draw, locate }); // already up to date
  await settle();
  assert.equal(draws, 1);
});

test('a new part list means a new drawing; a failure is reported, and redraw retries', async () => {
  const changed = { ...record, exploded: { ...view, parts: [...view.parts, { ...view.parts[0], id: 'pcb', name: 'Main board' }] } };
  assert.notEqual(signatureOf(changed.exploded), signatureOf(view));
  assert.equal(illustrationStatus(changed).status, 'missing');
  ensureIllustration(changed, { draw: async () => { throw new Error('quota exceeded'); }, locate: async () => [] });
  await settle();
  const failed = illustrationStatus(changed);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /quota exceeded/);
  assert.equal(ensureIllustration(changed, { draw: async () => ({ file: 'b.png', model: 'm' }), locate: async () => [] }).status, 'failed'); // not retried on its own
  ensureIllustration(changed, { force: true, draw: async () => ({ file: 'b.png', model: 'm' }), locate: async () => [] });
  await settle();
  assert.equal(illustrationStatus(changed).status, 'ready');
});

test('a redraw deletes the drawing it replaces', async () => {
  const other = { ...record, id: 'r3' };
  fs.mkdirSync(ILLUSTRATIONS, { recursive: true });
  fs.writeFileSync(path.join(ILLUSTRATIONS, 'old.png'), 'x');
  ensureIllustration(other, { draw: async () => ({ file: 'old.png', model: 'm' }), locate: async () => [] });
  await settle();
  fs.writeFileSync(path.join(ILLUSTRATIONS, 'new.png'), 'x');
  ensureIllustration(other, { force: true, draw: async () => ({ file: 'new.png', model: 'm' }), locate: async () => [] });
  await settle();
  assert.equal(illustrationStatus(other).file, 'new.png');
  assert.ok(!fs.existsSync(path.join(ILLUSTRATIONS, 'old.png')));
  assert.ok(fs.existsSync(path.join(ILLUSTRATIONS, 'new.png')));
});

test('a callout that cannot be placed does not stop the drawing', async () => {
  const other = { ...record, id: 'r2' };
  ensureIllustration(other, { draw: async () => ({ file: 'c.png', model: 'm' }), locate: async () => { throw new Error('vision down'); } });
  await settle();
  const state = illustrationStatus(other);
  assert.equal(state.status, 'ready');
  assert.deepEqual(state.anchors, []);
});

test('drawing calls the edits endpoint with the photo and saves the returned image', async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('png-bytes').toString('base64') }] }), { status: 200 }); };
  const drawn = await drawIllustration(view, { path: photo, type: 'image/png' }, { fetchImpl });
  assert.equal(sent.url, 'https://api.openai.com/v1/images/edits');
  assert.equal(sent.init.body.get('model'), 'gpt-image-2.6-sunburst');
  assert.equal(sent.init.body.get('size'), '1536x1024');
  assert.ok(sent.init.body.get('image[]') instanceof Blob);
  assert.equal(fs.readFileSync(path.join(ILLUSTRATIONS, drawn.file), 'utf8'), 'png-bytes');
  const failing = async () => new Response(JSON.stringify({ error: { message: 'Invalid model' } }), { status: 400 });
  await assert.rejects(drawIllustration(view, { path: photo, type: 'image/png' }, { fetchImpl: failing }), /Invalid model/);
});

test('anchors are kept only for known parts inside the image', () => {
  assert.deepEqual(clampAnchors([{ id: 'top', x: 0.2, y: 0.3 }, { id: 'top', x: 0.5, y: 0.5 }, { id: 'ghost', x: 0.1, y: 0.1 }, { id: 'motor', x: 60, y: 40 }, { id: 'motor', x: 1.4, y: 0.2 }], view),
    [{ id: 'top', x: 0.2, y: 0.3 }, { id: 'motor', x: 0.6, y: 0.4 }]);
});

test('each part keeps a tidy outline when the model gives a usable one', () => {
  assert.deepEqual(clampAnchors([
    { id: 'top', x: 0.5, y: 0.3, box: { x0: 0.7, y0: 0.4, x1: 0.3, y1: 0.2 } }, // corners swapped
    { id: 'motor', x: 60, y: 40, box: { x0: 55, y0: 35, x1: 66, y1: 47 } }, // percentages
  ], view), [
    { id: 'top', x: 0.5, y: 0.3, box: { x0: 0.3, y0: 0.2, x1: 0.7, y1: 0.4 } },
    { id: 'motor', x: 0.6, y: 0.4, box: { x0: 0.55, y0: 0.35, x1: 0.66, y1: 0.47 } },
  ]);
  // A sliver or a broken outline is dropped; the callout point stays.
  assert.deepEqual(clampAnchors([{ id: 'top', x: 0.5, y: 0.3, box: { x0: 0.5, y0: 0.3, x1: 0.51, y1: 0.6 } }, { id: 'motor', x: 0.2, y: 0.2, box: { x0: 'a' } }], view),
    [{ id: 'top', x: 0.5, y: 0.3 }, { id: 'motor', x: 0.2, y: 0.2 }]);
});

test('an older drawing is located again once, without being redrawn', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-real';
  fs.mkdirSync(ILLUSTRATIONS, { recursive: true });
  const header = Buffer.from('89504e470d0a1a0a0000000d49484452000004000000060008060000001f15c489', 'hex'); // 1024 x 1536
  fs.writeFileSync(path.join(ILLUSTRATIONS, 'kept.png'), header);
  assert.deepEqual(pngSize('kept.png'), [1024, 1536]);
  const old = { id: 'r-old', assets: [{ id: 'asset1' }], exploded: view };
  db.prepare('INSERT INTO illustrations(record_id,signature,status,data,updated_at) VALUES(?,?,?,?,?)').run(old.id, signatureOf(view), 'ready', JSON.stringify({ file: 'kept.png', model: 'm', anchors: [{ id: 'top', x: 0.3, y: 0.2 }] }), new Date().toISOString());
  let draws = 0, locates = 0;
  const draw = async () => { draws++; return { file: 'never.png', model: 'm' }; };
  const locate = async () => { locates++; return [{ id: 'top', x: 0.3, y: 0.2, box: { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.3 } }]; };
  const first = ensureIllustration(old, { draw, locate });
  assert.equal(first.status, 'ready');
  assert.equal(first.locating, true); // the report checks back for the outlines
  assert.equal(ensureIllustration(old, { draw, locate }).locating, true); // no second job
  await settle();
  const ready = ensureIllustration(old, { draw, locate });
  assert.equal(ready.locating, undefined);
  assert.equal(ready.file, 'kept.png');
  assert.deepEqual(ready.size, [1024, 1536]);
  assert.deepEqual(ready.anchors[0].box, { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.3 });
  assert.equal(JSON.parse(db.prepare('SELECT data FROM illustrations WHERE record_id=?').get(old.id).data).located, LOCATE_VERSION);
  assert.equal(draws, 0);
  assert.equal(locates, 1);
});

test('labels go in two even columns, never overlap, and leaders end at the label', () => {
  // Four parts on the left half: the two nearest the middle move across so both columns get labels.
  const points = [{ id: 'a', x: 150, y: 100 }, { id: 'b', x: 180, y: 105 }, { id: 'c', x: 190, y: 200 }, { id: 'd', x: 120, y: 250 }];
  const placed = layoutCallouts(points, 400, 300, { widths: { a: 60, b: 60, c: 60, d: 60 } });
  const left = placed.filter(p => p.side === 'left'), right = placed.filter(p => p.side === 'right');
  assert.equal(left.length, 2);
  assert.deepEqual(right.map(p => p.id).sort(), ['b', 'c']);
  for (const column of [left, right]) for (let i = 1; i < column.length; i++) assert.ok(column[i].ly - column[i - 1].ly >= 30);
  const a = placed.find(p => p.id === 'a');
  assert.deepEqual([a.lx, a.ex, a.ey], [10, 70, a.ly]); // leader meets the label's inner edge
  assert.equal(placed.find(p => p.id === 'b').lx, 390);
  // A part far from the middle stays on its own side.
  assert.equal(layoutCallouts([{ id: 'x', x: 20, y: 50 }, { id: 'y', x: 30, y: 90 }, { id: 'z', x: 40, y: 130 }], 400, 300).filter(p => p.side === 'left').length, 3);
});

test('a label that would cover its own part sits above it, inside the frame', () => {
  const [label] = layoutCallouts([{ id: 'p', x: 40, y: 150 }], 400, 300, { widths: { p: 100 } });
  assert.ok(label.ly + 12 < 150);
  assert.equal(label.ey, label.ly + 12); // the leader drops from the label's bottom edge
  const [top] = layoutCallouts([{ id: 'q', x: 40, y: 5 }], 400, 300, { widths: { q: 100 } });
  assert.ok(top.ly >= 22);
  const crowded = layoutCallouts(Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, x: 300, y: 290 })), 400, 300);
  assert.ok(Math.max(...crowded.map(p => p.ly)) <= 278);
});
