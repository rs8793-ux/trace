/** Open product-design and media-art collections → data/design-collections.json.
 *  Each source's metadata licence allows a local copy (CC0, CC BY or free reuse; Rhizome is CC BY-NC).
 *  Image links are kept only where the image itself is CC0, public domain or on Wikimedia Commons;
 *  otherwise a record links to its source page. The server loads the pack on start (or `npm run db:import`).
 *  Usage: node scripts/data/import-design-collections.mjs [source …]   (default: every source)
 *  Sources: cooperhewitt ars_electronica mak tmw wikidata designmuseumgent madb whitney rhizome */
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACK = path.join(root, 'data', 'design-collections.json');
const REPORT = path.join(root, 'data', 'design-collections-report.json');
const UA = 'Trace/1.0 (personal design-learning archive; open-data import)';
const now = new Date().toISOString();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const unique = values => [...new Set(values.map(clean).filter(Boolean))];
const https = value => /^https:\/\//.test(value || '') ? value : '';

async function request(url, init = {}, { tries = 5, wait = 2000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, { ...init, headers: { 'user-agent': UA, accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(120000) });
    } catch (error) {
      if (attempt >= tries) throw error;
      await pause(wait * attempt); continue;
    }
    if (response.ok) return response;
    if ((response.status === 429 || response.status >= 500) && attempt < tries) { await pause(response.status === 429 ? 30000 : wait * attempt); continue; }
    throw new Error(`HTTP ${response.status} for ${url.slice(0, 160)}`);
  }
}
const getJson = async (url, init, options) => (await request(url, init, options)).json();

