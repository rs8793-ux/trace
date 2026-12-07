/** Trace's reproducible, bounded CC0 museum import. Run: node scripts/data/import-collections.mjs --limit 100 */
import { readFile,writeFile,mkdir,copyFile,stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.join(root,'data');
const pictures=path.join(out,'catalog-images');
await mkdir(pictures,{recursive:true});
const n=process.argv.indexOf('--limit');const limit=n>=0?Number(process.argv[n+1]):100;
if(!Number.isInteger(limit)||limit<22||limit>300)throw new Error('--limit must be between 22 and 300.');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const headers={'User-Agent':'Trace/1.0 (personal educational archive)','Accept':'application/json'};
const existing=JSON.parse(await readFile(path.join(root,'lib/catalog-seed.json'),'utf8'));
const byId=new Map();
const failures=[];
let sharp;try{sharp=(await import('sharp')).default;}catch{}
const artistAliases=[[/van gogh/i,['梵高','凡高']],[/monet/i,['莫奈']],[/cézanne|cezanne/i,['塞尚']],[/degas/i,['德加']],[/pissarro/i,['毕沙罗']],[/manet/i,['马奈']],[/rembrandt/i,['伦勃朗']],[/vermeer/i,['维米尔']],[/hokusai/i,['葛饰北斋','北斋']],[/hiroshige/i,['歌川广重','广重']],[/rodin/i,['罗丹']],[/homer/i,['温斯洛·霍默']],[/sargent/i,['萨金特']],[/william morris/i,['威廉·莫里斯']],[/tiffany/i,['蒂芙尼']]];
function aliases(a){const words=artistAliases.flatMap(([r,v])=>r.test(a.artist)?v:[]);if(/\boil\b/i.test(a.medium))words.push('油画','油彩');if(/woodblock|woodcut/i.test(a.medium))words.push('木版画','版画');if(/bronze/i.test(a.medium))words.push('青铜');if(/porcelain/i.test(a.medium))words.push('瓷器');if(/sculpture/i.test(a.tags.join(' ')))words.push('雕塑');return [...new Set(words)];}
function domains(a){const s=[a.medium,...a.tags].join(' ');if(/sculpture|statue|bust|bronze|marble|carving/i.test(s))return ['sculpture'];if(/furniture|chair|vase|ceramic|porcelain|bowl|cup|glass|lamp|earthenware|stoneware/i.test(s))return ['product_design'];if(/print|poster|woodblock|woodcut|lithograph|etching/i.test(s))return ['graphic_design'];return ['painting'];}
async function get(url){const r=await fetch(url,{headers,signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);return r.json();}
function met(a,old={}){if(!a.isPublicDomain||!a.primaryImageSmall)return null;return {id:`met-${a.objectID}`,title:a.title,titleZh:old.titleZh||'',artist:a.artistDisplayName||'',date:a.objectDate||'',medium:a.medium||'',dimensions:a.dimensions||'',source:'met',sourceName:'大都会艺术博物馆',url:a.objectURL||`https://www.metmuseum.org/art/collection/search/${a.objectID}`,apiUrl:`https://collectionapi.metmuseum.org/public/collection/v1/objects/${a.objectID}`,image:a.primaryImageSmall,license:'CC0',tags:[...new Set([a.classification,a.objectName,...(a.tags||[]).map(t=>t.term)].filter(Boolean))].slice(0,16),wikidata:a.objectWikidata_URL||'',retrievedAt:new Date().toISOString(),publicDomain:true,licenseVerifiedField:'isPublicDomain=true'};}
function cleveland(a,old={}){if(a.share_license_status!=='CC0'||!a.images?.web?.url)return null;return {id:`cleveland-${a.id}`,title:a.title,titleZh:old.titleZh||'',artist:(a.creators||[]).map(c=>c.description).join(', '),date:a.creation_date||'',medium:a.technique||'',dimensions:a.measurements||'',source:'cleveland',sourceName:'克利夫兰艺术博物馆',url:a.url,apiUrl:`https://openaccess-api.clevelandart.org/api/artworks/${a.id}`,image:a.images.web.url,license:'CC0',tags:[a.type,...(a.culture||[])].filter(Boolean).slice(0,16),wikidata:'',retrievedAt:new Date().toISOString(),publicDomain:true,licenseVerifiedField:'share_license_status=CC0'};}
async function save(){const data=[...byId.values()];await writeFile(path.join(out,'catalog.json.tmp'),JSON.stringify(data,null,2));await (await import('node:fs/promises')).rename(path.join(out,'catalog.json.tmp'),path.join(out,'catalog.json'));}
async function add(a){if(!a||byId.has(a.id)||byId.size>=limit)return;const dest=path.join(pictures,`${a.id}.jpg`);try{let ready=false;try{ready=(await stat(dest)).size>1000;}catch{}
 if(!ready){const old=path.join(root,'public/art',`${a.id}.jpg`);try{await copyFile(old,dest);ready=true;}catch{}}
 if(!ready){const r=await fetch(a.image,{headers:{'User-Agent':headers['User-Agent']},signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error(`image HTTP ${r.status}`);const b=Buffer.from(await r.arrayBuffer());if(b.length<1000)throw new Error('image too small');await writeFile(dest,sharp?await sharp(b).resize({width:900,height:900,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer():b);await delay(450);}
 a.localImage=`/api/catalog-image/${a.id}`;a.localImagePath=`data/catalog-images/${a.id}.jpg`;a.aliases=aliases(a);a.domains=domains(a);byId.set(a.id,a);await save();console.log(`IMPORTED ${byId.size}/${limit} ${a.id} ${a.title}`);
 }catch(e){failures.push({id:a.id,error:e.message});console.warn(`SKIP ${a.id}: ${e.message}`);}}
// Existing curated seeds are rechecked against the source's explicit open-access field.
for(const old of existing){try{const d=await get(old.apiUrl);await add(old.source==='met'?met(d,old):cleveland(d.data?.[0]||d.data||d,old));}catch(e){failures.push({id:old.id,error:e.message});console.warn('SOURCE',old.id,e.message);}await delay(120);}
console.log(`INITIAL LIBRARY READY: ${byId.size} source-verified local images`);
const artists=['Claude Monet','Rembrandt','Katsushika Hokusai','Utagawa Hiroshige','Winslow Homer','John Singer Sargent','Auguste Rodin','Edgar Degas','Paul Cézanne','Camille Pissarro','Edouard Manet','Vincent van Gogh'];
for(const artist of artists){if(byId.size>=limit)break;try{const s=await get('https://collectionapi.metmuseum.org/public/collection/v1.1/search?'+new URLSearchParams({q:artist,hasImages:'true',artistOrCulture:'true',limit:'12'}));let added=0;for(const id of s.objectIDs||[]){if(byId.size>=limit||added>=7)break;if(byId.has(`met-${id}`))continue;try{const a=met(await get(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`));if(a){await add(a);added++;}}catch(e){failures.push({id:`met-${id}`,error:e.message});}await delay(120);}}catch(e){console.warn('SEARCH',artist,e.message);}}
const topics=['Monet','sculpture','ceramic','vase','furniture','woodblock','poster'];
for(const topic of topics){if(byId.size>=limit)break;try{const d=await get('https://openaccess-api.clevelandart.org/api/artworks/?'+new URLSearchParams({q:topic,limit:'12',cc0:'1',has_image:'1'}));for(const raw of d.data||[]){if(byId.size>=limit)break;await add(cleveland(raw));}}catch(e){console.warn('SEARCH',topic,e.message);}await delay(300);}
await writeFile(path.join(out,'terms.json'),await readFile(path.join(root,'lib/terms-seed.json')));
await writeFile(path.join(out,'catalog-import-report.json'),JSON.stringify({finishedAt:new Date().toISOString(),count:byId.size,images:byId.size,bySource:[...byId.values()].reduce((p,a)=>(p[a.source]=(p[a.source]||0)+1,p),{}),failures},null,2));
console.log(`DONE ${byId.size} source-verified CC0 records and local images`);
