// Model provider layer. Trace's analysis code builds provider-neutral content
// ({type:'input_text'|'input_image'}) and gets back { data, citations }.
// Anthropic is used when ANTHROPIC_API_KEY is set; OpenAI remains as a fallback.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import http2 from 'node:http2';
import { shrinkToJpeg } from './media.mjs';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2026-10-21';
const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
// Anthropic accepts images up to 5 MB each; phone photos are often larger.
const MAX_IMAGE_BYTES = 4_500_000;
// Larger images are scaled down by the API anyway; sending them smaller is faster.
const MAX_IMAGE_SIDE = 1568;

// Accept display names ("Sonnet 5.5", "Claude Opus 5.5") as well as IDs ("claude-sonnet-5-5").
export function anthropicModel(value = process.env.ANTHROPIC_MODEL) {
  const raw = String(value || '').trim();
  if (!raw) return DEFAULT_ANTHROPIC_MODEL;
  if (/^claude-[a-z0-9-]+$/.test(raw)) return raw;
  return 'claude-' + raw.toLowerCase().replace(/^claude[\s-]*/, '').replace(/[\s.]+/g, '-');
}

export function activeProvider() {
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL) return 'openai';
  return null;
}

export function providerSummary() {
  const provider = activeProvider();
  if (provider === 'anthropic') return { provider, model: anthropicModel(), webSearch: webSearchEnabled() };
  if (provider === 'openai') return { provider, model: process.env.OPENAI_MODEL, webSearch: webSearchEnabled() };
  return { provider: null, model: null, webSearch: false };
}

export function webSearchEnabled() {
  const provider = activeProvider();
  // Off by default: Trace's own libraries ground the report, and search adds ~10 s per report.
  if (provider === 'anthropic') return process.env.ANTHROPIC_WEB_SEARCH === 'true';
  if (provider === 'openai') return process.env.OPENAI_WEB_SEARCH === 'true';
  return false;
}

// content: provider-neutral blocks; instructions: system prompt.
// options.schema: JSON Schema for structured output (used when web search is off).
export async function requestJson(content, instructions, { webSearch = false, schema = null, effort = null } = {}) {
  const provider = activeProvider();
  if (provider === 'anthropic') return requestAnthropic(content, instructions, { webSearch: webSearch && webSearchEnabled(), schema, effort });
  if (provider === 'openai') return requestOpenAI(content, instructions, { webSearch: webSearch && webSearchEnabled() });
  throw new Error('No model is configured. Set ANTHROPIC_API_KEY in .env.');
}

// ---------- Anthropic ----------

function dataUrlParts(url) {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(url || '');
  return match ? { mediaType: match[1], data: match[2] } : null;
}

// Downscale an oversized image (macOS `sips`, or Pillow on Linux); returns base64 JPEG or null.
function shrinkImage(base64) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-img-'));
  const input = path.join(dir, `${randomUUID()}.img`);
  const output = path.join(dir, 'out.jpg');
  try {
    fs.writeFileSync(input, Buffer.from(base64, 'base64'));
    for (const size of [MAX_IMAGE_SIDE, 1200, 1000]) {
      shrinkToJpeg(input, output, size);
      const bytes = fs.readFileSync(output);
      if (bytes.length <= MAX_IMAGE_BYTES) return bytes.toString('base64');
    }
  } catch { /* fall through */ } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return null;
}

export function toAnthropicContent(content) {
  const blocks = [];
  for (const item of content) {
    if (item.type === 'input_text') blocks.push({ type: 'text', text: item.text });
    else if (item.type === 'input_image') {
      const parts = dataUrlParts(item.image_url);
      if (!parts) continue;
      let { mediaType, data } = parts;
      if (Buffer.byteLength(data, 'base64') > 600_000) {
        const smaller = shrinkImage(data);
        if (!smaller) { blocks.push({ type: 'text', text: '(An image was too large to send and was skipped.)' }); continue; }
        mediaType = 'image/jpeg'; data = smaller;
      }
      blocks.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } });
    }
  }
  return blocks;
}

// Pull the JSON object out of a text answer (used when web search is on).
export function extractJson(text) {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(trimmed); } catch { /* try the outermost braces */ }
  const start = trimmed.indexOf('{'), end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
  throw new Error('The model did not return JSON.');
}

export function readAnthropicResponse(result) {
  const content = result.content || [];
  const text = content.filter(block => block.type === 'text').map(block => block.text).join('');
  const citations = new Set();
  for (const block of content) {
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) for (const item of block.content) if (item.url) citations.add(item.url);
    for (const citation of block.citations || []) if (citation.url) citations.add(citation.url);
  }
  return { text, citations: [...citations] };
}

// HTTP/2 like curl, a fresh session per request, and stall detection: if no bytes arrive for
// STALL_MS the request is abandoned so it can be retried instead of hanging for minutes.
// (Over HTTP/1.1 from Node, long responses intermittently stopped arriving mid-stream.)
const STALL_MS = 30000;
function postFresh(url, { headers, body }) {
  return new Promise((resolve, reject) => {
    const { origin, pathname } = new URL(url);
    const session = http2.connect(origin);
    session.on('error', reject);
    const stream = session.request({ ':method': 'POST', ':path': pathname, ...headers, 'content-length': Buffer.byteLength(body) });
    const fail = error => { stream.destroy(error); session.destroy(); reject(error); };
    stream.setTimeout(STALL_MS, () => fail(Object.assign(new Error('The response stalled.'), { name: 'StallError' })));
    stream.on('error', reject);
    stream.on('close', () => session.close());
    stream.on('response', responseHeaders => {
      const status = Number(responseHeaders[':status']);
      resolve({
        ok: status >= 200 && status < 300, status,
        headers: { get: name => responseHeaders[name.toLowerCase()] ?? null },
        body: stream,
        json: async () => { let text = ''; for await (const chunk of stream) text += chunk; return JSON.parse(text); },
      });
    });
    stream.end(body);
  });
}

