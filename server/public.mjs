// Safeguards for running Trace on the open internet (TRACE_PUBLIC=1).
// Locally (the default) none of this applies: the owner's own computer is trusted.
//
// In public mode:
// - Only the configured web pages (TRACE_ALLOWED_ORIGINS) may call the API from a browser.
// - Paid AI work has daily limits per visitor and for the whole site, and only a few jobs run at once.
// - A trace can only be changed by the browser that made it, or by the owner (TRACE_OWNER_TOKEN).
// - Owner-only actions: editing the shared learning profile, deleting files, re-importing the database.
// - Error text shown to visitors never carries file paths, keys or provider account details.
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { db, DATA } from './store.mjs';

export const PUBLIC = process.env.TRACE_PUBLIC === '1';
const number = (name, fallback) => { const value = Number(process.env[name]); return Number.isFinite(value) && value >= 0 ? value : fallback; };
export const limits = {
  // One credit is one photo analysed (or one note answered). Defaults are deliberately small; raise them with env vars.
  visitorCredits: number('TRACE_VISITOR_DAILY_CREDITS', 10),
  siteCredits: number('TRACE_SITE_DAILY_CREDITS', 60),
  siteDrawings: number('TRACE_SITE_DAILY_DRAWINGS', 25),
  visitorUploads: number('TRACE_VISITOR_DAILY_UPLOADS', 40),
  visitorLiveSearches: number('TRACE_VISITOR_DAILY_SEARCHES', 30),
  concurrentJobs: number('TRACE_CONCURRENT_JOBS', 2),
  queuedJobs: number('TRACE_QUEUED_JOBS', 6),
  requestsPerMinute: number('TRACE_REQUESTS_PER_MINUTE', 300),
  minFreeDiskMb: number('TRACE_MIN_FREE_DISK_MB', 400),
};
const origins = new Set((process.env.TRACE_ALLOWED_ORIGINS || '').split(',').map(value => value.trim().replace(/\/$/, '')).filter(Boolean));
const ownerToken = process.env.TRACE_OWNER_TOKEN || '';
const salt = process.env.TRACE_VISITOR_SALT || ownerToken || 'trace-public';
if (PUBLIC && ownerToken.length < 24) console.warn('Trace public mode: TRACE_OWNER_TOKEN is missing or short, so owner-only actions are disabled.');

export class PublicError extends Error { constructor(status, message) { super(message); this.status = status; } }

db.exec(`CREATE TABLE IF NOT EXISTS usage(day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, key));
CREATE TABLE IF NOT EXISTS record_creators(record_id TEXT PRIMARY KEY, visitor TEXT NOT NULL, created_at TEXT NOT NULL);`);

