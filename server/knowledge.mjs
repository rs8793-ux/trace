import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { db, DATA, ROOT, getMeta, setMeta } from './store.mjs';

const domains = ['painting', 'sculpture', 'graphic_design', 'product_design', 'interaction_design'];
const phraseList = z.array(z.string().min(1).max(2000)).max(40);
const entrySchema = z.object({
  id: z.string().min(1).max(100), title: z.string().min(1).max(300), domain: z.enum(domains),
  topics: phraseList, aliases: phraseList, summary: z.string().min(1).max(6000),
  principles: phraseList, lookFor: phraseList, cannotConclude: phraseList, exercise: z.string().min(1).max(6000),
  source: z.object({ title: z.string().min(1).max(500), url: z.string().url().max(2000).refine(v => v.startsWith('https://')), organization: z.string().min(1).max(300) }),
  reviewedAt: z.string().max(100).refine(value => Number.isFinite(Date.parse(value))),
});
const stopWords = new Set('a an and are art artwork artworks as at be been being by can could did do does for from had has have how i if in into is it its me more my of on or our please show tell than that the their them there these they this those to use used using us was we were what when where which who why will with work works would you your about also after before make made making know learn understand explain want need look looks see seen'.split(' '));
const normalize = value => String(value || '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/colour/g, 'color').replace(/[’']/g, '').replace(/[^\p{L}\p{N}+#.]+/gu, ' ').trim();
const stem = word => word.length > 4 && word.endsWith('ies') ? word.slice(0, -3) + 'y' : word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const words = value => [...new Set((normalize(value).match(/[a-z0-9][a-z0-9+#.]*|[\p{Script=Han}]+/gu) || []).filter(word => word.length > 1 && !stopWords.has(word)).map(stem))].slice(0, 40);
const genericConcepts = new Set(['arduino', 'sensor', 'sensors', '传感器', 'font', 'fonts', 'typeface', 'typography', '字体', '字体分析', 'painting', 'paint', 'oil painting', '油画', 'color', '配色', '配色分析', '光影分析', '笔触分析', 'camera', '摄像头']);
// Specific technical nouns disambiguate shared words such as depth, light and type.
const domainAnchors = [
  ['interaction_design', /\b(?:arduino|kinect|touchdesigner|ultrasonic|photocell|accelerometer|mpr121|fsr|pir|pwm|servo|analogread|analogwrite|sensor)s?\b|\bp5(?:\.?js)?\b|\bdepth (?:camera|sensing|map)\b|\bbody tracking\b|传感器|深度摄像|人体追踪|超声波|串口|电容触摸|交互装置/i],
  ['graphic_design', /\b(?:fonts?|typefaces?|typography|kerning|rgb|cmyk|ocr)\b|字体|字形|字距|排版|配色|文字识别|用了什么文字/i],
  ['painting', /\b(?:impasto|sfumato|scumbling|scumble|glazing|glaze|chiaroscuro|underpainting|brushstrokes?|brushwork|paintings?)\b|\boil paint(?:ing)?\b|厚涂|罩染|晕涂|笔触|油画|光影|明暗法/i],
  ['sculpture', /\b(?:sculptures?|carving|assemblage)\b|\blost wax\b|雕塑|雕刻|浮雕|青铜|失蜡/i],
  ['product_design', /\b(?:fdm|fff|sla|anisotropy)\b|\b(?:3d|resin|filament) print(?:ing)?\b|3d打印|光固化|树脂打印|打印方向|打印支撑|各向异性/i],
];
function expandQuery(query) {
  const extra = [];
  const has = pattern => pattern.test(query);
  if (has(/字体|字形|字距|排版/)) extra.push('font typeface typography');
  if (has(/(?:搭配|组合|配对).*字体|字体.*(?:搭配|组合|配对)|\bpair(?:ing)?\b.*\b(?:fonts?|typefaces?)\b|\b(?:fonts?|typefaces?)\b.*\bpair(?:ing)?\b/i)) extra.push('font pairing');
  if (has(/配色|色彩搭配|色彩关系/)) extra.push('color palette');
  if (has(/用了什么文字|文字识别|读字/)) extra.push('OCR text transcription');
  if (has(/笔触|厚涂/)) extra.push('brushwork brushstroke');
  if (has(/光影|明暗/)) extra.push('light shadow chiaroscuro');
  if (has(/传感器/)) extra.push('sensor');
  if (has(/超声波/)) extra.push('ultrasonic');
  if (has(/深度摄像|深度相机|深度图/)) extra.push('depth camera');
  // Common study words students write in Chinese; mapped to the English used in entries.
  for (const [pattern, english] of [
    [/构图|布局|画面结构/, 'composition'], [/透视/, 'perspective'], [/空间层次|远近/, 'atmospheric perspective depth'],
    [/色彩|颜色|用色/, 'color'], [/明暗|素描关系/, 'value light shadow'], [/肌理|质感|纹理/, 'texture'],
    [/罩染/, 'glazing'], [/擦染|干擦/, 'scumbling'], [/底色|底料/, 'ground'], [/底稿|底画/, 'underpainting'], [/点彩/, 'pointillism'], [/拼贴/, 'collage'],
    [/投影/, 'projection'], [/粒子/, 'particle'], [/摄像头|相机/, 'camera'], [/延迟|反应慢/, 'latency timing'], [/映射/, 'mapping'],
    [/版式|排版/, 'layout typography'], [/行距|字距/, 'spacing'], [/对比度|可读性/, 'contrast'], [/印刷/, 'print cmyk'],
    [/雕刻/, 'carving'], [/铸造/, 'casting'], [/浮雕/, 'relief'], [/3d打印|三维打印/i, '3d printing'],
  ]) if (has(pattern)) extra.push(english);
  return normalize([query, ...extra].join(' '));
}
function ensureSchema() {
  db.exec(`CREATE TABLE IF NOT EXISTS knowledge_entries(id TEXT PRIMARY KEY,title TEXT NOT NULL,domain TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS knowledge_domain ON knowledge_entries(domain);
    CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_search USING fts5(id UNINDEXED,title,topics,aliases,body,tokenize='unicode61 remove_diacritics 2');`);
}
function indexEntry(entry) {
  const rowid = db.prepare('SELECT rowid FROM knowledge_entries WHERE id=?').get(entry.id).rowid;
  db.prepare('DELETE FROM knowledge_search WHERE rowid=?').run(rowid);
  db.prepare('INSERT INTO knowledge_search(rowid,id,title,topics,aliases,body) VALUES(?,?,?,?,?,?)').run(rowid, entry.id, entry.title, entry.topics.join(' '), entry.aliases.join(' '), [entry.summary, ...entry.principles, ...entry.lookFor, entry.exercise].join(' '));
}
export function importKnowledge({ file } = {}) {
  ensureSchema();
  const target = file || [path.join(DATA, 'knowledge-seed.json'), path.join(ROOT, 'data/knowledge-seed.json')].find(candidate => fs.existsSync(candidate));
  if (!target || !fs.existsSync(target)) return { ...knowledgeOverview(), imported: 0, changed: false, available: false };
  const raw = fs.readFileSync(target, 'utf8');
  const entries = z.array(entrySchema).max(10000).parse(JSON.parse(raw));
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error('Knowledge seed contains duplicate entry IDs.');
  const digest = 'v1:' + createHash('sha256').update(raw).digest('hex');
  const key = 'knowledge-seed:' + path.resolve(target);
  const indexCount = Number(db.prepare('SELECT COUNT(*) n FROM knowledge_search').get().n);
  const entryCount = Number(db.prepare('SELECT COUNT(*) n FROM knowledge_entries').get().n);
  if (getMeta(key) === digest && indexCount === entryCount) return { ...knowledgeOverview(), imported: entries.length, changed: false, available: true };
  const put = db.prepare('INSERT INTO knowledge_entries(id,title,domain,data,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,domain=excluded.domain,data=excluded.data,updated_at=excluded.updated_at');
  db.exec('BEGIN');
  try {
    for (const entry of entries) { put.run(entry.id, entry.title, entry.domain, JSON.stringify(entry), new Date().toISOString()); indexEntry(entry); }
    // Existing custom entries remain in place and receive a missing search index after an upgrade.
    for (const row of db.prepare('SELECT data FROM knowledge_entries WHERE rowid NOT IN (SELECT rowid FROM knowledge_search)').all()) indexEntry(JSON.parse(row.data));
    setMeta(key, digest); db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { ...knowledgeOverview(), imported: entries.length, changed: true, available: true };
}
export function knowledgeOverview() {
  ensureSchema();
  const rows = db.prepare('SELECT data FROM knowledge_entries').all().map(row => JSON.parse(row.data));
  const sourceCounts = new Map();
  for (const entry of rows) { const key = entry.source.organization + '\n' + entry.source.url; const prior = sourceCounts.get(key); sourceCounts.set(key, { organization: entry.source.organization, url: entry.source.url, count: (prior?.count || 0) + 1 }); }
  return { entries: rows.length, domains: db.prepare('SELECT domain,COUNT(*) count FROM knowledge_entries GROUP BY domain ORDER BY domain').all(), sources: [...sourceCounts.values()].sort((a, b) => b.count - a.count), scope: 'general_learning_knowledge' };
}
function phraseMatches(phrase, query) {
  const clean = normalize(phrase);
  if (clean.length < 2 || words(clean).length === 0) return false;
  if (/[\p{Script=Han}]/u.test(clean)) return query.includes(clean);
  const wanted = words(clean); const available = new Set(words(query));
  return wanted.length > 0 && wanted.every(word => available.has(word));
}
// Broad study words only count when an entry is *about* them (title or alias), not when
// they appear in passing among its topics; otherwise "composition" pulls in collage.
const broadTerms = new Set(['composition', 'color', 'texture', 'space', 'light', 'shadow', 'value', 'depth', 'layout', 'contrast', 'mapping', 'timing']);
function relevance(entry, query, queryWords) {
  const titleWords = new Set(words(entry.title));
  const topicWords = new Set(words(entry.topics.join(' ')));
  const aliasWords = new Set(words(entry.aliases.join(' ')));
  const summaryWords = new Set(words(entry.summary));
  const bodyWords = new Set(words([...entry.principles, ...entry.lookFor, entry.exercise].join(' ')));
  const matched = new Set(); let score = 0;
  for (const term of queryWords) {
    let amount = titleWords.has(term) ? 9 : aliasWords.has(term) ? 8 : broadTerms.has(term) ? 0 : topicWords.has(term) ? 6 : summaryWords.has(term) ? 2 : bodyWords.has(term) ? 0.5 : 0;
    if (amount) { score += amount; matched.add(term); }
  }
  for (const [phrases, weight] of [[entry.aliases, 14], [entry.topics, 9], [[entry.title], 14]]) {
    for (const phrase of phrases) if (phraseMatches(phrase, query) && !(weight === 9 && broadTerms.has(stem(normalize(phrase))))) { score += weight; matched.add(phrase); }
  }
  // An incidental body word alone is too weak to attach a learning claim to an artwork.
  return { score: score >= 2 ? Math.round(score * 100) / 100 : 0, matchedTerms: [...matched].slice(0, 12) };
}
function preciseResults(ranked, query) {
  const groups = new Map();
  for (const entry of ranked) { const group = groups.get(entry.domain) || []; group.push(entry); groups.set(entry.domain, group); }
  const result = [];
  for (const group of groups.values()) {
    const concepts = [...new Set(group.flatMap(entry => [entry.title, ...entry.topics, ...entry.aliases]))]
      .filter(phrase => !genericConcepts.has(normalize(phrase)) && phraseMatches(phrase, query));
    // A named technique/device must match the entry's subject, not just a shared platform.
    const focused = concepts.length ? group.filter(entry => concepts.some(concept => phraseMatches(concept, [entry.title, ...entry.topics, ...entry.aliases].join(' ')))) : group;
    const strongest = Math.max(0, ...focused.map(entry => entry.score));
    // Relative ranking points are a retrieval cutoff, not identification probabilities.
    result.push(...focused.filter(entry => entry.score >= strongest * 0.65));
  }
  return result.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
export function searchKnowledge(q = '', { domain = 'all', limit = 12, offset = 0 } = {}) {
  ensureSchema();
  const query = String(q || '').trim().slice(0, 1500);
  const selected = domains.includes(domain) ? domain : 'all';
  const anchoredDomains = selected === 'all' ? domainAnchors.filter(([, pattern]) => pattern.test(normalize(query))).map(([name]) => name) : [selected];
  const expanded = expandQuery(query);
  const pageSize = Math.max(1, Math.min(100, Number(limit) || 12));
  const start = Math.max(0, Math.min(100000, Number(offset) || 0));
  const rows = db.prepare('SELECT rowid,data FROM knowledge_entries' + (selected === 'all' ? '' : ' WHERE domain=?') + ' ORDER BY id').all(...(selected === 'all' ? [] : [selected]));
  if (!query) return { items: rows.slice(start, start + pageSize).map(row => ({ ...JSON.parse(row.data), score: 0, matchedTerms: [] })), total: rows.length, query, mode: 'local_knowledge' };
  const queryWords = words(expanded);
  if (!queryWords.length) return { items: [], total: 0, query, mode: 'local_knowledge' };
  // FTS supplies indexed candidates; alias phrase matching also supports unsegmented Chinese questions.
  const fts = queryWords.filter(word => !/[\p{Script=Han}]/u.test(word)).slice(0, 25).map(word => '"' + word.replaceAll('"', '""') + '"*').join(' OR ');
  const candidates = new Set(fts ? db.prepare('SELECT rowid FROM knowledge_search WHERE knowledge_search MATCH ?').all(fts).map(row => Number(row.rowid)) : []);
  const ranked = [];
  for (const row of rows) {
    const entry = JSON.parse(row.data);
    if (anchoredDomains.length && !anchoredDomains.includes(entry.domain)) continue;
    const aliasHit = [...entry.aliases, ...entry.topics, entry.title].some(phrase => phraseMatches(phrase, expanded));
    if (!candidates.has(Number(row.rowid)) && !aliasHit) continue;
    const result = relevance(entry, expanded, queryWords);
    if (result.score) ranked.push({ ...entry, ...result });
  }
  const focused = preciseResults(ranked, expanded);
  return { items: focused.slice(start, start + pageSize), total: focused.length, query, mode: 'local_knowledge' };
}
export function retrieveForRecord(record, { query = '', limit = 6 } = {}) {
  const context = [];
  const add = (kind, text) => { const clean = String(text || '').trim().slice(0, 1800); if (clean && !context.some(item => item.text === clean)) context.push({ kind, text: clean }); };
  add('question', query);
  // Answer notes read "Trace's question?\nthe answer". Only the answer is the student's clue.
  const askedByTrace = new Set((record.questions || []).map(question => String(question.question || '').trim()));
  const studentWords = text => { const lines = String(text || '').split('\n'); const kept = lines.filter(line => !askedByTrace.has(line.trim())); return (kept.length === 2 && /[?？]\s*$/.test(kept[0]) ? kept.slice(1) : kept).join('\n'); };
  for (const note of (record.notes || []).slice(-3)) add('user_note', studentWords(note.text));
  if (!record.notes?.length) for (const section of (record.sections || []).filter(section => section.evidence === 'user_provided').slice(-3)) add('user_note', studentWords(section.body));
  for (const concept of (record.analysis?.visualConcepts || []).slice(0, 12)) add('model_observation', concept);
  add('ocr_text', record.analysis?.ocrText);
  if (record.artwork) {
    add(record.artwork.source === 'manual' ? 'user_note' : 'collection_metadata', [record.artwork.medium, record.artwork.sourceClassification, ...(record.artwork.tags || [])].filter(Boolean).join(' '));
  }
  const domainHints = record.artwork?.domains || (record.analysis?.semanticDomain ? [record.analysis.semanticDomain] : []);
  const recordDomain = domainHints.length === 1 && domains.includes(domainHints[0]) ? domainHints[0] : 'all';
  if (!context.length) return { items: [], total: 0, query: '', context, mode: 'local_knowledge', status: 'needs_context', support: 'general_learning_knowledge', notice: 'Add a label, a visible feature or a question to retrieve relevant learning references. Your study profile alone is not evidence about this work.' };
  const notice = 'These are source-backed learning references matched to the supplied clues. They do not confirm this artwork’s materials, device, typeface or the artist’s intention.';
  // Tiers, most specific first. Each tier is searched on its own so record metadata
  // ("Oil on canvas") can never outrank what the student actually asked.
  const tiers = [
    { name: 'your question', kinds: ['question'], domain: 'all' },
    { name: 'your notes', kinds: ['user_note'], domain: 'all' },
    { name: context.some(item => item.kind === 'model_observation') ? 'what the model saw and the label text' : 'the label text', kinds: ['model_observation', 'ocr_text'], domain: recordDomain },
    { name: 'the collection record', kinds: ['collection_metadata'], domain: recordDomain },
  ];
  const asked = context.filter(item => ['question', 'user_note'].includes(item.kind)).map(item => item.text);
  const unmatched = [];
  for (const tier of tiers) {
    const text = context.filter(item => tier.kinds.includes(item.kind)).map(item => item.text).join('\n').slice(0, 6000);
    if (!text) continue;
    // Notes are searched one at a time so an old note can't drag in an unrelated topic.
    const parts = tier.kinds.includes('user_note') ? context.filter(item => item.kind === 'user_note').map(item => item.text).reverse() : [text];
    let result = null;
    for (const part of parts) { const found = searchKnowledge(part, { domain: tier.domain, limit }); if (found.items.length) { result = found; break; } }
    if (!result) {
      // A question typed right now gets a straight "not in the library" rather than an unrelated reference.
      if (tier.name === 'your question') return { items: [], total: 0, query: text, context, tier: tier.name, mode: 'local_knowledge', status: 'no_match', support: 'general_learning_knowledge', notice: 'The knowledge library has no entry that matches your question yet. Nothing unrelated was attached.' };
      if (tier.kinds.includes('user_note')) unmatched.push(tier.name);
      continue;
    }
    const fromStudent = ['your question', 'your notes'].includes(tier.name);
    const fallbackNote = !fromStudent && asked.length ? ` Nothing in the library matched ${unmatched.join(' or ') || 'your words'}, so this is based on ${tier.name} instead.` : '';
    return { ...result, context, tier: tier.name, status: 'matched', support: 'general_learning_knowledge', notice: notice + fallbackNote,
      items: result.items.map(item => ({ ...item, matchedFrom: tier.name, retrievalReason: `Matched ${tier.name}: ${item.matchedTerms.join(', ')}.${fallbackNote} General reference only; not proof about this work.` })) };
  }
  return { items: [], total: 0, query: asked[0] || '', context, mode: 'local_knowledge', status: 'no_match', support: 'general_learning_knowledge',
    notice: asked.length ? 'The knowledge library has no entry that matches your question yet. Nothing unrelated was attached.' : notice };
}
