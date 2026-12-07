import {test} from "node:test";
import assert from "node:assert/strict";
import {makeReport,addSupplement,matchesRecord,relatedRecords,defaultProfile,recordSchema,artworkSchema,getLearningDomain,learningGuidance,uiText,englishGeneratedRecord} from "../lib/domain.ts";
import seed from "../lib/catalog-seed.json" with {type:"json"};
const artwork=artworkSchema.parse(seed[0]);
const base=()=>makeReport({artwork:null,assets:[],title:"现场装置",exhibition:"试验展",note:"观众走近后有投影变化",profile:{...defaultProfile,major:"交互与新媒体"}});
test("未识别的作品不生成虚构的作者或已核实结论",()=>{const r=base();assert.equal(r.artwork,null);assert.equal(r.sections.some(s=>s.evidence==="verified"),false);assert.ok(recordSchema.safeParse(r).success);});
test("馆藏报告保留原始材料和直接出处",()=>{const r=makeReport({artwork,assets:[],title:"",exhibition:"",note:"",profile:defaultProfile});assert.equal(r.sections[0].evidence,"verified");assert.equal(r.sections[0].sourceUrl,seed[0].url);assert.ok(r.sections[0].body.includes(seed[0].medium));assert.equal(r.sections.filter(s=>s.evidence==="verified").length,1);});
test("补充 Kinect 只追加用户证据并更新标签",()=>{const before=base();const r=addSupplement(before,"讲解员说用的是 Kinect");assert.deepEqual(r.sections.slice(0,before.sections.length),before.sections);assert.equal(r.sections.at(-1)?.evidence,"user_provided");assert.ok(r.tags.includes("深度摄像头"));assert.equal(r.notes.length,1);});
test("媒介冲突保留双方，不把用户说法升级为已核实",()=>{const r=makeReport({artwork,assets:[],title:"",exhibition:"",note:"",profile:defaultProfile});const updated=addSupplement(r,"讲解员说材料是丙烯");assert.equal(updated.sections[0].body,r.sections[0].body);assert.equal(updated.sections.at(-1)!.title,"Your note differs from the collection record");assert.equal(updated.sections.at(-1)!.evidence,"user_provided");});
test("描述式查找能找到深度摄像头，不把其他装置混进来",()=>{const k=addSupplement(base(),"用的是 Kinect");const t=addSupplement(base(),"只用 TouchDesigner 生成投影");assert.ok(matchesRecord(k,"我看过的用深度摄像头的装置"));assert.equal(matchesRecord(t,"我看过的用深度摄像头的装置"),false);assert.equal(matchesRecord(k,"不存在的术语"),false);});
test("关联来自共有标签并排除自身",()=>{const a=base();const b=addSupplement(base(),"构图很有意思");assert.deepEqual(relatedRecords(a,[a,b]).map(x=>x.id),[b.id]);});
test("拒绝越界坐标及可执行来源地址",()=>{const a=base();assert.equal(recordSchema.safeParse({...a,annotations:[{id:crypto.randomUUID(),assetId:"catalog",x:2,y:.5,note:"测试",evidence:"observed"}]}).success,false);assert.equal(recordSchema.safeParse({...a,sections:[{...a.sections[0],sourceUrl:"javascript:alert(1)"}]}).success,false);});

