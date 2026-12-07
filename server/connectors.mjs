/** Bounded online collection searches. Images remain on museum hosts. */
import {db, normalizeArtwork, upsertArtwork, searchArtworks} from './store.mjs';
const LIMIT = 6;
const HOSTS = new Set(['collectionapi.metmuseum.org','openaccess-api.clevelandart.org','data.rijksmuseum.nl','id.rijksmuseum.nl','api.vam.ac.uk']);
const DOMAINS = new Set(['painting','sculpture','graphic_design','product_design','interaction_design']);
const NAMES = {met:'The Metropolitan Museum of Art',cleveland:'Cleveland Museum of Art',rijksmuseum:'Rijksmuseum',va:'Victoria and Albert Museum',moma:'MoMA',cooperhewitt:'Cooper Hewitt',aic:'Art Institute of Chicago'};
const headers = {'User-Agent':'Trace/1.0 personal educational archive','Accept':'application/json'};
const array = value => Array.isArray(value) ? value : value ? [value] : [];
const text = value => typeof value === 'string' ? value : '';
const https = value => typeof value === 'string' && /^https:\/\//.test(value) ? value : '';
const unique = values => [...new Set(values.filter(Boolean))];
function domainsOf(a) {
  // Classify the object, rather than a chair or person merely depicted in its title.
  const classification=String(a.sourceClassification||'');
  const groups=[
    ['interaction_design',/interactive|interaction|software|electronic|sensor|installation|video|sound art|digital art/i],
    ['sculpture',/sculpture|statue|bust|figurine/i],
    ['product_design',/furniture|chair|stool|vase|ceramic|porcelain|bowl|cup|glass|lamp|earthenware|stoneware|industrial|product|textile|jewellery|jewelry/i],
    ['graphic_design',/print|poster|woodblock|woodcut|lithograph|etching|typography|graphic|photograph|drawing|book|illustration/i],
    ['painting',/painting|schilderij|gouache|watercolou?r/i],
  ];
  const direct=groups.filter(([,pattern])=>pattern.test(classification)).map(([domain])=>domain);
  if(direct.length)return unique(direct);
  const fallback=[a.medium,...(a.tags||[])].join(' ');
  const domains=groups.filter(([,pattern])=>pattern.test(fallback)).map(([domain])=>domain);
  if(/\boil\b|canvas|tempera/i.test(fallback))domains.push('painting');
  return unique(domains);
}
function normalized(raw) { const a=normalizeArtwork(raw);a.domains=domainsOf({...a,sourceClassification:raw.sourceClassification});return a; }
function warning(source,error){return {source,error:String(error instanceof Error?error.message:error).slice(0,350)};}
async function getJson(input,signal) {
  let url=new URL(input);
  for(let redirects=0;redirects<=3;redirects++){
    if(url.protocol!=='https:'||!HOSTS.has(url.hostname)||url.port||url.username||url.password)throw new Error('The source returned an unauthorized API URL.');
    const response=await fetch(url,{headers,signal,redirect:'manual'});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get('location');if(!location)throw new Error('The source redirect has no destination.');url=new URL(location,url);continue;
    }
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const body=await response.text();if(body.length>8*1024*1024)throw new Error('The source response exceeds the search size limit.');
    try{return JSON.parse(body);}catch{throw new Error('The source did not return valid JSON.');}
  }
  throw new Error('The source redirected too many times.');
}
async function met(query,signal) {
  const search=await getJson('https://collectionapi.metmuseum.org/public/collection/v1.1/search?'+new URLSearchParams({q:query,hasImages:'true',limit:String(LIMIT)}),signal);
  const ids=array(search.objectIDs).filter(x=>Number.isSafeInteger(x)&&x>0).slice(0,LIMIT);
  const records=await Promise.allSettled(ids.map(id=>getJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`,signal)));
  const items=records.flatMap(r=>{
    if(r.status!=='fulfilled'||!r.value.objectID||!r.value.title)return [];
    const a=r.value,open=a.isPublicDomain===true;
    return [normalized({id:`met-${a.objectID}`,title:a.title,artist:a.artistDisplayName||'',date:a.objectDate||'',medium:a.medium||'',dimensions:a.dimensions||'',source:'met',sourceName:NAMES.met,url:a.objectURL||`https://www.metmuseum.org/art/collection/search/${a.objectID}`,apiUrl:`https://collectionapi.metmuseum.org/public/collection/v1/objects/${a.objectID}`,image:open?https(a.primaryImageSmall):'',license:open?'CC0 metadata and public-domain image':'CC0 metadata only; image excluded',tags:unique([a.classification,a.objectName,...array(a.tags).map(t=>t.term)]).slice(0,20),wikidata:a.objectWikidata_URL||'',sourceClassification:a.classification||'',sourceDepartment:a.department||'',retrievedAt:new Date().toISOString()})];
  });
  const failed=records.filter(r=>r.status==='rejected').length;
  return {items,warnings:failed?[warning('met',`${failed} record details could not be read. Other results have been kept.`)]:[]};
}
async function cleveland(query,signal) {
  const result=await getJson('https://openaccess-api.clevelandart.org/api/artworks/?'+new URLSearchParams({q:query,limit:String(LIMIT),cc0:'1',has_image:'1'}),signal);
  return {items:array(result.data).filter(a=>a.id&&a.title).map(a=>normalized({id:`cleveland-${a.id}`,title:a.title,titleZh:/[\u4e00-\u9fff]/.test(a.title_in_original_language||'')?a.title_in_original_language:'',artist:array(a.creators).map(c=>c.description||c.name).filter(Boolean).join(', '),date:a.creation_date||'',medium:a.technique||'',dimensions:typeof a.measurements==='string'?a.measurements:'',source:'cleveland',sourceName:NAMES.cleveland,url:a.url||`https://www.clevelandart.org/art/${a.accession_number}`,apiUrl:`https://openaccess-api.clevelandart.org/api/artworks/${a.id}`,image:a.share_license_status==='CC0'?https(a.images?.web?.url):'',license:a.share_license_status==='CC0'?'CC0 metadata and image':'CC0 metadata only; image excluded',tags:unique([a.type,...array(a.culture)]).slice(0,20),sourceClassification:a.type||'',sourceDepartment:a.department||'',retrievedAt:new Date().toISOString()})),warnings:[]};
}
function notation(v){if(typeof v==='string')return v;const values=array(v?.notation);const item=values.find(n=>n?.['@language']==='en')||values[0];return typeof item==='string'?item:item?.['@value']||text(v?._label);}
function rijksArtwork(d) {
  const title=array(d.identified_by).find(x=>x.type==='Name'&&array(x.language).some(l=>l.id?.endsWith('300388277')))?.content||array(d.identified_by).find(x=>x.type==='Name')?.content||'';
  if(!title||typeof d.id!=='string')return null;
  const id=new URL(d.id).pathname.split('/').filter(Boolean).pop();if(!/^\d+$/.test(id||''))return null;
  const creator=unique(array(d.produced_by?.part).flatMap(p=>array(p.carried_out_by)).map(notation)).join(', ');
  const digital=array(d.subject_of).flatMap(x=>array(x.digitally_carried_by));
  const open=digital.find(x=>x.format!=='text/html'&&array(x.referred_to_by).some(v=>v.content?.includes('creativecommons.org/publicdomain/')));
  const page=digital.find(x=>x.format==='text/html')?.access_point?.[0]?.id||d.id;
  const classifications=array(d.classified_as).map(notation).filter(Boolean);
  return normalized({id:`rijks-${id}`,title,artist:creator,date:d.produced_by?.timespan?.identified_by?.find(x=>x.type==='Name')?.content||'',medium:array(d.made_of).map(notation).filter(Boolean).join(', '),dimensions:array(d.dimension).filter(x=>x.value).map(x=>`${notation(x.classified_as?.[0])}: ${x.value} ${x.unit?.id?.endsWith('300379098')?'cm':''}`).join('; '),source:'rijksmuseum',sourceName:NAMES.rijksmuseum,url:https(page),apiUrl:`https://data.rijksmuseum.nl/${id}?_profile=la-framed`,image:https(open?.access_point?.[0]?.id),license:open?'Public Domain Mark 1.0 (image); Rijksmuseum open metadata':'Rijksmuseum open metadata; image excluded',tags:classifications,sourceClassification:classifications.join(', '),retrievedAt:new Date().toISOString()});
}
async function rijksmuseum(query,signal) {
  // Rijksmuseum has field searches, not a q parameter; union creator and title matches.
  const pages=await Promise.allSettled(['creator','title'].map(field=>getJson('https://data.rijksmuseum.nl/search/collection?'+new URLSearchParams({[field]:query,imageAvailable:'true'}),signal)));
  let ids=unique(pages.flatMap(r=>r.status==='fulfilled'?array(r.value.orderedItems).map(x=>x.id):[]));
  if(!ids.length&&pages.some(r=>r.status==='fulfilled')){
    const d=await getJson('https://data.rijksmuseum.nl/search/collection?'+new URLSearchParams({description:query,imageAvailable:'true'}),signal);ids=array(d.orderedItems).map(x=>x.id);
  }
  if(!ids.length&&pages.every(r=>r.status==='rejected'))throw pages[0].reason;
  const selected=ids.flatMap(value=>{try{const url=new URL(value);const id=url.pathname.split('/').filter(Boolean).pop();return url.hostname==='id.rijksmuseum.nl'&&/^\d+$/.test(id||'')?[id]:[];}catch{return [];}}).slice(0,LIMIT);
  const records=await Promise.allSettled(selected.map(id=>getJson(`https://data.rijksmuseum.nl/${id}?_profile=la-framed`,signal)));
  const items=records.flatMap(r=>r.status==='fulfilled'?[rijksArtwork(r.value)].filter(Boolean):[]);
  const failures=pages.filter(r=>r.status==='rejected').length+records.filter(r=>r.status==='rejected').length;
  return {items,warnings:failures?[warning('rijksmuseum',`${failures} requests could not be completed. Other results have been kept.`)]:[]};
}
async function va(query,signal) {
  const result=await getJson('https://api.vam.ac.uk/v2/objects/search?'+new URLSearchParams({q:query,page_size:String(LIMIT)}),signal);
  const fetchedAt=new Date().toISOString(),expiresAt=new Date(Date.now()+28*86400000).toISOString();
  return {items:array(result.records).slice(0,LIMIT).filter(a=>a.systemNumber).map(a=>normalized({id:`va-${a.systemNumber}`,title:a._primaryTitle||a.objectType||'Untitled',artist:a._primaryMaker?.name||'',date:a._primaryDate||'',medium:'',dimensions:'',source:'va',sourceName:NAMES.va,url:`https://collections.vam.ac.uk/item/${encodeURIComponent(a.systemNumber)}/`,apiUrl:`https://api.vam.ac.uk/v2/object/${encodeURIComponent(a.systemNumber)}`,image:https(a._images?._primary_thumbnail),license:'V&A API terms; 28-day cache; source-hosted images only',tags:array(a.objectType),sourceClassification:a.objectType||'',retrievedAt:fetchedAt,expiresAt})),warnings:[]};
}
const implementations={met,cleveland,rijksmuseum,va};
function cachedVa(query,domain){
  return db.prepare('SELECT data FROM remote_cache WHERE source=? AND expires_at>? ORDER BY expires_at DESC LIMIT 500').all('va',new Date().toISOString()).map(r=>JSON.parse(r.data)).filter(a=>(!domain||a.domains?.includes(domain))&&[a.title,a.artist,...(a.tags||[])].join(' ').toLowerCase().includes(query.toLowerCase())).slice(0,LIMIT);
}
function store(a){
  if(a.source!=='va')return upsertArtwork(a);
  // V&A's records never enter the permanent artwork/FTS tables or local image directory.
  db.prepare('INSERT INTO remote_cache(id,source,data,expires_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,data=excluded.data,expires_at=excluded.expires_at').run(a.id,'va',JSON.stringify(a),a.expiresAt);
  return a;
}
export async function searchOnline(query,{source='all',domain=''}={}) {
  const q=String(query??'').trim().slice(0,160),selected=String(source||'all').slice(0,80);
  if(!q)return {items:[],warnings:[warning(selected,'Enter a work, artist or material keyword.')],mode:'live',total:0};
  if(domain&&!DOMAINS.has(domain))return {items:[],warnings:[warning(selected,'Unknown discipline filter.')],mode:'live',total:0};
  if(selected!=='all'&&!Object.hasOwn(implementations,selected)){
    const items=searchArtworks(q,{source:selected,domain,limit:LIMIT});
    return {items,warnings:[warning(selected,`Online search is not enabled for ${NAMES[selected]||selected}. Showing existing local records only.`)],mode:'live',total:items.length};
  }
  const sources=selected==='all'?Object.keys(implementations):[selected];
  const results=await Promise.all(sources.map(async id=>{
    try{
      const result=await implementations[id](q,AbortSignal.timeout(18000));
      const items=result.items.filter(a=>!domain||a.domains.includes(domain)).slice(0,LIMIT),warnings=[...result.warnings];
      const saved=items.map(a=>{try{return store(a);}catch(error){warnings.push(warning(id,`Online records were read, but local caching failed: ${error.message}`));return a;}});
      return {items:saved,warnings};
    }catch(error){return {items:id==='va'?cachedVa(q,domain):searchArtworks(q,{source:id,domain,limit:LIMIT}),warnings:[warning(id,`${NAMES[id]} online search failed: ${error.message}. Existing local records remain available.`)]};}
  }));
  db.prepare('DELETE FROM remote_cache WHERE expires_at<=?').run(new Date().toISOString());
  const items=[...new Map(results.flatMap(r=>r.items).map(a=>[a.id,a])).values()];
  return {items,warnings:results.flatMap(r=>r.warnings),mode:'live',total:items.length};
}
