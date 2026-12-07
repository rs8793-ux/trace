import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { createHash } from 'node:crypto';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.resolve(process.env.TRACE_DATA_DIR || path.join(ROOT, 'data'));
export const UPLOADS = path.join(DATA, 'uploads');
export const CATALOG_IMAGES = path.join(DATA, 'catalog-images');
for (const dir of [DATA, UPLOADS, CATALOG_IMAGES]) fs.mkdirSync(dir, { recursive: true });
export const db = new DatabaseSync(path.join(DATA, 'trace.sqlite'));
// WAL keeps archive reads available while imported collections are indexed.
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS profiles(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS artworks(id TEXT PRIMARY KEY,title TEXT NOT NULL,artist TEXT NOT NULL,source TEXT NOT NULL,domains TEXT NOT NULL DEFAULT '[]',data TEXT NOT NULL,local_image TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);
 CREATE VIRTUAL TABLE IF NOT EXISTS artwork_search USING fts5(id UNINDEXED,words,tokenize='unicode61');
 CREATE INDEX IF NOT EXISTS artworks_source ON artworks(source);
 CREATE TABLE IF NOT EXISTS artists(id TEXT PRIMARY KEY,name TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS vocabulary(id TEXT PRIMARY KEY,source TEXT NOT NULL,label TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS remote_cache(id TEXT PRIMARY KEY,source TEXT NOT NULL,data TEXT NOT NULL,expires_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,path TEXT NOT NULL,sha256 TEXT NOT NULL,bytes INTEGER NOT NULL,analysis TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,title TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS records_updated ON records(updated_at DESC);
 CREATE TABLE IF NOT EXISTS analysis_requests(id TEXT PRIMARY KEY,status TEXT NOT NULL,result TEXT,error TEXT,updated_at TEXT NOT NULL);
 `);
export function readJson(file, fallback = null) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } }
export const getMeta = key => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
export const setMeta = (key, value) => db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
const clipped = (v, n) => String(v ?? '').slice(0, n);
export function normalizeArtwork(a) {
  return { id: clipped(a.id,100), title: clipped(a.title,2000), titleZh: clipped(a.titleZh,2000), artist: clipped(a.artist,6000), date: clipped(a.date,200), medium: clipped(a.medium,6000), description: clipped(String(a.description ?? '').replace(/\s+/g,' ').trim(),1500), dimensions: clipped(a.dimensions,6000), source: clipped(a.source || 'manual',80), sourceName: clipped(a.sourceName || a.source,200), url: /^https:\/\//.test(a.url || '') ? clipped(a.url,2000) : '', apiUrl: /^https:\/\//.test(a.apiUrl || '') ? clipped(a.apiUrl,2000) : '', image: /^https:\/\//.test(a.image || '') ? clipped(a.image,2000) : '', localImage: a.localImage || '', license: clipped(a.license,200), tags: (a.tags || []).filter(Boolean).map(x=>clipped(x,150)).slice(0,30), wikidata: /^https:\/\//.test(a.wikidata || '') ? a.wikidata : '', aliases: (a.aliases || []).map(x=>clipped(x,200)).slice(0,100), domains: (a.domains || []).slice(0,10), cataloged:String(a.cataloged??""),sourceClassification:clipped(a.sourceClassification||a.classification,500),sourceDepartment:clipped(a.sourceDepartment||a.department,500),...(a.expiresAt?{expiresAt:a.expiresAt}:{}),retrievedAt: a.retrievedAt || new Date().toISOString() };
}
const insertArt = db.prepare('INSERT INTO artworks(id,title,artist,source,domains,data,local_image,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,artist=excluded.artist,source=excluded.source,domains=excluded.domains,data=excluded.data,local_image=excluded.local_image,updated_at=excluded.updated_at');
const deleteSearch = db.prepare('DELETE FROM artwork_search WHERE rowid=?');
const insertSearch = db.prepare('INSERT INTO artwork_search(rowid,id,words) VALUES(?,?,?)');
export function upsertArtwork(raw) {
  const a = normalizeArtwork(raw);
  const imageFile = ['.jpg','.jpeg','.png','.webp'].map(ext=>path.join(CATALOG_IMAGES,a.id+ext)).find(f=>fs.existsSync(f));
  if (imageFile) a.localImage = `/api/catalog-image/${a.id}`;
  const old = db.prepare('SELECT data FROM artworks WHERE id=?').get(a.id);
  if (old) { const previous = JSON.parse(old.data); a.titleZh ||= previous.titleZh; a.aliases = [...new Set([...(previous.aliases||[]),...a.aliases])].slice(0,100); if (!imageFile) a.localImage ||= previous.localImage; }
  insertArt.run(a.id,a.title,a.artist,a.source,JSON.stringify(a.domains),JSON.stringify(a),imageFile || '',a.retrievedAt);
  const rowid=db.prepare('SELECT rowid FROM artworks WHERE id=?').get(a.id).rowid;
  deleteSearch.run(rowid);
  insertSearch.run(rowid,a.id,[a.title,a.titleZh,a.artist,a.medium,a.description,a.sourceName,a.sourceClassification,...a.tags,...a.aliases,...a.domains].join(' '));
  return a;
}
export function artwork(id) { const row=db.prepare('SELECT data FROM artworks WHERE id=?').get(id)||db.prepare('SELECT data FROM remote_cache WHERE id=? AND expires_at>?').get(id,new Date().toISOString());return row ? JSON.parse(row.data) : null; }
const aliases = [['梵高','Van Gogh'],['莫奈','Monet'],['塞尚','Cezanne'],['塞尚','Cézanne'],['德加','Degas'],['维米尔','Vermeer'],['马奈','Manet'],['毕加索','Picasso'],['马蒂斯','Matisse'],['包豪斯','Bauhaus'],['椅子','chair'],['海报','poster'],['雕塑','sculpture'],['油画','oil'],['交互','interaction'],['装置','installation'],['陶瓷','ceramic']];
export function searchArtworks(q='', {source='all',domain='',limit=24,offset=0}={}) {
  const filters=[],values=[];
  if(source&&source!=='all'){filters.push('a.source=?');values.push(source);}
  if(domain&&domain!=='all'){filters.push('a.domains LIKE ?');values.push(`%"${domain}"%`);}
  const cleaned=q.trim().slice(0,200); const where=filters.length?' AND '+filters.join(' AND '):'';
  if(!cleaned) return db.prepare(`SELECT a.data FROM artworks a WHERE 1=1${where} ORDER BY (local_image!='') DESC,a.id LIMIT ? OFFSET ?`).all(...values,limit,offset).map(x=>JSON.parse(x.data));
  const expanded=[cleaned,...aliases.filter(([zh])=>cleaned.includes(zh)).map(([,en])=>en)].join(' ');
  const words=expanded.match(/[\p{L}\p{N}]+/gu)?.filter(w=>w.length>1).slice(0,25)||[];
  if(!words.length)return [];
  const match=words.map(w=>'"'+w.replaceAll('"','""')+'"').join(' OR ');
  let rows=db.prepare(`SELECT a.data FROM artwork_search s JOIN artworks a ON a.id=s.id WHERE artwork_search MATCH ?${where} ORDER BY bm25(artwork_search),(a.local_image!='') DESC LIMIT ? OFFSET ?`).all(match,...values,limit,offset);
  if(!rows.length)rows=db.prepare(`SELECT a.data FROM artworks a WHERE (a.title LIKE ? OR a.artist LIKE ? OR a.data LIKE ?)${where} LIMIT ? OFFSET ?`).all(`%${cleaned}%`,`%${cleaned}%`,`%${cleaned}%`,...values,limit,offset);
  return rows.map(x=>JSON.parse(x.data));
}
export const allRecords = () => db.prepare('SELECT data FROM records ORDER BY updated_at DESC LIMIT 2000').all().map(x=>JSON.parse(x.data));
export function getRecord(id){const r=db.prepare('SELECT data FROM records WHERE id=?').get(id);return r?JSON.parse(r.data):null;}
export function createRecord(r){r.version=1;db.prepare('INSERT INTO records(id,title,data,version,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(r.id,r.title,JSON.stringify(r),r.version,r.createdAt,r.updatedAt);return r;}
export function saveRecord(r){const old=getRecord(r.id);if(!old)throw Object.assign(new Error('Trace not found.'),{status:404});if(old.version!==r.version)throw Object.assign(new Error('This trace was updated in another window. Refresh and try again.'),{status:409});r.createdAt=old.createdAt;r.updatedAt=new Date().toISOString();const version=r.version;r.version++;const result=db.prepare('UPDATE records SET title=?,data=?,version=?,updated_at=? WHERE id=? AND version=?').run(r.title,JSON.stringify(r),r.version,r.updatedAt,r.id,version);if(!result.changes)throw Object.assign(new Error('Save conflict. Refresh and try again.'),{status:409});return r;}
export function getAsset(id){const a=db.prepare('SELECT * FROM assets WHERE id=?').get(id);if(!a)return null;let target=path.isAbsolute(a.path)?a.path:path.resolve(DATA,a.path);if(!target.startsWith(DATA+path.sep)||!fs.existsSync(target)){const portable=path.join(UPLOADS,path.basename(a.path));if(fs.existsSync(portable))target=portable;}if(target.startsWith(DATA+path.sep))db.prepare('UPDATE assets SET path=? WHERE id=?').run(path.relative(DATA,target),id);return {...a,path:target};}
export function overview(){return {database:'data/trace.sqlite',artworks:Number(db.prepare('SELECT COUNT(*) n FROM artworks').get().n),artists:Number(db.prepare('SELECT COUNT(*) n FROM artists').get().n),terms:Number(db.prepare('SELECT COUNT(*) n FROM vocabulary').get().n),cachedRemote:Number(db.prepare('SELECT COUNT(*) n FROM remote_cache WHERE expires_at>?').get(new Date().toISOString()).n),records:Number(db.prepare('SELECT COUNT(*) n FROM records').get().n),uploads:Number(db.prepare('SELECT COUNT(*) n FROM assets').get().n),sources:[...db.prepare('SELECT source,COUNT(*) count,SUM(local_image!=\'\') imageCount FROM artworks GROUP BY source').all(),...db.prepare('SELECT source,COUNT(*) count,0 imageCount,1 temporary FROM remote_cache WHERE expires_at>? GROUP BY source').all(new Date().toISOString())],domains:db.prepare("SELECT j.value domain,COUNT(*) count FROM artworks a,json_each(a.domains) j GROUP BY j.value").all(),databaseBytes:fs.statSync(path.join(DATA,'trace.sqlite')).size};}
export async function importData(){
  const packs=[path.join(DATA,'catalog.json'),path.join(DATA,'reference-catalog.json'),path.join(DATA,'imported-catalog.json'),path.join(DATA,'design-collections.json')];
  if(!fs.existsSync(packs[0]))packs.push(path.join(ROOT,'lib/catalog-seed.json'));
  for(const file of packs){if(!fs.existsSync(file))continue;const stat=fs.statSync(file);const key='import:'+path.basename(file), signature=`v2:${stat.size}:${stat.mtimeMs}`;if(getMeta(key)===signature)continue;const raw=readJson(file,[]);const items=Array.isArray(raw)?raw:(raw.items||[]);db.exec('BEGIN');try{for(const a of items)upsertArtwork(a);setMeta(key,signature);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  const jsonl=path.join(DATA,'moma-catalog.jsonl');
  if(fs.existsSync(jsonl)){const stat=fs.statSync(jsonl),sig=`v2:${stat.size}:${stat.mtimeMs}`;if(getMeta('moma-jsonl')!==sig){let count=0;db.exec('BEGIN');try{for await(const line of readline.createInterface({input:fs.createReadStream(jsonl),crlfDelay:Infinity})){if(line.trim()){upsertArtwork(JSON.parse(line));count++;}}setMeta('moma-jsonl',sig);setMeta('moma-count',count);db.exec('COMMIT');console.log(`Trace: imported ${count} MoMA metadata records`);}catch(e){db.exec('ROLLBACK');throw e;}}}
  const artistsFile=path.join(DATA,'moma-artists.jsonl');
  if(fs.existsSync(artistsFile)){const st=fs.statSync(artistsFile),sig=String(st.size)+':'+st.mtimeMs;if(getMeta('moma-artists')!==sig){db.exec('BEGIN');try{for await(const line of readline.createInterface({input:fs.createReadStream(artistsFile),crlfDelay:Infinity})){if(!line.trim())continue;const a=JSON.parse(line);db.prepare('INSERT INTO artists(id,name,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(String(a.id||a.ConstituentID||a.constituentId),String(a.name||a.DisplayName||a.displayName||''),JSON.stringify(a));}setMeta('moma-artists',sig);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}}
  for(const file of [path.join(DATA,'terms.json'),path.join(ROOT,'lib/terms-seed.json')]){for(const t of readJson(file,[])){db.prepare('INSERT INTO vocabulary(id,source,label,data) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(`${t.source||'getty'}:${t.id}`,t.source||'getty',t.label||'',JSON.stringify(t));}}
  const vaFile=path.join(DATA,'va-cache.json');const va=readJson(vaFile);if(va){const now=new Date().toISOString();const valid=(va.items||[]).filter(a=>(a.expiresAt||va.expiresAt)>now);if(valid.length!==(va.items||[]).length)fs.writeFileSync(vaFile,JSON.stringify({...va,items:valid},null,2));for(const raw of valid){const a=normalizeArtwork({...raw,expiresAt:raw.expiresAt||va.expiresAt});db.prepare('INSERT INTO remote_cache(id,source,data,expires_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at').run(a.id,a.source,JSON.stringify(a),a.expiresAt);}db.prepare('DELETE FROM remote_cache WHERE expires_at<=?').run(now);}
  const registry=readJson(path.join(DATA,'source-registry.json'),[]);for(const s of Array.isArray(registry)?registry:(registry.sources||[]))db.prepare('INSERT INTO sources(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(s.id,JSON.stringify(s));
  if(!getMeta('legacy-imported')){const old=readJson(path.join(DATA,'imported-state.json'));if(old){if(old.profile)db.prepare('INSERT OR IGNORE INTO profiles(id,data) VALUES(1,?)').run(JSON.stringify(old.profile));for(const r of old.records||[]){if(!getRecord(r.id))db.prepare('INSERT INTO records(id,title,data,version,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(r.id,r.title,JSON.stringify(r),r.version||1,r.createdAt,r.updatedAt);for(const a of r.assets||[]){const f=path.join(UPLOADS,a.id);if(fs.existsSync(f)){const b=fs.readFileSync(f);db.prepare('INSERT OR IGNORE INTO assets(id,name,type,path,sha256,bytes,created_at) VALUES(?,?,?,?,?,?,?)').run(a.id,a.name,a.type,path.relative(DATA,f),createHash('sha256').update(b).digest('hex'),b.length,r.createdAt);}}}}setMeta('legacy-imported','1');}
  db.exec('PRAGMA wal_checkpoint(PASSIVE)');
}
export function countArtworks(q='', {source='all',domain=''}={}) {
  const filters=[],values=[];if(source&&source!=='all'){filters.push('a.source=?');values.push(source);}if(domain&&domain!=='all'){filters.push('a.domains LIKE ?');values.push(`%"${domain}"%`);}const where=filters.length?' AND '+filters.join(' AND '):'';
  const cleaned=q.trim().slice(0,200);if(!cleaned)return Number(db.prepare(`SELECT COUNT(*) n FROM artworks a WHERE 1=1${where}`).get(...values).n);
  const expanded=[cleaned,...aliases.filter(([zh])=>cleaned.includes(zh)).map(([,en])=>en)].join(' ');const words=expanded.match(/[\p{L}\p{N}]+/gu)?.filter(w=>w.length>1).slice(0,25)||[];if(!words.length)return 0;const match=words.map(w=>'"'+w.replaceAll('"','""')+'"').join(' OR ');
  let n=Number(db.prepare(`SELECT COUNT(*) n FROM artwork_search s JOIN artworks a ON a.id=s.id WHERE artwork_search MATCH ?${where}`).get(match,...values).n);if(!n)n=Number(db.prepare(`SELECT COUNT(*) n FROM artworks a WHERE (a.title LIKE ? OR a.artist LIKE ? OR a.data LIKE ?)${where}`).get(`%${cleaned}%`,`%${cleaned}%`,`%${cleaned}%`,...values).n);return n;
}
export function purgeExpiredCaches(){
  const now=new Date().toISOString();db.prepare('DELETE FROM remote_cache WHERE expires_at<=?').run(now);
  const cacheFile=path.join(DATA,'va-cache.json'),cached=readJson(cacheFile);if(cached?.items){const items=cached.items.filter(a=>(a.expiresAt||cached.expiresAt)>now);if(items.length!==cached.items.length)fs.writeFileSync(cacheFile,JSON.stringify({...cached,items},null,2));}
  for(const r of allRecords()){if(r.artwork?.expiresAt&&r.artwork.expiresAt<=now){const url=r.artwork.url;r.artwork=null;r.sections=r.sections.filter(s=>s.id!=='catalog'&&!/vam\.ac\.uk/.test(s.sourceUrl||''));r.sections.push({id:'expired-source',title:'Temporary collection data needs refreshing',body:'This collection record’s cache has expired. Your on-site notes and observations are preserved. Search online again for the latest collection details.',evidence:'inferred',sourceUrl:url,reason:'Expired data was removed according to the source’s cache policy. The original source link is retained.'});if(r.analysis)r.analysis={...r.analysis,status:'needs_confirmation',matchedArtworkId:undefined};saveRecord(r);}}
}
export function cachedArtworks(q='', {source='all',domain=''}={}) {
  const now=new Date().toISOString();let rows=db.prepare('SELECT data FROM remote_cache WHERE expires_at>?').all(now).map(x=>JSON.parse(x.data));
  const phrase=q.trim().toLowerCase();const searches=[phrase,...aliases.filter(([zh])=>phrase.includes(zh)).map(([,en])=>en.toLowerCase())].filter(Boolean);
  return rows.filter(a=>(!source||source==='all'||a.source===source)&&(!domain||domain==='all'||(a.domains||[]).includes(domain))&&(!phrase||searches.some(term=>[a.title,a.titleZh,a.artist,a.medium,...(a.tags||[]),...(a.aliases||[])].join(' ').toLowerCase().includes(term))));
}
