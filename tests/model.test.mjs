import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anthropicModel, toAnthropicContent, extractJson, readAnthropicResponse, _requestAnthropicForTests as requestAnthropic, activeProvider } from '../server/model.mjs';

const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('provider-neutral content becomes Anthropic text and base64 image blocks', () => {
  const blocks = toAnthropicContent([{ type: 'input_text', text: 'hi' }, { type: 'input_image', image_url: `data:image/png;base64,${tinyPng}` }]);
  assert.deepEqual(blocks[0], { type: 'text', text: 'hi' });
  assert.deepEqual(blocks[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: tinyPng } });
});

test('JSON is read from plain or fenced text', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('Here you go: {"a":3} done'), { a: 3 });
});

test('search result URLs are collected as citations; thinking blocks are ignored', () => {
  const out = readAnthropicResponse({ content: [
    { type: 'thinking', thinking: '' },
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://example.org/a' }] },
    { type: 'text', text: '{"ok":true}', citations: [{ url: 'https://example.org/b' }] },
  ] });
  assert.equal(out.text, '{"ok":true}');
  assert.deepEqual(out.citations.sort(), ['https://example.org/a', 'https://example.org/b']);
});

test('request uses Opus 5.5, structured output without search, and continues after pause_turn', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.ANTHROPIC_MODEL;
  const calls = [];
  const replies = [
    { stop_reason: 'pause_turn', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }] },
    { stop_reason: 'end_turn', model: 'claude-opus-5-5', content: [{ type: 'text', text: '{"done":true}' }] },
  ];
  const fakeFetch = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { ok: true, json: async () => replies.shift() }; };
  const result = await requestAnthropic([{ type: 'input_text', text: 'x' }], 'sys', { webSearch: true, schema: { type: 'object' } }, fakeFetch);
  assert.deepEqual(result.data, { done: true });
  assert.equal(calls.length, 2);
  const first = calls[0];
  assert.equal(first.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(first.init.headers['x-api-key'], 'test-key');
  assert.equal(first.init.headers['anthropic-version'], '2026-10-21');
  assert.equal(first.body.model, 'claude-opus-5-5');
  assert.equal(first.body.fallbacks, 'default');
  assert.equal(first.body.tools[0].type, 'web_search_20260209');
  assert.equal(first.body.output_config.format, undefined, 'structured output is off while searching');
  assert.equal(calls[1].body.messages.at(-1).role, 'assistant');

  const noSearch = [];
  await requestAnthropic([{ type: 'input_text', text: 'x' }], 'sys', { webSearch: false, schema: { type: 'object' } }, async (u, init) => { noSearch.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] }) }; });
  assert.deepEqual(noSearch[0].output_config.format, { type: 'json_schema', schema: { type: 'object' } });
  assert.equal(noSearch[0].tools, undefined);
  assert.equal(activeProvider(), 'anthropic');
  delete process.env.ANTHROPIC_API_KEY;
});

test('refusals and API errors surface as clear errors', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  await assert.rejects(requestAnthropic([], 's', {}, async () => ({ ok: true, json: async () => ({ stop_reason: 'refusal', content: [] }) })), /declined/);
  await assert.rejects(requestAnthropic([], 's', {}, async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) })), /HTTP 401: invalid x-api-key/);
  delete process.env.ANTHROPIC_API_KEY;
});

test('display names become model IDs', () => {
  assert.equal(anthropicModel('Sonnet 5.5'), 'claude-sonnet-5-5');
  assert.equal(anthropicModel('Claude Opus 5.5'), 'claude-opus-5-5');
  assert.equal(anthropicModel('claude-haiku-5-5'), 'claude-haiku-5-5');
  assert.equal(anthropicModel(''), 'claude-opus-5-5');
});

test('annotation coordinates in percent or pixels are brought back to 0–1', async () => {
  process.env.TRACE_DATA_DIR ||= (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'trace-coord-'));
  const { normalizeObservationCoordinates } = await import('../server/vision.mjs');
  const sizes = new Map([['a', { width: 2000, height: 1000 }]]);
  const out = normalizeObservationCoordinates({ observations: [
    { assetId: 'a', x: 0.25, y: 0.5 },   // already a fraction
    { assetId: 'a', x: 40, y: 60 },      // percent
    { assetId: 'a', x: 1500, y: 250 },   // pixels
    { assetId: 'b', x: 1500, y: 250 },   // pixels, size unknown -> dropped
  ] }, sizes);
  assert.deepEqual(out.observations.map(o => [o.x, o.y]), [[0.25, 0.5], [0.4, 0.6], [0.75, 0.25]]);
});

test('model output over the limits is trimmed, not rejected', async () => {
  const { clampSynthesis, clampVisual } = await import('../server/vision.mjs');
  const s = clampSynthesis({ summary: 'x', sections: [], questions: [{ id: 'a', question: 'How many?', options: ['1', '2', '3', '4', '5'] }] });
  assert.equal(s.questions[0].options.length, 4);
  const v = clampVisual({ concepts: ['depth camera'], observations: Array.from({ length: 6 }, (_, i) => ({ assetId: 'a', label: 'L'.repeat(200), description: 'd', short: 's', x: .5, y: .5 })), uncertainties: Array(12).fill('u') });
  assert.equal(v.observations.length, 4);
  assert.equal(v.observations[0].label.length, 80);
  assert.equal(v.uncertainties.length, 8);
});

test('a streamed response is rebuilt into one message', async () => {
  const { readMessage } = await import('../server/model.mjs');
  const events = [
    { type: 'message_start', message: { id: 'm', model: 'claude-sonnet-5-5', content: [], usage: { input_tokens: 10 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '{"a":' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '1}' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ];
  const sse = events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const bytes = new TextEncoder().encode(sse);
  // deliver in awkward chunks to exercise buffering
  const chunks = [bytes.slice(0, 37), bytes.slice(37, 400), bytes.slice(400)];
  const response = new Response(new ReadableStream({ start(c) { chunks.forEach(x => c.enqueue(x)); c.close(); } }), { headers: { 'content-type': 'text/event-stream' } });
  const message = await readMessage(response);
  assert.equal(message.stop_reason, 'end_turn');
  assert.equal(message.content[1].text, '{"a":1}');
  assert.equal(message.content[0].signature, 'sig');
  assert.equal(message.usage.output_tokens, 5);
});
