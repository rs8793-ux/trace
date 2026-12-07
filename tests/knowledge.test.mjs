import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-knowledge-test-'));
process.env.TRACE_DATA_DIR = scratch;
const { importKnowledge, searchKnowledge, knowledgeOverview, retrieveForRecord } = await import('../server/knowledge.mjs');
const { db } = await import('../server/store.mjs');
after(() => { db.close(); fs.rmSync(scratch, { recursive: true, force: true }); });
const file = path.join(scratch, 'knowledge-fixture.json');
function entry(id, title, domain, topics, aliases, summary) {
  return { id, title, domain, topics, aliases, summary,
    principles: ['Compare the effect of one controlled change.'], lookFor: ['Record directly visible features.'],
    cannotConclude: ['This reference does not identify an artwork’s equipment or establish artist intention.'],
    exercise: 'Make a small study and compare the results.',
    source: { title: title + ' reference', url: domain === 'interaction_design' ? 'https://docs.arduino.cc/built-in-examples/analog/AnalogInput/' : 'https://www.tate.org.uk/art/art-terms', organization: domain === 'interaction_design' ? 'Arduino' : 'Tate' },
    reviewedAt: '2026-11-20T00:00:00Z' };
}
const fixture = [
  entry('kb-impasto', 'Impasto brushwork', 'painting', ['oil painting', 'brushstroke', 'surface texture'], ['impasto', '厚涂', '笔触', '油画'], 'Thick paint creates visible surface marks and relief.'),
  entry('kb-chiaroscuro', 'Chiaroscuro and value', 'painting', ['light', 'shadow', 'value'], ['chiaroscuro', 'light and shadow', '光影', '明暗'], 'Light and dark relationships can organize volume and focus.'),
  entry('kb-glazing', 'Oil paint glazing', 'painting', ['oil painting', 'transparent color layers'], ['glazing', '罩染', '油画'], 'Transparent layers alter color relationships.'),
  entry('kb-arduino', 'Arduino analog input sensors', 'interaction_design', ['Arduino', 'analog input', 'sensor'], ['Arduino', '传感器', '模拟输入'], 'An analog sensor signal can be read with analogRead.'),
  entry('kb-depth', 'Depth cameras and body tracking', 'interaction_design', ['depth camera', 'body tracking'], ['Kinect', '深度摄像头', '人体追踪'], 'Depth data and RGB images provide different input signals.'),
  entry('kb-font', 'Typeface classification and pairing', 'graphic_design', ['font', 'typeface', 'typography'], ['font pairing', '字体搭配', '字体', '文字'], 'Typeface families and contrast establish a typographic hierarchy.'),
  entry('kb-color', 'Color contrast and hierarchy', 'graphic_design', ['color', 'contrast', 'hierarchy'], ['color palette', '配色', '色彩'], 'Color contrast can organize visual attention and hierarchy.'),
  entry('kb-joints', 'Product joints and materials', 'product_design', ['joint', 'material', 'manufacturing'], ['joinery', '连接工艺'], 'Joint geometry depends on material and manufacturing constraints.'),
  entry('kb-casting', 'Sculpture casting', 'sculpture', ['casting', 'mold', 'sculpture'], ['casting', '铸造'], 'A mold defines the form of cast material.'),
];
fs.writeFileSync(file, JSON.stringify(fixture));