/* ---------- Cooper Hewitt (GraphQL; CC0 metadata) ---------- */
// The API returns at most 10,000 hits per ordering, so the department is read in several orderings
// (from both ends) until every object has been seen.
async function cooperhewitt(log) {
  const fields = 'id summary title date medium classification department agent { summary role } description identifier multimedia';
  const query = (department, size, page, sort) => `{ object(department:"${department}", size:${size}, page:${page}${sort ? `, sort:${sort}` : ''}) { ${fields} } }`;
  const call = async text => {
    const data = await getJson('https://api.cooperhewitt.org/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: text }) });
    await pause(2100); // the API allows about one request a second, 30 a minute
    if (data.errors) throw new Error(data.errors[0]?.message || 'GraphQL error');
    return data;
  };
  const seen = new Map();
  for (const [department, domain] of [['Product Design and Decorative Arts Department', 'product_design'], ['Digital', 'interaction_design']]) {
    let hits = Infinity;
    for (const sort of ['{id:"asc"}', '{id:"desc"}', '{summary:"asc"}', '{summary:"desc"}', '{creationYear:"asc"}', '{creationYear:"desc"}']) {
      for (let page = 0; page * 250 < Math.min(10000, hits); page++) {
        const data = await call(query(department, 250, page, sort));
        hits = data.extensions?.pagination?.hits ?? 0;
        for (const object of data.data?.object || []) if (!seen.has(object.id)) seen.set(object.id, cooperItem(object, domain));
        if ([...seen.values()].filter(item => item.domains[0] === domain).length >= hits) break;
      }
      const have = [...seen.values()].filter(item => item.domains[0] === domain).length;
      log(`cooperhewitt ${department}: ${have} of ${hits} after ${sort}`);
      if (have >= hits) break;
    }
  }
  return [...seen.values()];
}
export function cooperItem(object, domain) {
  const id = list(object.identifier);
  const legacy = id.find(x => x.type === 'legacy collections online id')?.value, accession = id.find(x => x.type === 'accession number')?.value;
  const agents = list(object.agent).filter(agent => list(agent.role).some(role => role?.relationship === 'maker'));
  const makers = unique(agents.map(agent => agent.summary?.title));
  const classes = unique(list(object.classification).map(x => x.summary?.title));
  const image = list(object.multimedia).find(media => media?.cc0 === true && media.type === 'image');
  return {
    id: `cooper-${legacy || String(object.id).replace('object-', '')}`,
    title: clean(object.summary?.title || list(object.title)[0]?.value) || 'Untitled object',
    artist: makers.join(', '), date: clean(list(object.date)[0]?.value), medium: unique(list(object.medium).map(x => x.value)).join(', '), dimensions: '',
    description: clean(list(object.description).find(x => /general/.test(x.type || ''))?.value || list(object.description)[0]?.value),
    source: 'cooperhewitt', sourceName: 'Cooper Hewitt, Smithsonian Design Museum',
    url: accession ? `https://www.si.edu/object/chndm_${accession.replace(/[^A-Za-z0-9-]/g, '_')}` : '',
    apiUrl: '', image: https(image?.preview?.url || ''),
    license: image ? 'CC0 metadata and image (Cooper Hewitt)' : 'CC0 metadata (Cooper Hewitt); image rights not cleared, not linked',
    tags: unique([...classes, domain === 'interaction_design' ? 'digital design' : 'product design']), domains: [domain],
    sourceClassification: classes.join(', '), sourceDepartment: clean(list(object.department)[0]?.summary?.title), retrievedAt: now,
  };
}

/* ---------- Kulturpool (Austria; CC0 metadata; image rights per record) ---------- */
const openImageRights = /^(Public Domain|CC0|CC BY|CC BY-SA)$/;
async function kulturpool(filter, map, log, label) {
  const items = [];
  for (let page = 1; ; page++) {
    const data = await getJson('https://api.kulturpool.at/search/?' + new URLSearchParams({ q: '*', filter_by: filter, per_page: '250', page: String(page) }));
    for (const hit of data.hits || []) { const item = map(hit.document); if (item) items.push(item); }
    if (page === 1) log(`${label}: ${data.found} records`);
    if (!data.hits?.length || page * 250 >= data.found) break;
    await pause(400);
  }
  return items;
}
export function kulturpoolItem(doc, { prefix, source, sourceName, domain, extraTags = [] }) {
  const identifier = clean(list(doc.identifier)[0]).replace(/[^A-Za-z0-9._-]+/g, '_');
  const title = clean(list(doc.title)[0]);
  if (!identifier || !title) return null;
  const open = openImageRights.test(doc.edmRightsName || '');
  return {
    id: `${prefix}-${identifier}`, title, artist: unique([...list(doc.creator), ...list(doc.contributor)]).join(', '),
    date: clean(list(doc.created)[0] || list(doc.date)[0] || list(doc.temporal)[0]), medium: unique(list(doc.medium)).join(', '), dimensions: '',
    description: clean(list(doc.description)[0]), source, sourceName, url: https(doc.isShownAt), apiUrl: https(doc.fullViewMetadata),
    image: open ? https(doc.previewImage) : '',
    license: `CC0 metadata via Kulturpool; image ${doc.edmRightsName || 'rights unknown'}${open ? '' : ', not linked'}`,
    tags: unique([...list(doc.dcType), ...list(doc.subject), ...extraTags]).slice(0, 30), domains: [domain],
    sourceClassification: unique(list(doc.dcType)).join(', '), sourceDepartment: unique(list(doc.subject)).slice(0, 4).join(', '), retrievedAt: now,
  };
}
const quoted = values => values.map(value => `\`${value}\``).join(',');
const ars_electronica = log => kulturpool('dataProvider:=[Ars Electronica] && dcType:=[Collection]', doc => kulturpoolItem(doc, { prefix: 'ars', source: 'ars_electronica', sourceName: 'Ars Electronica Archive (via Kulturpool)', domain: 'interaction_design', extraTags: ['media art', 'Ars Electronica'] }), log, 'Ars Electronica works');
// MAK: tableware, lighting and furniture, without the photographs of them.
const mak = log => kulturpool(`dataProvider:=\`MAK - Museum für angewandte Kunst, Wien\` && subject:=[${quoted(['Tischkultur', 'Beleuchtung', 'Bugholzmöbel', 'Industriemöbel', 'Elektrisches Haushaltsgerät', 'Kindermöbel', 'Korbmöbel', 'Klapp-/Faltmöbel', 'Deutscher Werkbund', 'Küche und Kochen', 'Spiel und Spielzeug'])}] && dcType:!=[${quoted(['Foto', 'Diapositiv', 'Negativ (Fotografie)', 'Fotoplatte', 'Postkarte'])}]`,
  doc => kulturpoolItem(doc, { prefix: 'mak', source: 'mak', sourceName: 'MAK Vienna (via Kulturpool)', domain: 'product_design', extraTags: ['applied arts', 'product design'] }), log, 'MAK design objects');
// Technisches Museum Wien: consumer technology and cutaway models, the kind of object a product breakdown studies.
const tmwTypes = ['Röhrenempfänger', 'Transistorradio', 'Amateurkamera', 'Portable (Gerät)', 'Glühlampe', 'Schalter (Technik)', 'Tonbandgerät', 'Typenhebelschreibmaschine', 'Röhrenfernsehgerät', 'Schwarzweißfernsehgerät', 'Schnittmodell', 'Uhrwerk', 'Taschenuhrwerk', 'Mikroskop', 'Plattenkamera', 'Autoscheinwerfer', 'Reglerschalter', 'Produktverpackung']; // not the generic 'Modell' (railway dioramas and the like)
const tmw = log => kulturpool(`dataProvider:=[Technisches Museum Wien] && dcType:=[${quoted(tmwTypes)}]`,
  doc => kulturpoolItem(doc, { prefix: 'tmw', source: 'tmw', sourceName: 'Technisches Museum Wien (via Kulturpool)', domain: 'product_design', extraTags: ['technology', 'product design'] }), log, 'Technisches Museum Wien products');

/* ---------- Wikidata (CC0; images from Wikimedia Commons) ---------- */
const wikidataPatterns = [
  ...[['Q20437094', 'installation artwork'], ['Q550484', 'video installation'], ['Q115452528', 'interactive artwork'], ['Q2633362', 'sound installation'], ['Q1823448', 'light installation'], ['Q22812944', 'Internet artwork'], ['Q29857932', 'kinetic sculpture'], ['Q29885984', 'light sculpture']].map(([q, tag]) => ({ where: `?item wdt:P31 wd:${q} .`, tag, domain: 'interaction_design' })),
  ...[['Q378604', 'new media art'], ['Q2394336', 'interactive art'], ['Q1569950', 'internet art'], ['Q466521', 'kinetic art'], ['Q1421557', 'light art']].map(([q, tag]) => ({ where: `?item wdt:P136 wd:${q} .`, tag, domain: 'interaction_design' })),
  { where: '?item wdt:P31 wd:Q10929058 .', tag: 'product model', domain: 'product_design' },
  { where: '?item wdt:P31 wd:Q104927923 .', tag: 'furniture model', domain: 'product_design' },
  { where: '?item wdt:P195 wd:Q1129820 .', tag: 'Cooper Hewitt collection', domain: 'product_design' },
  { where: '?item wdt:P195 wd:Q700747 .', tag: 'Vitra Design Museum collection', domain: 'product_design' },
];
async function wikidata(log) {
  const items = new Map();
  for (const pattern of wikidataPatterns) {
    const query = `SELECT ?item (GROUP_CONCAT(DISTINCT ?l; separator="\\u001f") AS ?labels) (GROUP_CONCAT(DISTINCT ?creatorLabel; separator="|") AS ?creators) (SAMPLE(?inception) AS ?date)
      (GROUP_CONCAT(DISTINCT ?materialLabel; separator="|") AS ?materials) (GROUP_CONCAT(DISTINCT ?collectionLabel; separator="|") AS ?collections) (SAMPLE(?image) AS ?img) (SAMPLE(?description) AS ?desc) WHERE {
      ${pattern.where} FILTER NOT EXISTS { ?item wdt:P31 wd:Q192425 }
      ?item rdfs:label ?label . FILTER(LANG(?label) IN ("en","de","fr","nl","es","it","ja","zh")) BIND(CONCAT(LANG(?label), ":", STR(?label)) AS ?l)
      OPTIONAL { ?item wdt:P170|wdt:P287|wdt:P176 ?creator . ?creator rdfs:label ?creatorLabel . FILTER(LANG(?creatorLabel) = "en") }
      OPTIONAL { ?item wdt:P571 ?inception }
      OPTIONAL { ?item wdt:P186 ?material . ?material rdfs:label ?materialLabel . FILTER(LANG(?materialLabel) = "en") }
      OPTIONAL { ?item wdt:P195 ?collection . ?collection rdfs:label ?collectionLabel . FILTER(LANG(?collectionLabel) = "en") }
      OPTIONAL { ?item wdt:P18 ?image }
      OPTIONAL { ?item schema:description ?description . FILTER(LANG(?description) = "en") }
    } GROUP BY ?item`;
    const data = await getJson('https://query.wikidata.org/sparql?' + new URLSearchParams({ query, format: 'json' }), { headers: { accept: 'application/sparql-results+json' } }, { tries: 3, wait: 10000 });
    let added = 0;
    for (const row of data.results.bindings) {
      const q = row.item.value.split('/').pop();
      const existing = items.get(q);
      if (existing) { existing.tags = unique([...existing.tags, pattern.tag]); continue; }
      const labels = new Map(row.labels.value.split('\u001f').map(entry => { const at = entry.indexOf(':'); return [entry.slice(0, at), entry.slice(at + 1)]; }));
      const title = labels.get('en') || [...labels.values()][0];
      if (!title) continue;
      const file = row.img?.value ? decodeURIComponent(row.img.value.split('/Special:FilePath/').pop()) : '';
      items.set(q, {
        id: `wikidata-${q}`, title, aliases: unique([...labels.values()].filter(label => label !== title)).slice(0, 8),
        artist: unique(row.creators.value.split('|')).join(', '), date: row.date?.value ? row.date.value.slice(0, 4).replace(/^-?0+/, '') : '',
        medium: unique(row.materials.value.split('|')).join(', '), dimensions: '', description: clean(row.desc?.value),
        source: 'wikidata', sourceName: 'Wikidata', url: `https://www.wikidata.org/wiki/${q}`, apiUrl: `https://www.wikidata.org/wiki/Special:EntityData/${q}.json`, wikidata: `https://www.wikidata.org/wiki/${q}`,
        image: file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640` : '',
        license: file ? 'CC0 metadata (Wikidata); image from Wikimedia Commons under its own free licence' : 'CC0 metadata (Wikidata)',
        tags: unique([pattern.tag, ...row.collections.value.split('|')]), domains: [pattern.domain],
        sourceClassification: pattern.tag, sourceDepartment: unique(row.collections.value.split('|')).join(', '), retrievedAt: now,
      });
      added++;
    }
    log(`wikidata ${pattern.tag}: ${data.results.bindings.length} rows, ${added} new`);
    await pause(1500);
  }
  return [...items.values()];
}

/* ---------- Design Museum Gent (API v2; CC BY 4.0 metadata) ---------- */
async function designmuseumgent(log) {
  const items = [];
  let url = 'https://data.designmuseumgent.be/v2/id/objects?page=1&itemsPerPage=100&fullRecord=true', pages = 0;
  while (url) {
    const data = await getJson(url, { headers: { accept: 'application/ld+json' } });
    for (const object of data['hydra:member'] || []) { const item = gentItem(object); if (item) items.push(item); }
    if (!pages++) log(`designmuseumgent: ${data['hydra:totalItems']} objects`);
    url = data['hydra:view']?.['hydra:next'] || '';
    await pause(250);
  }
  return items;
}
const label = node => clean(node?.['rdfs:label']);
// "1803/1821" → "1803–1821"; "1934~/1956~" (approximate) → "c. 1934–1956"; "1922/1922" → "1922".
export function gentDate(span) {
  const match = /^(\d{3,4})(~?)(?:\/(\d{3,4})(~?))?$/.exec(span || '');
  if (!match) return clean(span);
  const [, from, roughFrom, to, roughTo] = match;
  return `${roughFrom || roughTo ? 'c. ' : ''}${!to || to === from ? from : `${from}–${to}`}`;
}
export function gentItem(object) {
  const names = list(object['crm:P1_is_identified_by']);
  const number = label(names.find(name => /objectnummer/.test(name['crm:P2_has_type']?.['@id'] || '')));
  if (!number) return null;
  const english = label(names.find(name => name['@type'] === 'crm:E41_Appellation' && /ENG$/.test(name['crm:P72_has_language']?.['@id'] || '')));
  const dutch = label(object);
  const productions = list(object['crm:P108i_was_produced_by']);
  const makers = unique(productions.map(p => label(p['crm:P14_carried_out_by'])).filter(name => !/^onbekend$/i.test(name)));
  const span = productions.map(p => label(p['crm:P4_has_time-span'])).find(Boolean) || '';
  const types = unique(list(object['crm:P2_has_type']).map(label));
  const materials = unique(list(object['crm:P45_consists_of']).map(label));
  const graphic = types.some(type => /affiche|grafi|drukwerk|tekening|ontwerptekening|poster/i.test(type));
  return {
    id: `dmg-${number.replace(/[^A-Za-z0-9._-]+/g, '_')}`, title: english || dutch, aliases: english && dutch && dutch !== english ? [dutch] : [],
    artist: makers.join(', '), date: gentDate(span), medium: materials.join(', '), dimensions: '',
    description: clean(list(object['crm:P67i_is_referred_to_by'])[0]?.['rdfs:label']),
    source: 'designmuseumgent', sourceName: 'Design Museum Gent', url: https(object['@id']), apiUrl: https(object['@id']), image: '',
    license: 'CC BY 4.0 metadata, Design Museum Gent; image rights per IIIF manifest, not linked',
    tags: unique([...types, 'Design Museum Gent']), domains: [graphic ? 'graphic_design' : 'product_design'],
    sourceClassification: types.join(', '), sourceDepartment: unique(list(object['crm:P106i_forms_part_of']).map(label)).join(', '), retrievedAt: now,
  };
}

/* ---------- Japan Media Arts Database (open data; free reuse) ---------- */
const madbGenres = { 'インタラクティブアート': 'interactive art', 'メディアインスタレーション': 'media installation', 'インスタレーション': 'installation', '映像インスタレーション': 'video installation', 'サウンドインスタレーション': 'sound installation', 'インタラクティブインスタレーション': 'interactive installation', 'インタラクティブ映像インスタレーション': 'interactive video installation', 'メディアパフォーマンス': 'media performance', 'ガジェット': 'gadget', '遊具': 'play equipment', 'プロダクト': 'product', '空間表現': 'spatial work', 'ネットアート': 'net art', 'ロボット': 'robot', 'バイオアート': 'bio art', 'ハイブリッドアート': 'hybrid art', 'アトラクション': 'attraction', 'デバイス': 'device' };
// "第24回メディア芸術祭アート部門優秀賞" → "24th Japan Media Arts Festival, Art Division, Excellence Award" (and 2020).
const festivalWords = [['アート部門', 'Art Division'], ['エンターテインメント部門', 'Entertainment Division'], ['アニメーション部門', 'Animation Division'], ['マンガ部門', 'Manga Division'], ['大賞', 'Grand Prize'], ['優秀賞', 'Excellence Award'], ['新人賞', 'New Face Award'], ['審査委員会推薦作品', 'Jury Selection'], ['奨励賞', 'Encouragement Prize'], ['功労賞', 'Achievement Award']];
export function festival(version) {
  const match = /第(\d+)回(?:文化庁)?メディア芸術祭(.*)/.exec(version || '');
  if (!match) return null;
  const n = Number(match[1]), ordinal = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
  const rest = festivalWords.reduce((text, [ja]) => text.replace(ja, `|${ja}|`), match[2]).split('|').map(part => festivalWords.find(([ja]) => ja === part)?.[1] || '').filter(Boolean);
  return { year: String(1996 + n), name: [`${n}${ordinal} Japan Media Arts Festival`, ...rest].join(', ') };
}
async function madb(log) {
  const release = await getJson('https://api.github.com/repos/mediaarts-db/dataset/releases/latest', { headers: { accept: 'application/vnd.github+json' } });
  const asset = release.assets.find(item => item.name === 'metadata401_json.zip');
  if (!asset) throw new Error('metadata401_json.zip is missing from the latest release');
  const folder = await mkdtemp(path.join(os.tmpdir(), 'trace-madb-'));
  try {
    const zip = path.join(folder, 'metadata401.zip');
    await writeFile(zip, Buffer.from(await (await request(asset.browser_download_url, { headers: { accept: '*/*' } })).arrayBuffer()));
    const graph = JSON.parse(execFileSync('unzip', ['-p', zip], { maxBuffer: 200 * 1024 * 1024 }).toString('utf8'))['@graph'];
    log(`madb release ${release.tag_name}: ${graph.length} exhibition and performance records`);
    const text = value => list(value).map(v => typeof v === 'object' ? v['@value'] || '' : v).join(' ');
    const english = value => list(value).find(v => typeof v === 'object' && v['@language'] === 'en')?.['@value'];
    const japanese = value => list(value).find(v => typeof v === 'string');
    return graph.flatMap(record => {
      const genres = text(record['ma:additionalGenre']).split(/[、,/／]\s*|\s+/).map(clean).filter(Boolean);
      const known = genres.map(genre => madbGenres[genre]).filter(Boolean);
      const name = text(record['schema:name']) || record['rdfs:label'] || '';
      if (!known.length && !/インスタレーション|installation/i.test(name)) return [];
      const product = genres.some(genre => /ガジェット|プロダクト|遊具|デバイス/.test(genre));
      const award = festival(text(record['schema:version']));
      const title = clean(english(record['schema:name']) || japanese(record['schema:name']) || record['rdfs:label']);
      const original = clean(japanese(record['schema:name']) || record['rdfs:label']);
      return [{
        id: `madb-${record['schema:identifier']}`, title, aliases: original && original !== title ? [original] : [],
        artist: unique(list(record['schema:creator']).map(v => typeof v === 'object' ? v['@value'] : v)).join(', '),
        date: clean(record['schema:startDate'] || record['schema:datePublished'] || award?.year || '').slice(0, 10), medium: unique(known.length ? known : genres).join(', '), dimensions: '',
        description: clean(text(record['schema:description']).replace(/^出典：.*$/, '')),
        source: 'madb', sourceName: 'Japan Media Arts Database', url: https(text(record['schema:url'])) || https(record['@id']), apiUrl: https(record['@id']), image: '',
        license: 'Japan Media Arts Database open data (free reuse; selected and reformatted by Trace)',
        tags: unique([...known, ...genres, award?.name || '', clean(text(record['schema:version'])), 'media art']).slice(0, 20), domains: [product ? 'product_design' : 'interaction_design'],
        sourceClassification: unique(known.length ? known : genres).join(', '), sourceDepartment: award?.name || clean(text(record['schema:version']) || text(record['ma:seriesName'])), retrievedAt: now,
      }];
    });
  } finally { await rm(folder, { recursive: true, force: true }); }
}

/* ---------- Whitney Museum of American Art (GitHub; CC0) ---------- */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map(values => Object.fromEntries(head.map((key, index) => [key, values[index] ?? ''])));
}
const whitneyClasses = /^(Installations?|Video|Film|Sound( Works?)?|Digital Art|Multimedia|Mixed media installation|Performance|Media)$/i;
async function whitney(log) {
  const rows = parseCsv(await (await request('https://raw.githubusercontent.com/whitneymuseum/open-access/main/artworks.csv', { headers: { accept: 'text/csv' } })).text());
  const kept = rows.filter(row => whitneyClasses.test(clean(row.classification)));
  const counts = kept.reduce((all, row) => ({ ...all, [row.classification]: (all[row.classification] || 0) + 1 }), {});
  log(`whitney: ${rows.length} works, ${kept.length} kept ${JSON.stringify(counts)}`);
  return kept.map(row => ({
    id: `whitney-${row.id}`, title: clean(row.title) || 'Untitled', artist: clean(row.artists), date: clean(row.display_date), medium: clean(row.medium), dimensions: clean(row.dimensions),
    description: '', source: 'whitney', sourceName: 'Whitney Museum of American Art', url: `https://whitney.org/collection/works/${row.id}`, apiUrl: '', image: '',
    wikidata: row.wikidata_id ? `https://www.wikidata.org/wiki/${row.wikidata_id}` : '',
    license: 'CC0 metadata (Whitney Museum of American Art); images not included',
    tags: unique([row.classification, 'time-based media']), domains: ['interaction_design'], sourceClassification: clean(row.classification), sourceDepartment: '', retrievedAt: now,
  }));
}

/* ---------- Rhizome ArtBase (Wikibase SPARQL; CC BY-NC 4.0 metadata) ---------- */
async function rhizome(log) {
  const query = `PREFIX rt: <https://artbase.rhizome.org/prop/direct/> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX schema: <http://schema.org/>
    SELECT ?work (SAMPLE(?label) AS ?title) (SAMPLE(?desc) AS ?about) (SAMPLE(?inception) AS ?date) (GROUP_CONCAT(DISTINCT ?tech; separator="|") AS ?made) WHERE {
      ?work rt:P3 <https://artbase.rhizome.org/entity/Q5> . ?work rdfs:label ?label . FILTER(LANG(?label) = "en")
      OPTIONAL { ?work schema:description ?desc . FILTER(LANG(?desc) = "en") } OPTIONAL { ?work rt:P26 ?inception }
      OPTIONAL { ?work rt:P81 ?material . ?material rdfs:label ?tech . FILTER(LANG(?tech) = "en") }
    } GROUP BY ?work`;
  const data = await getJson('https://query.artbase.rhizome.org/sparql?' + new URLSearchParams({ query }), { headers: { accept: 'application/sparql-results+json' } });
  log(`rhizome: ${data.results.bindings.length} artworks`);
  return data.results.bindings.map(row => {
    const q = row.work.value.split('/').pop(), about = clean(row.about?.value), made = unique((row.made?.value || '').split('|'));
    return {
      id: `rhizome-${q}`, title: clean(row.title.value), artist: about.replace(/^artwork by\s+/i, ''), date: (row.date?.value || '').slice(0, 4), medium: made.join(', '), dimensions: '',
      description: '', source: 'rhizome', sourceName: 'Rhizome ArtBase', url: `https://artbase.rhizome.org/wiki/${q}`, apiUrl: '', image: '',
      license: 'CC BY-NC 4.0 metadata, Rhizome ArtBase (credit Rhizome; non-commercial use)',
      tags: unique(['net art', 'digital art', ...made]).slice(0, 20), domains: ['interaction_design'], sourceClassification: 'net art', sourceDepartment: 'Rhizome ArtBase', retrievedAt: now,
    };
  });
}

/* ---------- run ---------- */
export const sources = { cooperhewitt, ars_electronica, mak, tmw, wikidata, designmuseumgent, madb, whitney, rhizome };

async function main() {
  const chosen = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(sources);
  const unknown = chosen.filter(name => !sources[name]);
  if (unknown.length) { console.error(`Unknown source: ${unknown.join(', ')}. Choose from ${Object.keys(sources).join(', ')}.`); process.exitCode = 1; return; }

  const previous = JSON.parse(await readFile(PACK, 'utf8').catch(() => '[]'));
  const report = JSON.parse(await readFile(REPORT, 'utf8').catch(() => '{"sources":{}}'));
  const results = await Promise.all(chosen.map(async name => {
    const log = message => console.log(`[${name}] ${message}`);
    const started = Date.now();
    try {
      const items = (await sources[name](log)).filter(item => item.title && item.url);
      if (!items.length) throw new Error('the source returned no usable records');
      log(`done: ${items.length} records in ${Math.round((Date.now() - started) / 1000)} s`);
      return { name, items };
    } catch (error) {
      log(`FAILED: ${error.message}`);
      return { name, error: error.message };
    }
  }));
  // A source that failed keeps its earlier records; one that succeeded replaces them.
  const refreshed = new Set(results.filter(result => result.items).map(result => result.name));
  const byId = new Map(previous.filter(item => !refreshed.has(item.source)).map(item => [item.id, item]));
  for (const result of results) for (const item of result.items || []) byId.set(item.id, item);
  const items = [...byId.values()];
  await writeFile(PACK, JSON.stringify(items));
  for (const result of results) report.sources[result.name] = result.items ? { records: result.items.length, images: result.items.filter(item => item.image).length, retrievedAt: now } : { ...report.sources[result.name], lastError: result.error, failedAt: now };
  report.finishedAt = new Date().toISOString();
  report.total = items.length;
  await writeFile(REPORT, JSON.stringify(report, null, 2));
  console.log(`Wrote ${items.length} records to ${path.relative(root, PACK)}.`);
  if (results.some(result => result.error)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