async function requestAnthropic(content, instructions, { webSearch, schema, effort = null }, fetchImpl = postFresh) {
  const model = anthropicModel();
  const headers = { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': ANTHROPIC_VERSION };
  // Server-side refusal fallback for the current Opus/Sonnet models (beta).
  const fallback = /^claude-(opus-5|sonnet-5-5|fable)/.test(model) && process.env.ANTHROPIC_FALLBACKS !== 'false';
  if (fallback) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  const messages = [{ role: 'user', content: toAnthropicContent(content) }];
  const body = {
    model,
    max_tokens: 16000,
    system: instructions,
    output_config: { effort: effort || process.env.ANTHROPIC_EFFORT || 'low' },
    messages,
    stream: true,
    ...(fallback ? { fallbacks: 'default' } : {}),
  };
  // Structured output guarantees the schema, but it can't be combined with search citations.
  if (webSearch) body.tools = [{ type: 'web_search_20260209', name: 'web_search', max_uses: Number(process.env.ANTHROPIC_WEB_SEARCH_MAX_USES || 5) }];
  else if (schema) body.output_config.format = { type: 'json_schema', schema };

  let result;
  let stalls = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetchImpl(ANTHROPIC_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(180000) });
      if (response.ok) { result = await readMessage(response); }
    } catch (error) {
      if (stalls++ < 1 && /stall|ECONNRESET|aborted|socket|GOAWAY/i.test(`${error.name} ${error.message}`)) { attempt--; continue; }
      throw error;
    }
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json())?.error?.message || ''; } catch { /* ignore */ }
      // On a public server the provider's wording (account, billing, key details) stays in the server log.
      if (process.env.TRACE_PUBLIC === '1') {
        console.error(`Anthropic API returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
        throw new Error(response.status === 429 || response.status >= 500 ? 'The AI service is busy right now. Try again in a few minutes.' : 'The AI service could not take this request right now.');
      }
      throw new Error(`Anthropic API returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`);
    }
    // Long server-tool turns pause; send the partial turn back to continue.
    if (result.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: result.content }); continue; }
    break;
  }
  if (result.stop_reason === 'refusal') throw new Error('The model declined to analyze this request.');
  if (result.stop_reason === 'max_tokens') throw new Error('The model response was cut off before it finished.');
  if (result.stop_reason === 'pause_turn') throw new Error('The web search did not finish in time.');
  const { text, citations } = readAnthropicResponse(result);
  if (!text) throw new Error('The model did not return an analysis.');
  return { data: extractJson(text), citations, usage: result.usage, model: result.model };
}
export { requestAnthropic as _requestAnthropicForTests };

// Rebuild a Message from the streamed events. Non-streamed JSON (tests, proxies) is read as is.
export async function readMessage(response) {
  const type = response.headers?.get?.('content-type') || '';
  if (!type.includes('text/event-stream') || !response.body?.[Symbol.asyncIterator]) return response.json();
  const decoder = new TextDecoder();
  const message = { content: [] };
  const partialJson = new Map();
  let buffer = '';
  const handle = event => {
    if (event.type === 'message_start') Object.assign(message, event.message, { content: [] });
    else if (event.type === 'content_block_start') message.content[event.index] = { ...event.content_block };
    else if (event.type === 'content_block_delta') {
      const block = message.content[event.index], d = event.delta;
      if (!block) return;
      if (d.type === 'text_delta') block.text = (block.text || '') + d.text;
      else if (d.type === 'thinking_delta') block.thinking = (block.thinking || '') + d.thinking;
      else if (d.type === 'signature_delta') block.signature = d.signature;
      else if (d.type === 'input_json_delta') partialJson.set(event.index, (partialJson.get(event.index) || '') + d.partial_json);
      else if (d.type === 'citations_delta') block.citations = [...(block.citations || []), d.citation];
    } else if (event.type === 'content_block_stop') {
      if (partialJson.has(event.index)) { try { message.content[event.index].input = JSON.parse(partialJson.get(event.index) || '{}'); } catch { message.content[event.index].input = {}; } }
    } else if (event.type === 'message_delta') { Object.assign(message, event.delta); if (event.usage) message.usage = { ...message.usage, ...event.usage }; }
    else if (event.type === 'error') throw new Error(`Anthropic API stream error: ${event.error?.message || 'unknown error'}.`);
  };
  // Read the Node stream directly; converting it to a web stream stalled on long responses.
  for await (const value of response.body) {
    buffer += typeof value === 'string' ? value : decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
      const data = chunk.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
      if (data) handle(JSON.parse(data));
    }
  }
  message.content = message.content.filter(Boolean);
  return message;
}

// ---------- OpenAI (previous integration, kept as a fallback) ----------

async function requestOpenAI(content, instructions, { webSearch }) {
  const response = await fetch('https://api.openai.com/v1/responses', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: process.env.OPENAI_MODEL, store: false, instructions, input: [{ role: 'user', content }], text: { format: { type: 'json_object' } }, ...(webSearch ? { tools: [{ type: 'web_search' }] } : {}) }), signal: AbortSignal.timeout(80000) });
  if (!response.ok) throw new Error(`Vision service returned HTTP ${response.status}.`);
  const result = await response.json();
  const output = (result.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('');
  if (!output) throw new Error('The vision service did not return a structured analysis.');
  return { data: JSON.parse(output), citations: (result.output || []).flatMap(item => item.content || []).flatMap(item => item.annotations || []).filter(item => item.type === 'url_citation').map(item => item.url) };
}
