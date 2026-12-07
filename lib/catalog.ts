import seedJson from "./catalog-seed.json";
import { Artwork } from "./domain";
import { database, fetchJson } from "./server";
export const seed = seedJson as Artwork[];
const fields="id,title,artist_title,date_display,medium_display,dimensions,image_id,is_public_domain,term_titles,style_title";
export const sources = [
  {id:"met",name:"大都会艺术博物馆",kind:"馆藏与开放图像",url:"https://metmuseum.github.io/",license:"开放数据及公有领域图像 CC0",test:"https://collectionapi.metmuseum.org/public/collection/v1/objects/436535"},
  {id:"aic",name:"芝加哥艺术博物馆",kind:"馆藏与 IIIF 图像",url:"https://api.artic.edu/docs/",license:"仅展示标记为公有领域的图像；元数据 CC0",test:"https://api.artic.edu/api/v1/artworks/28560?fields=id,title"},
  {id:"cleveland",name:"克利夫兰艺术博物馆",kind:"馆藏与开放图像",url:"https://openaccess-api.clevelandart.org/",license:"仅展示馆方开放获取的图像",test:"https://openaccess-api.clevelandart.org/api/artworks/?limit=1"},
  {id:"wikidata",name:"Wikidata",kind:"作品、艺术家与技术条目",url:"https://www.wikidata.org/wiki/Help:Data_access",license:"结构化数据 CC0；条目需结合其参考来源核对",test:"https://www.wikidata.org/w/api.php?action=wbsearchentities&search=Kinect&language=en&format=json&limit=1"},
  {id:"getty",name:"Getty AAT",kind:"材料与技法词表",url:"https://www.getty.edu/research-conservation/tools-databases/vocabularies/data-services/",license:"ODC-By 1.0；保留 Getty 署名",test:"https://vocab.getty.edu/sparql.json?query=SELECT%20%3Fs%20WHERE%20%7B%3Fs%20%3Fp%20%3Fo%7D%20LIMIT%201"},
];
export async function installSeed() {
  const db=database();
  const n=await db.prepare("SELECT COUNT(*) AS n FROM catalog").first<{n:number}>();
  if(!n?.n) await db.batch(seed.map(a=>db.prepare("INSERT INTO catalog(id,data,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING").bind(a.id,JSON.stringify(a),a.retrievedAt)));
}
export async function cachedCatalog(query=""):Promise<Artwork[]> {
  await installSeed(); const all=await database().prepare("SELECT data FROM catalog ORDER BY id LIMIT 1000").all<{data:string}>();
  const q=query.toLowerCase().trim(); return all.results.map(x=>JSON.parse(x.data) as Artwork).filter(a=>!q||[a.title,a.titleZh,a.artist,a.medium,...a.tags].join(" ").toLowerCase().includes(q));
}
export async function searchMuseum(source:string,query:string):Promise<Artwork[]> {
  if(source==="met"){
    const s=await fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1.1/search?${new URLSearchParams({q:query,hasImages:"true",limit:"6"})}`);
    const results=await Promise.allSettled((s.objectIDs||[]).slice(0,6).map((id:number)=>fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`)));
    return results.flatMap(r=>r.status==="fulfilled"&&r.value.isPublicDomain?[normalizeMet(r.value)]:[]);
  }
  if(source==="aic"){
    const s=await fetchJson(`https://api.artic.edu/api/v1/artworks/search?${new URLSearchParams({q:query,limit:"6",fields,"query[term][is_public_domain]":"true"})}`);
    return (s.data||[]).filter((a:any)=>a.is_public_domain&&a.image_id).map((a:any)=>({id:`aic-${a.id}`,title:a.title,titleZh:"",artist:a.artist_title||"",date:a.date_display||"",medium:a.medium_display||"",dimensions:a.dimensions||"",source:"aic",sourceName:"芝加哥艺术博物馆",url:`https://www.artic.edu/artworks/${a.id}`,apiUrl:`https://api.artic.edu/api/v1/artworks/${a.id}`,image:`${s.config?.iiif_url||"https://www.artic.edu/iiif/2"}/${a.image_id}/full/843,/0/default.jpg`,license:"CC0（公有领域图像）",tags:(a.term_titles||[]).slice(0,10),wikidata:"",retrievedAt:new Date().toISOString()}));
  }
  if(source==="cleveland"){
    const s=await fetchJson(`https://openaccess-api.clevelandart.org/api/artworks/?${new URLSearchParams({q:query,limit:"6",has_image:"1",cc0:"1"})}`);
    return (s.data||[]).filter((a:any)=>a.share_license_status==="CC0"&&a.images?.web?.url).map((a:any)=>({id:`cleveland-${a.id}`,title:a.title,titleZh:"",artist:(a.creators||[]).map((c:any)=>c.description).join(", "),date:a.creation_date||"",medium:a.technique||"",dimensions:a.measurements||"",source:"cleveland",sourceName:"克利夫兰艺术博物馆",url:a.url,apiUrl:`https://openaccess-api.clevelandart.org/api/artworks/${a.id}`,image:a.images.web.url,license:"CC0",tags:[a.type,...(a.culture||[])].filter(Boolean).slice(0,10),wikidata:"",retrievedAt:new Date().toISOString()}));
  }
  return [];
}
function normalizeMet(a:any):Artwork {return {id:`met-${a.objectID}`,title:a.title,titleZh:"",artist:a.artistDisplayName||"",date:a.objectDate||"",medium:a.medium||"",dimensions:a.dimensions||"",source:"met",sourceName:"大都会艺术博物馆",url:a.objectURL||`https://www.metmuseum.org/art/collection/search/${a.objectID}`,apiUrl:`https://collectionapi.metmuseum.org/public/collection/v1/objects/${a.objectID}`,image:a.primaryImageSmall||"",license:"CC0",tags:[a.classification,...(a.tags||[]).map((x:any)=>x.term)].filter(Boolean).slice(0,10),wikidata:a.objectWikidata_URL||"",retrievedAt:new Date().toISOString()};}
export async function cacheArtworks(items:Artwork[]) { if(!items.length)return;const db=database();await db.batch(items.map(a=>db.prepare("INSERT INTO catalog(id,data,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at").bind(a.id,JSON.stringify(a),a.retrievedAt))); }