test('knowledge import preserves citations, domains and an aligned searchable index', () => {
  const result = importKnowledge({ file });
  assert.equal(result.entries, fixture.length);
  assert.equal(result.domains.length, 5);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM knowledge_search').get().n, fixture.length);
  const found = searchKnowledge('Arduino sensor');
  assert.equal(found.items[0].id, 'kb-arduino');
  assert.deepEqual(found.items[0].source, fixture[3].source);
  assert.equal(found.mode, 'local_knowledge');
  assert.ok(found.items[0].matchedTerms.length > 0);
});
test('English painting queries do not return unrelated sensor or font instructions', () => {
  const found = searchKnowledge('How can I study oil painting brushstrokes?');
  assert.equal(found.items[0].id, 'kb-impasto');
  assert.ok(found.items.length > 0);
  assert.ok(found.items.every(item => item.domain === 'painting'));
  assert.ok(!searchKnowledge('oil paint', { domain: 'interaction_design' }).items.length);
});
test('unsegmented Chinese aliases retrieve brushwork, light and sensors', () => {
  assert.equal(searchKnowledge('想了解油画里的厚涂笔触').items[0].id, 'kb-impasto');
  assert.equal(searchKnowledge('如何研究这幅画的光影关系').items[0].id, 'kb-chiaroscuro');
  assert.equal(searchKnowledge('怎么用传感器做作品').items[0].id, 'kb-arduino');
  assert.equal(searchKnowledge('这个海报的字体搭配').items[0].id, 'kb-font');
});
test('an unknown photograph and a study profile do not invent knowledge matches', () => {
  const record = { profile: { major: '交互与新媒体' }, artwork: null, notes: [], sections: [{ evidence: 'observed', body: 'Orange-brown pixels, 46% of the photograph.' }], analysis: { status: 'unidentified', warnings: [], ocrText: '' } };
  const result = retrieveForRecord(record);
  assert.equal(result.status, 'needs_context');
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.context, []);
});
test('real metadata and OCR supply traceable context; model concepts remain observations', () => {
  const painting = retrieveForRecord({ artwork: { medium: 'Oil painting', domains: ['painting'], tags: [] }, notes: [], analysis: { ocrText: 'oil paint glazing' } });
  assert.equal(painting.status, 'matched');
  assert.ok(painting.items.every(item => item.domain === 'painting'));
  assert.ok(painting.context.some(item => item.kind === 'ocr_text'));
  assert.equal(painting.support, 'general_learning_knowledge');
  const visible = retrieveForRecord({ artwork: null, analysis: { semanticDomain: 'interaction_design', visualConcepts: ['body tracking'] }, notes: [] });
  assert.equal(visible.items[0].id, 'kb-depth');
  assert.ok(visible.context.some(item => item.kind === 'model_observation'));
  assert.match(visible.notice, /do not confirm/);
  const manual = retrieveForRecord({ artwork: { source: 'manual', medium: 'Arduino sensor', tags: [], domains: ['interaction_design'] }, notes: [] });
  assert.equal(manual.context[0].kind, 'user_note');
  assert.equal(manual.context.some(item => item.kind === 'collection_metadata'), false);
});
test('an explicit typography question outranks old painting metadata across domains', () => {
  const result = retrieveForRecord({ artwork: { medium: 'oil painting', domains: ['painting'], tags: ['glazing'] }, notes: [{ text: 'oil paint glazing' }] }, { query: 'Why pair these fonts?' });
  assert.equal(result.items[0].id, 'kb-font');
  assert.ok(result.items.every(item => item.domain === 'graphic_design'));
  assert.ok(result.items.every(item => item.retrievalReason.includes('not proof about this work')));
});
test('repeat imports update entries without duplicates or deleting custom knowledge', () => {
  assert.equal(importKnowledge({ file }).changed, false);
  const custom = { ...fixture[0], id: 'custom-student-study', title: 'Personal brushwork study' };
  db.prepare('INSERT INTO knowledge_entries(id,title,domain,data,updated_at) VALUES(?,?,?,?,?)').run(custom.id, custom.title, custom.domain, JSON.stringify(custom), new Date().toISOString());
  const changed = fixture.map(item => item.id === 'kb-impasto' ? { ...item, summary: 'Updated, still source-backed, impasto description.' } : item);
  fs.writeFileSync(file, JSON.stringify(changed));
  const result = importKnowledge({ file });
  assert.equal(result.entries, fixture.length + 1);
  assert.equal(knowledgeOverview().entries, fixture.length + 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM knowledge_search').get().n, fixture.length + 1);
  assert.match(searchKnowledge('impasto').items.find(item => item.id === 'kb-impasto').summary, /^Updated/);
});
test('malformed FTS punctuation is treated as plain query text', () => {
  assert.doesNotThrow(() => searchKnowledge('" OR (Arduino:*) --'));
  assert.equal(searchKnowledge('a I the and').total, 0);
  assert.equal(searchKnowledge('zzzz-not-a-known-concept').total, 0);
  assert.equal(knowledgeOverview().entries, fixture.length + 1);
});
test('the real source corpus resolves natural Chinese and avoids cross-domain depth noise', () => {
  const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const probes = ['为什么这样搭配字体', 'Kinect depth camera', 'Arduino怎么接超声波传感器', '如何分析这幅油画的光影和笔触', 'Compare typography with impasto brushwork', '用了什么文字', '为什么如此配色', 'Arduino motor PWM', 'Arduino 超声波传感器', 'glazing impasto'];
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import {importKnowledge,searchKnowledge} from './server/knowledge.mjs';
    importKnowledge();
    console.log(JSON.stringify(${JSON.stringify(probes)}.map(q=>{const found=searchKnowledge(q,{limit:6});return {q,total:found.total,items:found.items.map(({id,domain})=>({id,domain}))}})));
  `], { cwd: project, env: { ...process.env, TRACE_DATA_DIR: path.join(scratch, 'real-corpus') }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const results = JSON.parse(run.stdout);
  assert.equal(results[0].items[0].id, 'graphic-type-pairing-structure');
  assert.ok(results[0].items.every(item => item.domain === 'graphic_design'));
  assert.equal(results[1].items[0].id, 'interaction-kinect-depth');
  assert.ok(results[1].items.every(item => item.domain === 'interaction_design'));
  assert.equal(results[2].items[0].id, 'interaction-ultrasonic');
  assert.ok(results[2].items.every(item => item.domain === 'interaction_design'));
  assert.ok(results[3].items.length > 0);
  assert.ok(results[3].items.every(item => item.domain === 'painting'));
  const mixedDomains = new Set(results[4].items.map(item => item.domain));
  assert.ok(mixedDomains.has('painting') && mixedDomains.has('graphic_design'));
  assert.ok([...mixedDomains].every(domain => ['painting', 'graphic_design'].includes(domain)));
  assert.equal(results[5].items[0].id, 'graphic-ocr-versus-font');
  assert.equal(results[6].items[0].id, 'graphic-complementary-color');
  assert.equal(results[7].items[0].id, 'interaction-dc-motor-driver');
  assert.equal(results[8].total, 1);
  assert.deepEqual(results[8].items.map(item => item.id), ['interaction-ultrasonic']);
  assert.ok(!results[2].items.some(item => ['interaction-accelerometer', 'interaction-button-edge'].includes(item.id)));
  assert.deepEqual(new Set(results[9].items.map(item => item.id)), new Set(['painting-glazing', 'painting-impasto']));
});
