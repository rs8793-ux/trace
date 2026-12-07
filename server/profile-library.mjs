// Shared engine for Trace's capability libraries (sensors, techniques).
// A library has cues (what a student notices) and items (sensors or techniques) that score
// each cue from -2 (contradicts) to 2 (strong fit). Matching is deterministic and explainable.
import fs from 'node:fs';
import { z } from 'zod';
import { db } from './store.mjs';

const scale = z.union([z.literal(-2), z.literal(-1), z.literal(1), z.literal(2)]);
const sourceSchema = z.object({ title: z.string().min(2).max(300), organization: z.string().min(2).max(120), url: z.string().url().refine(url => url.startsWith('https://')) });

// primaryKind: cues that decide what an item is (a trigger, a visible mark); the other kind is context.
export function createLibrary({ file, table, cuesKey, itemsKey, kinds, primaryKind, itemFields, adjust = () => null, requirePrimary = false, primaryWeight = 2, needPrimaryHit = true }) {
  const cueSchema = z.object({ id: z.string().regex(/^[a-z_]+$/), kind: z.enum(kinds), label: z.string().min(3).max(120), zh: z.string().max(500), en: z.string().max(500) });
  const itemSchema = z.object({ id: z.string().regex(/^[a-z0-9_]+$/), name: z.string().min(2).max(120), capabilities: z.record(z.string(), scale), test: z.string().min(10).max(700), knowledgeIds: z.array(z.string().max(100)).max(6), source: sourceSchema, ...itemFields });
  const schema = z.object({ version: z.number(), note: z.string().optional(), [cuesKey]: z.array(cueSchema).min(1), [itemsKey]: z.array(itemSchema).min(1) })
    .superRefine((library, ctx) => {
      const known = new Set(library[cuesKey].map(cue => cue.id));
      for (const item of library[itemsKey]) for (const id of Object.keys(item.capabilities)) if (!known.has(id)) ctx.addIssue({ code: 'custom', message: `${item.id} uses unknown cue "${id}"` });
    });
  const itemsTable = `${table}_items`, cuesTable = `${table}_cues`;
  let cache = null;

  function ensureTables() {
    db.exec(`CREATE TABLE IF NOT EXISTS ${itemsTable} (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS ${cuesTable} (id TEXT PRIMARY KEY, data TEXT NOT NULL)`);
  }
  function importLibrary({ file: from = file } = {}) {
    ensureTables();
    const library = schema.parse(JSON.parse(fs.readFileSync(from, 'utf8')));
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.exec(`DELETE FROM ${itemsTable}; DELETE FROM ${cuesTable}`);
      const addItem = db.prepare(`INSERT INTO ${itemsTable}(id,data,updated_at) VALUES(?,?,?)`);
      const addCue = db.prepare(`INSERT INTO ${cuesTable}(id,data) VALUES(?,?)`);
      for (const item of library[itemsKey]) addItem.run(item.id, JSON.stringify(item), now);
      for (const cue of library[cuesKey]) addCue.run(cue.id, JSON.stringify(cue));
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    cache = null;
    return { items: library[itemsKey].length, cues: library[cuesKey].length };
  }
  // Reload when an import (possibly from another process) changed the tables.
  function library() {
    ensureTables();
    const stamp = db.prepare(`SELECT MAX(updated_at) AS at, COUNT(*) AS n FROM ${itemsTable}`).get();
    const version = `${stamp.at}|${stamp.n}`;
    if (cache && cache.version === version) return cache;
    const items = db.prepare(`SELECT data FROM ${itemsTable} ORDER BY id`).all().map(row => JSON.parse(row.data));
    const cues = db.prepare(`SELECT data FROM ${cuesTable} ORDER BY id`).all().map(row => JSON.parse(row.data));
    if (!items.length) { importLibrary(); return library(); }
    cache = { items, cues, byCue: new Map(cues.map(cue => [cue.id, cue])), version };
    return cache;
  }
  function extract(texts) {
    const { cues } = library();
    const text = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).join('\n');
    const found = new Set();
    for (const cue of cues) {
      const zh = cue.zh && new RegExp(cue.zh, 'u');
      const en = cue.en && new RegExp(`\\b(?:${cue.en})`, 'iu');
      if ((zh && zh.test(text)) || (en && en.test(text))) found.add(cue.id);
    }
    return [...found];
  }
  function match(cueIds, { limit = 6, exclude = [] } = {}) {
    const { items, byCue } = library();
    const wanted = [...new Set(cueIds)].filter(id => byCue.has(id));
    if (!wanted.length) return { cues: [], candidates: [] };
    const primary = wanted.filter(id => byCue.get(id).kind === primaryKind);
    // Some libraries need a deciding cue: "oil on canvas" alone says nothing about how it was painted.
    if (requirePrimary && !primary.length) return { cues: wanted.map(id => ({ id, label: byCue.get(id).label, kind: byCue.get(id).kind })), candidates: [] };
    const value = (item, id) => item.capabilities[id] || adjust(item, id) || 0;
    const scored = items.filter(item => !exclude.includes(item.id)).map(item => {
      const fits = [], partial = [], conflicts = [];
      let score = 0;
      for (const id of wanted) {
        const v = value(item, id);
        score += byCue.get(id).kind === primaryKind ? v * primaryWeight : v; // the deciding cues count double by default
        if (v === 2) fits.push(id); else if (v === 1) partial.push(id); else if (v < 0) conflicts.push(id);
      }
      const primaryHits = primary.filter(id => value(item, id) > 0);
      const coversPrimary = primary.every(id => value(item, id) > 0) && primary.some(id => value(item, id) === 2);
      return { item, score, fits, partial, conflicts, primaryHits, coversPrimary };
    }).filter(entry => entry.score > 0 && entry.fits.length + entry.partial.length > 0 && (!needPrimaryHit || !primary.length || entry.primaryHits.length > 0));
    scored.sort((a, b) => b.score - a.score || a.conflicts.length - b.conflicts.length || b.fits.length - a.fits.length || a.item.name.localeCompare(b.item.name));
    const label = id => byCue.get(id)?.label || id;
    return {
      cues: wanted.map(id => ({ id, label: label(id), kind: byCue.get(id).kind })),
      candidates: scored.slice(0, limit).map(({ item, score, fits, partial, conflicts, coversPrimary }) => ({
        ...item, capabilities: undefined, score,
        fit: !conflicts.length && (primary.length && needPrimaryHit ? coversPrimary : fits.length >= Math.min(2, wanted.length) || fits.length >= 2) ? 'strong' : 'possible',
        fits: fits.map(label), partial: partial.map(label), conflicts: conflicts.map(label),
      })),
    };
  }
  return { schema, importLibrary, library, extract, match };
}

// What the student said about a trace: notes and answers, without Trace's own question lines.
export function studentText(record) {
  const asked = new Set((record.questions || []).map(question => String(question.question || '').trim()));
  const notes = (record.notes || []).map(note => String(note.text || '').split('\n').filter(line => !asked.has(line.trim()) && !/[?？]\s*$/.test(line)).join('\n'));
  const answers = (record.questions || []).filter(question => question.answer).map(question => question.answer);
  return [...notes, ...answers].filter(Boolean);
}
