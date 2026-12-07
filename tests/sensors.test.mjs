import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.TRACE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-sensors-test-'));
const { importSensors, extractBehaviors, matchSensors, sensorsForRecord, librarySchema } = await import('../server/sensors.mjs');
const { db } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(process.env.TRACE_DATA_DIR, { recursive: true, force: true }); });

test('the library validates and imports', () => {
  const counts = importSensors();
  assert.ok(counts.sensors >= 20 && counts.behaviors >= 15);
  const bad = JSON.parse(fs.readFileSync('data/sensor-profiles.json', 'utf8'));
  bad.sensors[0].capabilities.made_up = 2;
  assert.equal(librarySchema.safeParse(bad).success, false);
});

test('behaviors come out of a Chinese description', () => {
  const b = extractBehaviors('房间很暗，我站着不动粒子也会跟着我的轮廓，两个人一起进去都有反应');
  for (const id of ['dark_room', 'responds_when_still', 'body_outline', 'several_people']) assert.ok(b.includes(id), id);
  assert.ok(!b.includes('motion_only'));
});

test('dark room + follows body + still + several people ranks a depth camera first and drops PIR and webcams', () => {
  const { candidates } = matchSensors(['dark_room', 'responds_when_still', 'body_outline', 'several_people']);
  assert.equal(candidates[0].id, 'depth_camera');
  assert.equal(candidates[0].fit, 'strong');
  const ids = candidates.map(c => c.id);
  assert.ok(!ids.includes('pir'));
  assert.ok(!ids.includes('optical_flow'));
});

test('"only reacts while moving" favors PIR and optical flow', () => {
  const ids = matchSensors(extractBehaviors('When I walk in it lights up, but it stops when I stand still')).candidates.map(c => c.id);
  assert.ok(ids.slice(0, 3).includes('pir'));
  assert.ok(ids.includes('optical_flow'));
});

test('getting closer lists several distance sensors', () => {
  const ids = matchSensors(extractBehaviors('越靠近声音越大')).candidates.map(c => c.id);
  for (const id of ['ultrasonic', 'tof', 'depth_camera']) assert.ok(ids.includes(id), id);
});

test('touching a wall surface points to capacitive touch', () => {
  assert.equal(matchSensors(extractBehaviors('摸墙上的图案会发光')).candidates[0].id, 'capacitive');
});

test("Trace's own question lines are ignored; answers and notes count", () => {
  const record = { notes: [{ text: 'Does it react when you stand still?\nYes' }, { text: '踩上地垫会出现水波' }], questions: [{ id: 'q', question: 'Does it react when you stand still?', answer: '' }], analysis: {} };
  const result = sensorsForRecord(record);
  assert.deepEqual(result.behaviors.map(b => b.id), ['pressure']);
  assert.deepEqual(result.candidates.slice(0, 2).map(c => c.id).sort(), ['fsr_mat', 'load_cell']);
});

test('every one-tap phrase on the report is understood', () => {
  const expected = {
    'It changed as I walked closer.': 'approach',
    'It followed the outline of my body.': 'body_outline',
    'It stopped when I stood still.': 'motion_only',
    'It still reacted when I stood still.': 'responds_when_still',
    'It reacted when I touched it.': 'touch',
    'It reacted to sound or my voice.': 'sound',
    'Several people could use it at once.': 'several_people',
    'The room was dark.': 'dark_room',
  };
  for (const [phrase, id] of Object.entries(expected)) assert.ok(extractBehaviors(phrase).includes(id), `${phrase} -> ${id}`);
  assert.ok(!extractBehaviors('It stopped when I stood still.').includes('responds_when_still'));
});

test('conditions alone never make a sensor a candidate when a trigger was described', () => {
  const { candidates } = matchSensors(['body_outline', 'dark_room', 'several_people', 'responds_when_still', 'position']);
  const ids = candidates.map(c => c.id);
  assert.ok(!ids.includes('fsr_mat') && !ids.includes('capacitive'), ids.join(','));
  assert.equal(candidates[0].id, 'depth_camera');
  assert.equal(candidates.find(c => c.id === 'lidar2d')?.fit ?? 'possible', 'possible');
});

test('a condition alone (dark room) lists no sensors', () => {
  assert.equal(matchSensors(['dark_room']).candidates.length, 0);
  assert.equal(matchSensors(['dark_room', 'responds_when_still']).candidates.length, 0);
});
