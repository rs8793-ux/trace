import { owner, json, fail, HttpError } from "@/lib/server";
import { cachedCatalog, searchMuseum, cacheArtworks, seed } from "@/lib/catalog";
export async function GET(req:Request) {try{
  await owner(); const u=new URL(req.url); const q=(u.searchParams.get("q")||"").trim().slice(0,120); const mode=u.searchParams.get("mode")||"local";
  const local=await cachedCatalog(q); if(mode!=="live"||!q) return json({items:local,mode:"snapshot",warnings:[]});
  const requested=u.searchParams.get("source")||"all"; if(!["all","met","aic","cleveland"].includes(requested))throw new HttpError(400,"未知的数据源。");
  const selected=requested==="all"?["met","aic","cleveland"]:[requested];
  const results=await Promise.allSettled(selected.map(s=>searchMuseum(s,q)));
  const warnings=results.flatMap((r,i)=>r.status==="rejected"?[{source:selected[i],error:r.reason instanceof Error?r.reason.message:"暂时不可用"}]:[]);
  const fetched=results.flatMap(r=>r.status==="fulfilled"?r.value:[]).map(a=>{const saved=seed.find(s=>s.id===a.id);return saved?{...a,titleZh:saved.titleZh,localImage:saved.localImage}:a;}); await cacheArtworks(fetched);
  return json({items:[...new Map([...local,...fetched].map(a=>[a.id,a])).values()],mode:"live",warnings});
}catch(e){return fail(e);}}
