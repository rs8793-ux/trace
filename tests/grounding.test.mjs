import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

// This suite tests orchestration and trust boundaries with injected model output.
// It makes no live model request and does not measure real-image understanding.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporaryData = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-grounding-test-'));
process.env.TRACE_DATA_DIR = temporaryData;
const { db } = await import('../server/store.mjs');
const { makeReport, defaultProfile, recordSchema } = await import('../lib/domain.ts');
const { correctLocalReport } = await import('../server/grounding.mjs');
const { groundWithVision } = await import('../server/vision.mjs');
after(() => { db.close(); fs.rmSync(temporaryData, { recursive: true, force: true }); });

const imagePath = path.join(project, 'recognition/fixtures/resized.jpg');
const assetId = randomUUID();
const media = [{ file: { id: assetId, type: 'image/jpeg', name: 'test-image.jpg', path: imagePath } }];
const userText = 'My original note: 画面里有什么还没有确认。';
const ocrText = 'Original OCR evidence\n作者：现场展签';
const collection = {
  id: 'test-collection-record', title: 'Test collection record', titleZh: '', artist: 'Test fixture', date: '',
  medium: 'Oil on canvas', dimensions: '', source: 'test_fixture', sourceName: 'Trace test fixture',
  url: 'https://example.org/trace-test/collection', apiUrl: '', image: '', license: 'Test fixture only',
  tags: ['painting'], domains: ['painting'], retrievedAt: '2026-11-20T00:00:00.000Z',
};
function section(id, body, evidence = 'observed') {
  return { id, title: id, body, evidence, sourceUrl: '', reason: 'Test fixture only.' };
}
function record() {
  const base = makeReport({ artwork: collection, assets: [{ id: assetId, name: 'test-image.jpg', role: '整体', type: 'image/jpeg' }], title: '', exhibition: 'Test exhibition', note: '', profile: defaultProfile });
  return recordSchema.parse({ ...base,
    sections: [base.sections[0], section('summary', 'Main color: orange-brown.'), section('visual', 'Dense edges.'), section('learning', 'Old generic advice.', 'inferred'), section('exercise', 'Old generic exercise.', 'inferred'), section('field-note', userText, 'user_provided'), section('ocr', ocrText), section('update-ocr-1', 'Corrected OCR evidence', 'observed')],
    annotations: [
      { id: randomUUID(), assetId, x: .2, y: .3, label: 'Main color', note: 'Old pixel statistic.', evidence: 'observed' },
      { id: randomUUID(), assetId, x: .6, y: .7, label: 'My marker', note: userText, evidence: 'user_provided' },
    ],
    notes: [{ id: randomUUID(), text: userText, createdAt: '2026-11-20T00:00:00.000Z' }],
    analysis: { engine: 'local-opencv-rapidocr', status: 'matched', ocrText, capabilities: ['local_image_matching', 'chinese_english_ocr', 'pixel_observations'] },
  });
}
const entry = {
  id: 'test-reference-brushwork', title: 'Brushwork test reference', domain: 'painting', topics: ['brushwork'], aliases: [],
  summary: 'TEST FIXTURE: brush marks can be studied as visible surface features.',
  principles: ['TEST FIXTURE: compare the width and direction of visible marks.'],
  lookFor: ['TEST FIXTURE: visible marks only.'],
  cannotConclude: ['This fixture does not prove the artist used a particular tool.'],
  exercise: 'TEST FIXTURE: sketch the direction of marks.',
  source: { title: 'Trace orchestration test fixture', url: 'https://example.org/trace-test/brushwork', organization: 'Trace test fixture, not a researched source' },
  reviewedAt: '2026-11-20T00:00:00.000Z',
};
function visual(overrides = {}) {
  return { domain: 'painting', concepts: ['brushwork', 'surface texture'], observations: [{ assetId, label: 'Visible marks', description: 'TEST FIXTURE observation for pipeline validation.', short: 'Visible marks in the test image.', x: .35, y: .45 }], uncertainties: ['The actual tool is not confirmed.'], ...overrides };
}
function synthesis(overrides = {}) {
  return { summary: 'TEST FIXTURE summary based on observations and references.', sections: [
    { title: 'Study visible marks', body: 'TEST FIXTURE explanation using retrieved knowledge.', evidence: 'verified', knowledgeId: entry.id, sourceUrl: 'https://untrusted.example/unsupported', reason: 'Test generated claim.' },
    { title: 'Unsupported claim', body: 'TEST FIXTURE unsupported verification.', evidence: 'verified', sourceUrl: 'https://untrusted.example/unsupported' },
  ], questions: [{ id: 'tool', question: 'Does the wall label name the tool?', options: ['Yes', 'No'], answer: 'An attempted prefilled answer' }], ...overrides };
}
function injected({ first = visual(), second = synthesis(), onFirst, onRetrieve, onSecond } = {}) {
  let calls = 0;
  return {
    requestModel: async (content, instructions) => {
      calls++;
      if (calls === 1) { onFirst?.(content, instructions); return { data: first, citations: [] }; }
      assert.equal(calls, 2, 'Only visual inspection and grounded synthesis should call the model.');
      onSecond?.(content, instructions);
      return { data: second, citations: [] };
    },
    retrieve: (inspected, options) => {
      onRetrieve?.(inspected, options);
      return { items: [entry], query: options.query, retrieval: { scope: 'reference_only', evidence: ['Test fixture'] } };
    },
  };
}

