import {owner,json,fail,fetchJson,HttpError} from "@/lib/server";
export async function GET(req:Request) {try {
  await owner();const u=new URL(req.url);const q=(u.searchParams.get("q")||"").trim().slice(0,100);const source=u.searchParams.get("source")||"wikidata";if(!q)return json({items:[]});
  if(source==="wikidata") {const d=await fetchJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({action:"wbsearchentities",search:q,language:/[\u4e00-\u9fa5]/.test(q)?"zh":"en",uselang:/[\u4e00-\u9fa5]/.test(q)?"zh":"en",format:"json",limit:"6"})}`);return json({items:(d.search||[]).map((x:any)=>({id:x.id,label:x.label,description:x.description||"",url:`https://www.wikidata.org/wiki/${x.id}`,source:"Wikidata"}))});}
  if(source!=="getty")throw new HttpError(400,"未知的术语来源。");
  const query=`PREFIX skos: <http://www.w3.org/2004/02/skos/core#> SELECT ?id ?label WHERE { ?id skos:prefLabel ?label . FILTER(STRSTARTS(STR(?id), "http://vocab.getty.edu/aat/")) FILTER(CONTAINS(LCASE(STR(?label)), ${JSON.stringify(q.toLowerCase())})) FILTER(lang(?label) = "en") } LIMIT 24`;
  const d=await fetchJson(`https://vocab.getty.edu/sparql.json?${new URLSearchParams({query})}`);return json({items:(d.results?.bindings||[]).map((x:any)=>({id:x.id.value.split("/").pop(),label:x.label.value,description:"Getty Art & Architecture Thesaurus · ODC-By 1.0",url:x.id.value.replace(/^http:/,"https:").replace("/aat/","/page/aat/"),source:"Getty AAT"}))});
}catch(e){return fail(e);}}
