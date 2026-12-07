import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ROOT, DATA, db, artwork, searchArtworks, getAsset, createRecord, saveRecord, CATALOG_IMAGES } from './store.mjs';
import { makeReport, defaultProfile, extractTags, displayTitle, recordSchema, getLearningDomain, learningGuidance, englishGeneratedRecord } from '../lib/domain.ts';
import { correctLocalReport, attachKnowledge } from './grounding.mjs';
import { groundWithVision } from './vision.mjs';
import { activeProvider } from './model.mjs';

const normalize = value => String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const similarityNote = '本地图像检索分数用于排序，不是经过校准的识别概率。';
export const analyzeInput = z.object({ requestId:z.string().uuid().optional(), assets:z.array(z.object({id:z.string().uuid()}).passthrough()).max(8), note:z.string().max(10000).optional(), focus:z.union([z.array(z.string().max(100)).max(8),z.string().max(500)]).optional(), artworkId:z.string().max(100).nullable().optional() });
const jobs = new Map();
// Match wall-label text to collection records. The title must appear; the artist and year
// on the label decide between works that share a title. Scores >= .83 count as matched.
export function textCandidates(text, search = searchArtworks) {
  const lines=text.split(/\n/).map(x=>x.trim()).filter(x=>x.length>=4).slice(0,30); const whole=normalize(text);
  if(!whole)return [];
  const labelYears=new Set(String(text).match(/\b(1[2-9]\d\d|20[0-2]\d)\b/g)||[]);
  const found=new Map();
  for(const line of lines.slice(0,12))for(const a of search(line,{limit:15})) {
    if(found.has(a.id))continue;
    const title=normalize(a.title),zh=normalize(a.titleZh);
    const longTitle=title.length>=12&&whole.includes(title), shortTitle=title.length>=4&&title.length<12&&whole.includes(title), zhTitle=zh.length>=4&&whole.includes(zh);
    if(!longTitle&&!shortTitle&&!zhTitle)continue;
    const artistFull=normalize(a.artist);
    const artistTokens=String(a.artist||'').split(/[^\p{L}]+/u).map(normalize).filter(t=>t.length>=4);
    const artistSeen=!!artistFull&&(whole.includes(artistFull)||artistTokens.some(t=>whole.includes(t)));
    const yearSeen=(String(a.date||'').match(/\b(1[2-9]\d\d|20[0-2]\d)\b/g)||[]).some(y=>labelYears.has(y));
    // A short title ("Untitled", "Composition") alone says almost nothing.
    if(shortTitle&&!zhTitle&&!longTitle&&!artistSeen&&!yearSeen)continue;
    let score=zhTitle?.82:longTitle?.8:.6;
    if(artistSeen)score+=.1; if(yearSeen)score+=.06;
    found.set(a.id,{artwork:a,score:Math.min(.97,Math.round(score*100)/100),method:'ocr_title',artistSeen,yearSeen});
  }
  const ranked=[...found.values()].sort((a,b)=>b.score-a.score).slice(0,5);
  // Two works fit the label equally well: ask, don't guess.
  if(ranked.length>1&&ranked[0].score-ranked[1].score<.02){ranked[0]={...ranked[0],score:Math.min(ranked[0].score,.8),ambiguous:true};ranked[1]={...ranked[1],score:Math.min(ranked[1].score,.8),ambiguous:true};}
  return ranked;
}
export async function analyzeAsset(asset) {
  if(asset.type.startsWith('audio/'))return {engine:'stored-audio',ocr:[],matches:[],match:null,visual:{annotations:[]},warnings:['录音已保存，本地版本没有自动语音转写。']};
  const stamp=fs.existsSync(path.join(DATA,'catalog.json'))?fs.statSync(path.join(DATA,'catalog.json')).mtimeMs:0;
  if(asset.analysis){try{const cached=JSON.parse(asset.analysis);if(cached.catalogStamp===stamp&&cached.engineVersion===2&&cached.projectRoot===ROOT)return cached.result;}catch{}}
  const engine=await import('../recognition/engine.mjs');
  const result=await engine.analyzeMedia(asset.path,{ocr:true});
  db.prepare('UPDATE assets SET analysis=? WHERE id=?').run(JSON.stringify({catalogStamp:stamp,engineVersion:2,projectRoot:ROOT,result}),asset.id);
  return result;
}
function detectedRole(asset,result){if(asset.type.startsWith('audio/'))return '录音';if(asset.type.startsWith('video/'))return '视频';const lines=result.ocr||[];const text=lines.map(t=>t.text||'').join(' ');const visualMatch=result.match&&/sift|orb|feature|hash/i.test(result.match.method||'');if(!visualMatch&&text.length>35&&lines.length>=3&&/oil on|canvas|museum|作品|作者|材质|年代|布面|艺术家|\bcm\b/i.test(text))return '展签';return '整体';}
function asAsset(a,result){const out={id:a.id,name:a.name,type:a.type,role:detectedRole(a,result),classificationStatus:'detected'};const p=result.image?.previewPath;if(p&&path.resolve(p).startsWith(ROOT+path.sep)&&fs.existsSync(p)){const derived=path.join(DATA,'derived');fs.mkdirSync(derived,{recursive:true});fs.copyFileSync(p,path.join(derived,`${a.id}.jpg`));out.previewUrl=`/api/preview/${a.id}`;}return out;}
function localReport(group,input,profile){
  const a=group.artwork;const assets=group.media.map(m=>m.asset);
  const primary=group.referenceResult?{asset:{id:'catalog',type:'image/jpeg'},result:group.referenceResult}:group.media.find(m=>['整体','局部','速写','视频'].includes(m.asset.role))||group.media[0];
  // Move the overview ahead of labels while preserving each file's identity.
  if(primary){assets.sort((x,y)=>(x.id===primary.asset.id?-1:y.id===primary.asset.id?1:0));}
  const r=makeReport({artwork:a,assets,title:'',exhibition:'',note:input.note||'',profile});
  const allText=group.media.flatMap(m=>(m.result.ocr||[]).map(o=>o.text||'')).join('\n').slice(0,30000);
  const matched=!!a;const score=group.score||0;
  r.analysis={engine:'local-opencv-rapidocr',status:matched?(score>=.83?'matched':'needs_confirmation'):'unidentified',identityConfidence:score,matchingMethod:group.method||'no_catalog_match',...(a?{matchedArtworkId:a.id}:{}),ocrText:allText,warnings:[...new Set(group.media.flatMap(m=>m.result.warnings||[])),similarityNote,...(!matched?['未在当前图库中确认身份；不会补写作者或年代。']:[])].slice(0,30),referenceImage:!!group.referenceResult,capabilities:['local_image_matching','chinese_english_ocr','local_database_search','local_knowledge_retrieval']};
  if(a){r.sections=r.sections.map(s=>s.id==='catalog'?{...s,reason:group.method==='user_selected_catalog'?'依据你选择的馆藏条目整理。':`自动关联到本地馆藏记录。${similarityNote}馆藏字段有出处，上传作品身份仍可在下方确认。`}:s);}
  else r.sections=r.sections.map(s=>s.id==='identity'?{...s,body:'已分析上传资料，但尚未在 Trace 当前图库中确认作品身份。你可以补拍展签，或直接在下方写下作品名、作者与现场说明。',reason:'本地识别没有可靠匹配；未知作品保留未知。'}:s);
  r.annotations=[];
  if(allText)r.sections.push({id:'ocr',title:'读到的展签与画面文字',body:allText.slice(0,12000),evidence:'observed',sourceUrl:'',reason:'本地 OCR 原始识读结果，可能存在错字；可以在下方纠正。'});
  r.tags=[...new Set([...r.tags,...extractTags((a?.medium||'')+' '+allText)])].slice(0,40);
  r.questions=[{id:'identity',question:a?`这组照片对应《${displayTitle(a)}》吗？`:'能补充作品名称、作者或一张展签照片吗？',options:a?['是这件作品','不是，重新确认','暂时不确定']:['补拍展签','我来输入信息','暂时不知道'],answer:''},{id:'focus',question:'接下来想重点了解哪一层？',options:a?learningGuidance[getLearningDomain(a,profile)].focusOptions.slice():['Technique & materials','Sensors & interaction','Color & typography','I’ll describe it'],answer:''}];
  return recordSchema.parse(correctLocalReport(englishGeneratedRecord(r)));
}
async function perform(input,profile,existing=null){
  const started=Date.now();const media=[]; const errors=[];
  for(const ref of input.assets){const file=getAsset(ref.id);if(!file)throw Object.assign(new Error('Uploaded file not found. Please upload it again.'),{status:400});try{const result=await analyzeAsset(file);media.push({file,result,asset:asAsset(file,result)});}catch(e){errors.push(`${file.name}：${e.message}`);media.push({file,result:{engine:'failed',ocr:[],matches:[],match:null,visual:{annotations:[]},warnings:[e.message]},asset:{id:file.id,name:file.name,type:file.type,role:file.type.startsWith('video/')?'视频':'整体',classificationStatus:'pending'}});}}
  console.log(`[trace timing] local recognition and OCR: ${Date.now()-started} ms for ${input.assets.length} file(s)`);
  if(!input.assets.length&&!input.note?.trim()&&!input.artworkId)throw Object.assign(new Error('Upload a photo or describe the work first.'),{status:400});
  if(input.assets.length&&errors.length===input.assets.length)throw Object.assign(new Error('The recognition engine could not process these files: '+errors.join('; ')),{status:422});
  const selected=input.artworkId?artwork(input.artworkId):null;
  const groups=new Map();const unidentified=[];
  for(const m of media){const visualMatch=m.result.match;const ocrText=(m.result.ocr||[]).map(o=>o.text).join('\n');const byText=textCandidates(ocrText);let a=selected|| (visualMatch?artwork(visualMatch.id):null) || byText[0]?.artwork;
    let score=selected?1:visualMatch?.similarity||byText[0]?.score||0;
    // The picture and the label point at different works: keep it for the student to confirm.
    if(!selected&&visualMatch&&byText[0]&&byText[0].score>=.83&&byText[0].artwork.id!==visualMatch.id)score=Math.min(score,.8);const method=selected?'user_selected_catalog':visualMatch?.method||byText[0]?.method||'unknown';
    if(a){let g=groups.get(a.id);if(!g){g={artwork:a,score,method,media:[]};groups.set(a.id,g);}g.media.push(m);if(score>g.score){g.score=score;g.method=method;}}
    else unidentified.push(m);
  }
  if(!groups.size){groups.set('unknown',{artwork:selected,score:selected?1:0,method:selected?'user_selected_catalog':'no_catalog_match',media:unidentified});}
  else groups.values().next().value.media.push(...unidentified);
  const made=[];for(const group of groups.values()){if(group.artwork&&group.media.length&&group.media.every(m=>!['整体','局部','速写','视频'].includes(m.asset.role))){const candidate=['.jpg','.jpeg','.png','.webp'].map(ext=>path.join(CATALOG_IMAGES,group.artwork.id+ext)).find(p=>fs.existsSync(p));if(candidate){const {analyzeMedia}=await import('../recognition/engine.mjs');group.referenceResult=await analyzeMedia(candidate,{ocr:false});}}let r=localReport(group,input,profile);if(existing){r.notes=existing.notes;}if(cloudConfigured()){try{r=await enrichWithCloud(r,group.media,profile,input.note||'');}catch(e){r.analysis.semanticStatus='failed';r.analysis.warnings.push('Visual understanding failed. Local collection matching and OCR are retained: '+e.message);}}made.push(r);}
  db.exec('BEGIN');try{for(const [i,r] of made.entries()){if(existing&&i===0){r.id=existing.id;r.createdAt=existing.createdAt;r.version=existing.version;r.exhibition=existing.exhibition;r.favorite=existing.favorite;r.notes=existing.notes;r.sections=[...r.sections.filter(s=>!s.id.startsWith('note-')),...existing.sections.filter(s=>s.id.startsWith('note-')||s.id.startsWith('update-')||s.id==='followup')];r.questions=r.questions.map(q=>({...q,answer:q.id==='identity'&&existing.artwork?.id!==r.artwork?.id?'':existing.questions.find(old=>old.id===q.id)?.answer||''}));r.knowledge=attachKnowledge(r).knowledge;saveRecord(r);}else{r.knowledge=attachKnowledge(r).knowledge;createRecord(r);}}const result={record:made[0],records:made};if(input.requestId)db.prepare('INSERT INTO analysis_requests(id,status,result,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,result=excluded.result,updated_at=excluded.updated_at').run(input.requestId,'done',JSON.stringify(result),new Date().toISOString());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
}
export async function analyze(input,profile=defaultProfile){
  input=analyzeInput.parse(input);if(input.focus){profile={...profile,focus:Array.isArray(input.focus)?input.focus:[input.focus]};}
  if(input.requestId){const old=db.prepare('SELECT result FROM analysis_requests WHERE id=? AND status=\'done\'').get(input.requestId);if(old?.result){const previous=JSON.parse(old.result);return {...previous,record:correctLocalReport(previous.record),records:previous.records.map(correctLocalReport)};}if(jobs.has(input.requestId))return jobs.get(input.requestId);}
  const promise=perform(input,profile);if(input.requestId)jobs.set(input.requestId,promise);
  try{return await promise;}finally{if(input.requestId)jobs.delete(input.requestId);}
}
// The student types what the label says; Trace finds the collection record itself.
// Returns matched (link it), choose (a few close records to confirm) or none.
export function matchByName({title='',artist='',year=''}={}, search=searchArtworks){
  title=String(title).trim().slice(0,300);artist=String(artist).trim().slice(0,300);year=String(year).trim().slice(0,20);
  if(!title&&!artist)return {status:'none',candidates:[]};
  const ranked=textCandidates([title,artist,year].filter(Boolean).join('\n'),search);
  if(ranked[0]&&ranked[0].score>=.83&&!ranked[0].ambiguous)return {status:'matched',candidates:[ranked[0]].map(c=>({artwork:c.artwork,score:c.score}))};
  if(ranked.length)return {status:'choose',candidates:ranked.slice(0,3).map(c=>({artwork:c.artwork,score:c.score}))};
  // Nothing contained the full title: offer close records only when the artist or most title words agree.
  const typed=normalize(title), words=String(title).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>2);
  const artistTokens=String(artist).split(/[^\p{L}]+/u).map(normalize).filter(t=>t.length>=4);
  const close=[];const seen=new Set();
  for(const a of search([title,artist].filter(Boolean).join(' '),{limit:12})){
    if(seen.has(a.id))continue;seen.add(a.id);
    const t=String(a.title||'').toLowerCase(), artistSeen=artistTokens.some(tok=>normalize(a.artist).includes(tok));
    const overlap=words.length?words.filter(w=>t.includes(w)).length/words.length:0;
    if((artistSeen&&overlap>=.5)||(overlap>=.8&&typed.length>=6))close.push({artwork:a,score:Math.round((.5+overlap*.3+(artistSeen?.1:0))*100)/100});
  }
  close.sort((a,b)=>b.score-a.score);
  return close.length?{status:'choose',candidates:close.slice(0,3)}:{status:'none',candidates:[]};
}
export async function reanalyzeRecord(record,profile=defaultProfile){return perform({assets:record.assets,note:'',focus:profile.focus},profile,record);}
export function cloudConfigured(){return activeProvider()!==null;}
export async function enrichWithCloud(record,media,profile,supplement=''){return groundWithVision(record,media,profile,supplement);}