test('local correction withdraws pixel advice while retaining collection, field evidence and user markers', () => {
  const original = record(); const before = structuredClone(original);
  const corrected = correctLocalReport(original);
  assert.deepEqual(original, before, 'Correction must not mutate a record received from storage.');
  assert.ok(!corrected.sections.some(item => ['summary', 'visual', 'learning', 'exercise'].includes(item.id)));
  assert.ok(corrected.sections.some(item => item.id === 'analysis-status'));
  for (const id of ['catalog', 'field-note', 'ocr', 'update-ocr-1']) assert.deepEqual(corrected.sections.find(item => item.id === id), original.sections.find(item => item.id === id));
  assert.deepEqual(corrected.assets, original.assets);
  assert.deepEqual(corrected.notes, original.notes);
  assert.deepEqual(corrected.annotations, original.annotations.filter(item => item.evidence === 'user_provided'));
  assert.equal(corrected.analysis.ocrText, ocrText);
  assert.equal(corrected.analysis.semanticStatus, 'not_configured');
  assert.ok(!corrected.analysis.capabilities.includes('pixel_observations'));
});

test('vision receives the actual image, retrieves from validated concepts, and synthesizes against real supplied snippets', async () => {
  const original = record(); const before = structuredClone(original); let inspected = false; let retrieved = false; let grounded = false;
  const result = await groundWithVision(original, media, defaultProfile, 'Study the brushwork', injected({
    onFirst(content) {
      const images = content.filter(item => item.type === 'input_image');
      assert.equal(images.length, 1);
      assert.equal(images[0].image_url, `data:image/jpeg;base64,${fs.readFileSync(imagePath).toString('base64')}`);
      assert.ok(content.some(item => item.type === 'input_text' && item.text.includes(assetId)));
      inspected = true;
    },
    onRetrieve(received, options) {
      assert.ok(inspected, 'Retrieval must follow image inspection.');
      assert.equal(received.analysis.semanticDomain, 'painting');
      assert.deepEqual(received.analysis.visualConcepts, ['brushwork', 'surface texture']);
      assert.equal(options.query, 'Study the brushwork');
      assert.equal(options.limit, 6);
      retrieved = true;
    },
    onSecond(content) {
      assert.ok(retrieved, 'Synthesis must follow retrieval.');
      const context = JSON.parse(content.find(item => item.type === 'input_text').text);
      assert.equal(context.references[0].id, entry.id);
      assert.equal(context.references[0].summary, entry.summary);
      assert.deepEqual(context.references[0].principles, entry.principles);
      assert.deepEqual(context.references[0].cannotConclude, entry.cannotConclude);
      assert.deepEqual(context.references[0].source, entry.source);
      grounded = true;
    },
  }));
  assert.ok(grounded);
  assert.deepEqual(original, before);
  assert.equal(result.analysis.semanticStatus, 'grounded');
  assert.equal(result.analysis.engine, 'model+local+knowledge');
  assert.deepEqual(result.knowledge.entryIds, [entry.id]);
  assert.equal(result.knowledge.scope, 'reference_only');
  assert.equal(result.annotations[0].assetId, assetId);
  assert.equal(result.annotations[0].x, .35); assert.equal(result.annotations[0].y, .45);
  assert.equal(result.annotations[0].evidence, 'observed');
  assert.equal(result.sections.find(item => item.id === 'ai-0').evidence, 'inferred');
  assert.equal(result.sections.find(item => item.id === 'ai-0').sourceUrl, entry.source.url);
  assert.equal(result.sections.find(item => item.id === 'ai-1').evidence, 'inferred');
  assert.equal(result.sections.find(item => item.id === 'ai-1').sourceUrl, '');
  for (const id of ['catalog', 'field-note', 'ocr', 'update-ocr-1']) assert.deepEqual(result.sections.find(item => item.id === id), original.sections.find(item => item.id === id));
  assert.deepEqual(result.notes, original.notes); assert.deepEqual(result.assets, original.assets);
  assert.equal(result.analysis.ocrText, ocrText);
  assert.equal(result.questions[0].answer, '', 'A model may not fabricate a user answer.');
});

test('a knowledge ID that was not retrieved gives the section no source', async () => {
  const result = await groundWithVision(record(), media, defaultProfile, '', injected({ second: synthesis({ sections: [{ title: 'Unknown reference', body: 'Test', evidence: 'inferred', knowledgeId: 'not-retrieved', sourceUrl: 'https://made-up.example/' }] }) }));
  const section = result.sections.find(item => item.title === 'Unknown reference');
  assert.equal(section.sourceUrl, '');
});

