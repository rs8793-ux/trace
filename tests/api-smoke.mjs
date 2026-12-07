import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const data=path.join(project,'work',`api-test-${Date.now()}`);await fs.mkdir(data,{recursive:true});
for(const name of ['catalog.json','terms.json','source-registry.json','knowledge-seed.json'])await fs.copyFile(path.join(project,'data',name),path.join(data,name));
await fs.mkdir(path.join(data,'catalog-images'),{recursive:true});await fs.copyFile(path.join(project,'data/catalog-images/met-436535.jpg'),path.join(data,'catalog-images/met-436535.jpg'));
const root='http://127.0.0.1:5184';
let log='';const child=spawn(process.execPath,['server/index.mjs','--port','5184'],{cwd:project,env:{...process.env,TRACE_DATA_DIR:data,OPENAI_API_KEY:'',OPENAI_MODEL:''},stdio:['ignore','pipe','pipe']});child.stdout.on('data',x=>{log+=x;});child.stderr.on('data',x=>{log+=x;});
const passed=[];
async function json(route,method='GET',value,headers={}){const response=await fetch(root+route,{method,headers:{...(value?{'Content-Type':'application/json'}:{}),...headers},body:value?JSON.stringify(value):undefined});const result=await response.json();return {response,result};}
async function upload(name){const bytes=await fs.readFile(path.join(project,'recognition','fixtures',name));const form=new FormData();form.append('file',new File([bytes],name,{type:name.endsWith('mp4')?'video/mp4':name.endsWith('heic')?'image/heic':name.endsWith('png')?'image/png':'image/jpeg'}));const response=await fetch(root+'/api/files',{method:'POST',body:form});assert.equal(response.status,201);return response.json();}
async function check(name,fn){await fn();passed.push(name);console.log('PASS',name);}
try{
 for(let i=0;i<100;i++){try{if((await fetch(root+'/api/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));if(i===99)throw new Error('Server failed: '+log);}
 await check('local database and all-source search',async()=>{const {result}=await json('/api/database');assert.equal(result.artworks,100);assert.equal(result.terms,26);const found=await json('/api/catalog?domain=all&limit=3');assert.equal(found.result.items.length,3);assert.equal(found.result.total,100);const painting=await json('/api/catalog?domain=painting');assert.ok(painting.result.items.length>0);assert.ok(painting.result.total<100);});
 const profile={major:'油画与西方绘画',stage:'本科',goals:['学技法'],focus:['构图与色彩'],depth:'精简'};
 await check('student profile persists',async()=>{assert.equal((await json('/api/state','PUT',profile)).response.status,200);assert.equal((await json('/api/state')).result.profile.major,profile.major);});
 const image=await upload('resized.jpg');let record;const requestId=crypto.randomUUID();
 await check('real upload -> collection match -> explicit analysis limits -> SQLite',async()=>{assert.equal(image.classificationStatus,'pending');const a=await json('/api/analyze','POST',{requestId,assets:[image],focus:['构图与色彩']});assert.equal(a.response.status,201,JSON.stringify(a.result));record=a.result.record;assert.equal(record.artwork.id,'met-436535');assert.equal(record.analysis.status,'matched');assert.equal(record.annotations.length,0,'Local pixel statistics must not become artwork annotations');assert.equal(record.analysis.semanticStatus,'not_configured');const collection=record.sections.find(section=>section.id==='catalog');assert.equal(collection.evidence,'verified');assert.equal(collection.sourceUrl,record.artwork.url);assert.ok(collection.body.includes(record.artwork.medium));assert.ok(record.sections.some(section=>section.id==='analysis-status'));assert.equal((await json('/api/state')).result.records[0].id,record.id);});
 await check('analysis retries are idempotent',async()=>{const again=await json('/api/analyze','POST',{requestId,assets:[image]});assert.equal(again.result.record.id,record.id);assert.equal((await json('/api/state')).result.records.length,1);});
 const original=structuredClone(record);
 await check('question answer and text supplement update the same record',async()=>{let a=await json(`/api/records/${record.id}/supplement`,'POST',{questionId:'focus',answer:'构图与色彩',text:'我想重点研究构图与色彩'});assert.equal(a.response.status,200,JSON.stringify(a.result));record=a.result.record;assert.equal(record.questions.find(q=>q.id==='focus').answer,'构图与色彩');assert.ok(record.sections.some(s=>s.id==='followup'));a=await json(`/api/records/${record.id}/supplement`,'POST',{text:'讲解员说用了 Kinect'});record=a.result.record;assert.ok(record.tags.includes('深度摄像头'));assert.equal(record.sections.find(s=>s.id==='catalog').body,original.sections.find(s=>s.id==='catalog').body);assert.equal(record.sections.findLast(s=>s.id.startsWith('note-')).evidence,'user_provided');});
 await check('stale writes and invalid coordinates are rejected',async()=>{assert.equal((await json(`/api/records/${record.id}`,'PUT',original)).response.status,409);const invalid={...record,annotations:[{id:crypto.randomUUID(),assetId:image.id,x:5,y:0.5,note:'Coordinate validation check',evidence:'user_provided'}]};assert.equal((await json(`/api/records/${record.id}`,'PUT',invalid)).response.status,400);});
 await check('new label image reanalyzes without losing notes',async()=>{const label=await upload('museum-label.png');const a=await json(`/api/records/${record.id}/supplement`,'POST',{text:'补充展签',assets:[label]});assert.equal(a.response.status,200,JSON.stringify(a.result));record=a.result.record;assert.equal(record.artwork.id,'met-436535');assert.ok(record.assets.some(a=>a.id===label.id));assert.ok(record.notes.some(n=>n.text.includes('Kinect')));assert.ok(record.analysis.ocrText.includes('Wheat Field'));});
 await check('label-only report retains its label and discloses the collection reference',async()=>{const label=await upload('museum-label.png');const a=await json('/api/analyze','POST',{assets:[label]});assert.equal(a.response.status,201,JSON.stringify(a.result));assert.equal(a.result.record.artwork.id,'met-436535');assert.equal(a.result.record.assets[0].role,'展签');assert.equal(a.result.record.analysis.referenceImage,true);assert.equal(a.result.record.annotations.length,0,'A reference image must not produce generic pixel pins');assert.equal(a.result.record.analysis.semanticStatus,'not_configured');assert.ok(a.result.record.sections.some(section=>section.id==='catalog'&&section.sourceUrl));});
 await check('video and HEIC are analyzed with generated previews',async()=>{for(const name of ['art-video.mp4','art-heic.heic']){const media=await upload(name);const a=await json('/api/analyze','POST',{assets:[media]});assert.equal(a.response.status,201,JSON.stringify(a.result));assert.equal(a.result.record.artwork.id,'met-436535');const url=a.result.record.assets[0].previewUrl;assert.ok(url);assert.equal((await fetch(root+url)).status,200);if(name.endsWith('mp4')){const range=await fetch(root+'/api/files/'+media.id,{headers:{range:'bytes=0-99'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,100);}}});
 await check('cross-site writes and fake image payloads are rejected',async()=>{assert.equal((await json('/api/state','PUT',profile,{origin:'https://unrelated.example'})).response.status,403);const data=new FormData();data.append('file',new File(['not an image'],'fake.jpg',{type:'image/jpeg'}));assert.equal((await fetch(root+'/api/files',{method:'POST',body:data})).status,400);});
 await check('valid temporary sources are locally searchable',async()=>{const sql=new DatabaseSync(path.join(data,'trace.sqlite'));const a={id:'qa-va-chair',title:'Example Chair',titleZh:'',artist:'Test Designer',date:'2026',medium:'wood',dimensions:'',source:'va',sourceName:'V&A test cache',url:'https://www.vam.ac.uk/',apiUrl:'',image:'',license:'test',tags:['chair'],domains:['product_design'],retrievedAt:new Date().toISOString(),expiresAt:'2099-01-01T00:00:00Z'};sql.prepare('INSERT INTO remote_cache(id,source,data,expires_at) VALUES(?,?,?,?)').run(a.id,'va',JSON.stringify(a),a.expiresAt);sql.close();const found=await json('/api/catalog?source=va&q=chair&domain=product_design');assert.equal(found.result.items[0].id,a.id);assert.equal(found.result.total,1);});
 await check('expired remote metadata is purged while personal notes remain',async()=>{const sql=new DatabaseSync(path.join(data,'trace.sqlite'));sql.prepare('INSERT INTO remote_cache(id,source,data,expires_at) VALUES(?,?,?,?)').run('qa-expired','va','{}','2000-01-01T00:00:00Z');sql.close();await json('/api/database');const checkDb=new DatabaseSync(path.join(data,'trace.sqlite'));assert.equal(checkDb.prepare('SELECT COUNT(*) n FROM remote_cache WHERE id=\'qa-expired\'').get().n,0);checkDb.close();const saved=(await json('/api/state')).result.records.find(r=>r.id===record.id);assert.ok(saved.notes.some(n=>n.text.includes('Kinect')));});
 await check('English reports, composition replies and identity corrections work',async()=>{
   const generated=await json('/api/analyze','POST',{assets:[image]});
   assert.equal(generated.response.status,201,JSON.stringify(generated.result));
   const english=generated.result.record;
   const noChinese=(value,context)=>assert.ok(!/\p{Script=Han}/u.test(value||''),`${context}: ${value}`);
   for(const section of english.sections){
     noChinese(section.title,'section title');
     noChinese(section.reason,'section reason');
     // OCR and user notes retain their original language rather than being rewritten.
     if(section.id!=='ocr'&&section.evidence!=='user_provided')noChinese(section.body,'generated section body');
   }
   for(const annotation of english.annotations){for(const field of ['label','short','note','reason'])noChinese(annotation[field],`annotation ${field}`);}
   for(const question of english.questions){noChinese(question.question,'question');question.options.forEach(option=>noChinese(option,'question option'));}
   const prompt='I want to practice the composition and color relationships.';
   const supplemented=await json(`/api/records/${english.id}/supplement`,'POST',{questionId:'focus',answer:'Composition & color',text:prompt});
   assert.equal(supplemented.response.status,200,JSON.stringify(supplemented.result));
   assert.equal(supplemented.result.record.id,english.id);
   assert.ok(supplemented.result.record.notes.some(note=>note.text===prompt));
   const followup=supplemented.result.record.sections.find(section=>section.id==='followup');
   assert.ok(followup,'English composition prompt produces a follow-up');
   assert.equal(followup.evidence,'inferred');
   assert.ok(/^https:\/\//.test(followup.sourceUrl),'The follow-up cites its retrieved learning source');assert.match(followup.reason,/knowledge|reference/i);assert.equal(supplemented.result.record.knowledge.scope,'reference_only');assert.ok(supplemented.result.record.knowledge.entryIds.length>0);
   noChinese(followup.title+followup.body+followup.reason,'English follow-up');
   const corrected=await json(`/api/records/${english.id}/supplement`,'POST',{questionId:'identity',answer:'No, identify it again'});
   assert.equal(corrected.response.status,200,JSON.stringify(corrected.result));
   assert.equal(corrected.result.record.artwork,null);
   assert.equal(corrected.result.record.analysis.status,'needs_confirmation');
   assert.equal(corrected.result.record.analysis.matchedArtworkId,undefined);
   assert.ok(corrected.result.record.notes.some(note=>note.text===prompt),'identity correction preserves the English note');
 });
 await check('learning knowledge is installed across five disciplines',async()=>{
   const status=await json('/api/knowledge/status');
   assert.equal(status.response.status,200,JSON.stringify(status.result));
   assert.ok(status.result.entries>=57);
   assert.deepEqual(status.result.domains.map(item=>item.domain).sort(),['painting','sculpture','graphic_design','product_design','interaction_design'].sort());
   assert.ok(status.result.sources.length>=51);
   const overview=await json('/api/database');
   assert.equal(overview.result.knowledge.entries,status.result.entries);
 });
 await check('knowledge search retrieves relevant sourced techniques, sensors and fonts',async()=>{
   for(const [query,expectedId] of [['厚涂','painting-impasto'],['Arduino analogRead','interaction-arduino-analog'],['字体识别','graphic-font-identification']]){
     const found=await json('/api/knowledge?'+new URLSearchParams({q:query,limit:'8'}));
     assert.equal(found.response.status,200,JSON.stringify(found.result));
     assert.ok(found.result.items.some(item=>item.id===expectedId),`${query}: ${JSON.stringify(found.result.items.map(item=>item.id))}`);
     const expected=found.result.items.find(item=>item.id===expectedId);
     assert.ok(/^https:\/\//.test(expected.source.url));
     assert.ok(expected.source.organization&&expected.summary&&expected.principles.length&&expected.cannotConclude.length);
     assert.ok(expected.matchedTerms.length,'The reference explains which search clues matched');
   }
 });
 await check('unknown images need actual clues before knowledge is attached',async()=>{
   const unknown={...original,id:crypto.randomUUID(),title:'Unknown scene',artwork:null,assets:[],sections:[],annotations:[],questions:[],notes:[],tags:[],knowledge:undefined,version:0,analysis:{engine:'local',status:'unidentified',semanticStatus:'not_configured',capabilities:['local_image_matching']}};
   const created=await json('/api/records','POST',unknown);
   assert.equal(created.response.status,201,JSON.stringify(created.result));
   const unresolved=await json(`/api/records/${unknown.id}/knowledge`);
   assert.equal(unresolved.response.status,200,JSON.stringify(unresolved.result));
   assert.equal(unresolved.result.status,'needs_context');
   assert.deepEqual(unresolved.result.items,[]);
   assert.equal(unresolved.result.retrieval.scope,'reference_only');
   assert.deepEqual(unresolved.result.retrieval.evidence,[],'A student profile must not become evidence about the image');
   const prompt='How can I use Arduino analogRead with a sensor?';
   const reply=await json(`/api/records/${unknown.id}/supplement`,'POST',{text:prompt});
   assert.equal(reply.response.status,200,JSON.stringify(reply.result));
   const followup=reply.result.record.sections.find(section=>section.id==='followup');
   assert.ok(followup&&/^https:\/\//.test(followup.sourceUrl));
   assert.equal(followup.evidence,'inferred','General knowledge must not verify this artwork’s hardware');
   assert.ok(reply.result.record.knowledge.entryIds.includes('interaction-arduino-analog'));
   assert.equal(reply.result.record.knowledge.scope,'reference_only');
   const saved=await json(`/api/records/${unknown.id}`);
   assert.ok(saved.result.record.notes.some(note=>note.text===prompt));
   assert.deepEqual(saved.result.record.knowledge.entryIds,reply.result.record.knowledge.entryIds);
   const references=await json(`/api/records/${unknown.id}/knowledge`);
   assert.ok(references.result.items.some(item=>item.id==='interaction-arduino-analog'));
   assert.equal(references.result.retrieval.scope,'reference_only');
   assert.ok(references.result.retrieval.evidence.some(clue=>clue.includes(prompt)));
   assert.ok(references.result.items.every(item=>item.source.url&&item.cannotConclude.length));
 });
 await fs.writeFile(path.join(project,'work/api-test-results.json'),JSON.stringify({passed:passed.length,checks:passed,testDatabase:path.relative(project,data),cloudApiTested:false},null,2));
 console.log(`All ${passed.length} API checks passed in an isolated test database.`);
}finally{child.kill('SIGTERM');await new Promise(r=>{child.once('close',r);setTimeout(r,5500)});}