const interactionStudent = {...defaultProfile,major:"交互与新媒体"};
test("交互学生看已知油画时，学习方向由作品决定",()=>{
 const painting={...artwork,domains:["painting"],sourceClassification:"Paintings",medium:"Oil on canvas"};
 const before=structuredClone(interactionStudent);
 assert.equal(getLearningDomain(painting,interactionStudent),"painting");
 const report=makeReport({artwork:painting,assets:[],title:"",exhibition:"",note:"",profile:interactionStudent});
 assert.equal(report.sections.find(section=>section.id==="learning")?.title,"Start with the image and materials");
 assert.equal(report.questions[0].question,"Can you confirm the medium from the wall label?");
 assert.ok(!report.sections.find(section=>section.id==="exercise")!.body.includes("input"));
 assert.deepEqual(learningGuidance[getLearningDomain(painting,interactionStudent)].focusOptions,["Technique & materials","Composition & color","Practice ideas"]);
 assert.ok(!learningGuidance[getLearningDomain(painting,interactionStudent)].roomQuestion.includes("respond"));
 assert.deepEqual(interactionStudent,before);
});
test("绘画学生看已知交互作品时，仍使用交互观察与练习",()=>{
 const installation={...artwork,domains:["interaction_design"],sourceClassification:"Interactive installation",medium:"Depth camera and projection"};
 assert.equal(getLearningDomain(installation,{...defaultProfile,major:"油画与西方绘画"}),"interaction_design");
 assert.deepEqual(learningGuidance[getLearningDomain(installation,defaultProfile)].focusOptions,["How it works","Tools & software","Rebuild exercise"]);
});
test("缺少领域时，馆藏分类、媒介与标签仍优先于学生专业",()=>{
 const unknown={...artwork,domains:undefined,sourceClassification:undefined,medium:"",tags:[]};
 assert.equal(getLearningDomain({...unknown,sourceClassification:"Sculpture"},interactionStudent),"sculpture");
 assert.equal(getLearningDomain({...unknown,medium:"Oil on canvas"},interactionStudent),"painting");
 assert.equal(getLearningDomain({...unknown,tags:["poster","typography"]},interactionStudent),"graphic_design");
 assert.equal(getLearningDomain({...unknown,domains:["product_design"]},interactionStudent),"product_design");
});
test("作品领域未知时才回退学生专业",()=>{
 assert.equal(getLearningDomain(null,interactionStudent),"interaction_design");
 assert.equal(getLearningDomain(undefined,{...defaultProfile,major:"油画与西方绘画"}),"painting");
 assert.equal(getLearningDomain({...artwork,domains:[],sourceClassification:"",medium:"",tags:[]},interactionStudent),"interaction_design");
 assert.equal(getLearningDomain(null,defaultProfile),"general");
});


test("English display translates generated copy while preserving field evidence and user input",()=>{
 const userBody="主要色块是我想练习的部分";
 const ocrBody="麦田与柏树\n作者：梵高";
 const customAnswer="较亮的区域是我自己写下的答案";
 const original=recordSchema.parse({...base(),title:artwork.titleZh,artwork,
  sections:[
   {id:"summary",title:"先抓住这几个画面线索",body:"蓝绿色约占取样像素的 29%。 局部亮度较高，可以继续观察视觉焦点。",evidence:"observed",sourceUrl:"",reason:"对实际上传图像可见特征的摘要，详细依据在下方。"},
   {id:"field-note",title:"现场笔记",body:userBody,evidence:"user_provided",sourceUrl:"",reason:"保留你的原话，尚未由外部来源核实。"},
   {id:"ocr",title:"读到的展签与画面文字",body:ocrBody,evidence:"observed",sourceUrl:"",reason:"本地 OCR 原始识读结果，可能存在错字；可以在下方纠正。"},
  ],
  annotations:[
   {id:crypto.randomUUID(),assetId:"catalog",x:.3,y:.4,label:"主要色块",short:"蓝绿色约占取样像素的 29%。",note:"取样中，蓝绿色约占 29%。这是照片的颜色统计，现场光线与拍摄白平衡可能影响结果。",evidence:"observed"},
   {id:crypto.randomUUID(),assetId:"catalog",x:.6,y:.7,label:"主要色块",note:userBody,evidence:"user_provided"},
  ],
  questions:[{id:"identity",question:`这组照片对应《${artwork.titleZh}》吗？`,options:["是这件作品","暂时不确定"],answer:customAnswer}],
  notes:[{id:crypto.randomUUID(),text:userBody,createdAt:new Date().toISOString()}],
  analysis:{engine:"local",status:"matched",ocrText:ocrBody,warnings:["本地图像检索分数用于排序，不是经过校准的识别概率。"]},
 });
 const before=structuredClone(original);
 const english=englishGeneratedRecord(original);
 assert.equal(uiText("整体"),"Whole work");
 assert.equal(english.title,"Wheat Field with Cypresses");
 assert.equal(english.sections[0].title,"Start with these visual clues");
 assert.equal(english.sections[0].body,"Blue-green, about 29% of the sample. A lighter area to examine as a possible visual focus.");
 assert.equal(english.questions[0].question,'Do these photos show “Wheat Field with Cypresses”?');
 assert.deepEqual(english.questions[0].options,["Yes, this work","Not sure yet"]);
 assert.equal(english.annotations[0].label,"Main color");
 assert.equal(english.annotations[0].short,"Blue-green, about 29% of the sample.");
 assert.match(english.annotations[0].note,/Lighting and camera white balance/);
 assert.equal(english.sections[1].body,userBody);
 assert.equal(english.sections[2].body,ocrBody);
 assert.equal(english.analysis?.ocrText,ocrBody);
 assert.equal(english.questions[0].answer,customAnswer);
 assert.deepEqual(english.annotations[1],original.annotations[1]);
 assert.deepEqual(english.notes,original.notes);
 assert.deepEqual(original,before);
});