test('build hypotheses need a retrieved library entry; ungrounded ones are dropped', async () => {
  const grounded = { title: 'Overhead depth camera', sensing: ['Azure Kinect or Intel RealSense depth camera'], software: ['TouchDesigner'], output: ['Projector'], fits: 'Tracks bodies in the dark.', test: 'Wave slowly, then fast.', knowledgeIds: [], sourceUrl: '' };
  const probe = await groundWithVision(record(), media, defaultProfile, '', injected({}));
  const id = probe.knowledge.entryIds[0];
  const result = await groundWithVision(record(), media, defaultProfile, '', injected({ second: synthesis({ buildHypotheses: [{ ...grounded, knowledgeIds: [id] }, { ...grounded, title: 'Invented', knowledgeIds: ['nope'] }] }) }));
  const builds = result.sections.filter(item => item.id.startsWith('build-'));
  assert.deepEqual(builds.map(item => item.title), ['Overhead depth camera']);
  assert.match(builds[0].body, /Sensing: Azure Kinect or Intel RealSense depth camera/);
  assert.equal(builds[0].evidence, 'inferred');
  assert.ok(builds[0].sourceUrl.startsWith('https://'));
});

test('visual observation rejects an asset ID that was not supplied', async () => {
  let retrieved = false;
  await assert.rejects(groundWithVision(record(), media, defaultProfile, '', injected({ first: visual({ observations: [{ ...visual().observations[0], assetId: randomUUID() }] }), onRetrieve() { retrieved = true; } })), /not supplied/);
  assert.equal(retrieved, false);
});

test('annotations that cannot be placed on the image are dropped, not drawn in the wrong spot', async () => {
  const result = await groundWithVision(record(), media, defaultProfile, '', injected({ first: visual({ observations: [{ ...visual().observations[0], x: 1.01, y: -.1 }] }) }));
  assert.equal(result.annotations.length, 0);
});

test('no supported image fails before a model request', async () => {
  let called = false;
  await assert.rejects(groundWithVision(record(), [], defaultProfile, '', { requestModel() { called = true; throw new Error('Must not be called'); } }), /No supported image/);
  assert.equal(called, false);
});

test('mocked image concepts retrieve installed source-backed knowledge for the actual synthesis pipeline', async () => {
  const { importKnowledge } = await import('../server/knowledge.mjs');
  const installed = importKnowledge({ file: path.join(project, 'data/knowledge-seed.json') });
  assert.ok(installed.entries > 0, 'The actual knowledge corpus must be installed in the isolated database.');
  const seed = new Map(JSON.parse(fs.readFileSync(path.join(project, 'data/knowledge-seed.json'), 'utf8')).map(item => [item.id, item]));
  let calls = 0; let actualReferences = [];
  const result = await groundWithVision(record(), media, defaultProfile, 'Study visible brushwork', {
    // Only the model is mocked here. Retrieval and source lookup use the installed corpus.
    requestModel: async content => {
      calls++;
      if (calls === 1) {
        assert.equal(content.find(item => item.type === 'input_image').image_url, `data:image/jpeg;base64,${fs.readFileSync(imagePath).toString('base64')}`);
        return { data: visual(), citations: [] };
      }
      assert.equal(calls, 2);
      actualReferences = JSON.parse(content.find(item => item.type === 'input_text').text).references;
      assert.ok(actualReferences.length > 0, 'Painting concepts should retrieve real learning references.');
      for (const reference of actualReferences) {
        const sourceEntry = seed.get(reference.id);
        assert.ok(sourceEntry, 'Synthesis may only receive IDs from the actual imported corpus.');
        assert.deepEqual(reference.source, sourceEntry.source);
        assert.equal(reference.summary, sourceEntry.summary);
        assert.deepEqual(reference.principles, sourceEntry.principles);
        assert.match(reference.source.url, /^https:\/\//);
        assert.ok(!reference.source.url.includes('example.org'), 'Real-corpus retrieval must not use the earlier orchestration fixture source.');
        const stored = JSON.parse(db.prepare('SELECT data FROM knowledge_entries WHERE id=?').get(reference.id).data);
        assert.equal(stored.source.url, reference.source.url);
      }
      return { data: synthesis({ sections: [{ title: 'A source-backed study', body: 'TEST FIXTURE synthesis using a real retrieved brushwork reference.', evidence: 'verified', knowledgeId: actualReferences[0].id }] }), citations: [] };
    },
  });
  assert.equal(calls, 2);
  assert.deepEqual(result.knowledge.entryIds, actualReferences.map(reference => reference.id));
  assert.equal(result.analysis.semanticStatus, 'grounded');
  assert.equal(result.sections.find(item => item.id === 'ai-0').sourceUrl, actualReferences[0].source.url);
  assert.equal(result.sections.find(item => item.id === 'ai-0').evidence, 'inferred');
});