const hash = value => createHash('sha256').update(`${salt}:${value}`).digest('hex').slice(0, 32);
function clientIp(req) {
  // Fly.io puts the visitor's address in Fly-Client-IP; other proxies use X-Forwarded-For.
  return String(req.headers['fly-client-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || 'unknown').trim();
}
// Who is asking: the network address (for limits, which a fresh browser can't reset) and the browser's own id (for ownership).
export function visitor(req) {
  const browser = String(req.headers['x-trace-visitor'] || '');
  return { ip: hash(`ip:${clientIp(req)}`), browser: /^[A-Za-z0-9-]{16,80}$/.test(browser) ? hash(`browser:${browser}`) : null };
}

export function isOwner(req) {
  if (!PUBLIC) return true;
  const given = /^Bearer (.+)$/.exec(String(req.headers.authorization || ''))?.[1] || '';
  if (ownerToken.length < 24 || given.length !== ownerToken.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(ownerToken));
}
export function requireOwner(req) {
  if (!isOwner(req)) throw new PublicError(403, 'Only the owner of this Trace can do that.');
}

// CORS for the GitHub Pages front end. Returns true when the request was a preflight and has been answered.
export function allowOrigin(req, res) {
  if (!PUBLIC) return false;
  const origin = String(req.headers.origin || '').replace(/\/$/, '');
  const sameSite = origin && origin === `https://${req.headers.host}`;
  if (origin && !origins.has(origin) && !sameSite) throw new PublicError(403, 'This website is not allowed to use Trace.');
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method !== 'OPTIONS') return false;
  res.writeHead(204, {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Trace-Visitor',
    'Access-Control-Max-Age': '600',
  });
  res.end();
  return true;
}

// A rolling one-minute request count per address, against floods rather than normal browsing.
const recent = new Map();
setInterval(() => { const cutoff = Date.now() - 60_000; for (const [key, times] of recent) { const kept = times.filter(t => t > cutoff); if (kept.length) recent.set(key, kept); else recent.delete(key); } }, 60_000).unref();
export function throttle(req) {
  if (!PUBLIC) return;
  const key = visitor(req).ip, now = Date.now();
  const times = (recent.get(key) || []).filter(t => t > now - 60_000);
  if (times.length >= limits.requestsPerMinute) throw new PublicError(429, 'Too many requests at once. Wait a minute and try again.');
  times.push(now); recent.set(key, times);
}

const today = () => new Date().toISOString().slice(0, 10);
const used = (key) => db.prepare('SELECT count FROM usage WHERE day=? AND key=?').get(today(), key)?.count || 0;
const add = (key, amount) => db.prepare('INSERT INTO usage(day, key, count) VALUES(?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET count=count+excluded.count').run(today(), key, amount);
// Takes `amount` from the daily allowances before paid work starts; refuses once a limit is reached.
export function spend(req, amount = 1) {
  if (!PUBLIC || isOwner(req)) return;
  const who = `credits:${visitor(req).ip}`;
  if (used('credits:site') + amount > limits.siteCredits) throw new PublicError(429, 'Trace has used up today’s AI analyses for everyone. Please come back tomorrow.');
  if (used(who) + amount > limits.visitorCredits) throw new PublicError(429, `You’ve used today’s ${limits.visitorCredits} free AI analyses. Please come back tomorrow.`);
  add('credits:site', amount); add(who, amount);
}
// Gives back what `spend` took when the job didn't run (it failed, or Trace was too busy).
export function refund(req, amount = 1) {
  if (!PUBLIC || isOwner(req)) return;
  add('credits:site', -amount); add(`credits:${visitor(req).ip}`, -amount);
}
export function count(req, kind, limit, message) {
  if (!PUBLIC || isOwner(req)) return;
  const key = `${kind}:${visitor(req).ip}`;
  if (used(key) >= limit) throw new PublicError(429, message);
  add(key, 1);
}
// Exploded drawings (OpenAI images) have their own site-wide daily cap. Returns a reason when refused.
export function drawingRefusal() {
  if (!PUBLIC) return null;
  if (used('drawings:site') >= limits.siteDrawings) return 'Trace has drawn today’s exploded views for everyone. Try “Try again” tomorrow.';
  add('drawings:site', 1);
  return null;
}

// Only a few paid jobs run at once; a few more wait their turn, and beyond that Trace asks people to come back.
let running = 0;
const waiting = [];
export async function job(work) {
  if (!PUBLIC) return work();
  if (running < limits.concurrentJobs) running++;
  else if (waiting.length < limits.queuedJobs) await new Promise(resolve => waiting.push(resolve));
  else throw new PublicError(503, 'Trace is busy with other visitors’ photos. Try again in a few minutes.');
  try { return await work(); }
  finally { const next = waiting.shift(); if (next) next(); else running--; }
}

export function enoughDisk() {
  if (!PUBLIC) return;
  try {
    const stats = fs.statfsSync(DATA);
    if ((stats.bavail * stats.bsize) / 1048576 < limits.minFreeDiskMb) throw new PublicError(507, 'Trace’s storage is full right now, so new files can’t be added.');
  } catch (error) { if (error instanceof PublicError) throw error; }
}

// Ownership: a trace (or an uploaded file, by its id) made in public mode belongs to the browser that made it.
export function claim(req, recordIds) {
  if (!PUBLIC) return;
  const { browser } = visitor(req);
  if (!browser) return;
  const insert = db.prepare('INSERT OR IGNORE INTO record_creators(record_id, visitor, created_at) VALUES(?, ?, ?)');
  for (const id of recordIds.filter(Boolean)) insert.run(id, browser, new Date().toISOString());
}
export function canEdit(req, recordId) {
  if (!PUBLIC || isOwner(req)) return true;
  const { browser } = visitor(req);
  const row = db.prepare('SELECT visitor FROM record_creators WHERE record_id=?').get(recordId);
  return !!browser && row?.visitor === browser;
}
export function requireEdit(req, recordId) {
  if (!canEdit(req, recordId)) throw new PublicError(403, 'Only the person who made this trace can change it. Start your own trace to ask Trace about a work.');
}
export function editableIds(req, ids) {
  if (!PUBLIC || isOwner(req)) return ids;
  const { browser } = visitor(req);
  if (!browser) return [];
  const mine = new Set(db.prepare('SELECT record_id FROM record_creators WHERE visitor=?').all(browser).map(row => row.record_id));
  return ids.filter(id => mine.has(id));
}

// Text that may reach visitors: no absolute paths, no key fragments.
export function scrub(text) {
  const value = String(text ?? '');
  if (!PUBLIC) return value;
  return value.replace(/(?:^|(?<=[\s'"(:=]))\/(?:[\w.@+-]+\/)+[\w.@+-]*/g, '[file]').replace(/\b(?:sk|pk|rk)-[\w*.-]{6,}/g, '[key]').slice(0, 400);
}
