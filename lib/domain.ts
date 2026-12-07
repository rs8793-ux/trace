import { z } from "zod";
import { uiText } from "./english.ts";
export { uiText, noteText } from "./english.ts";

export const Evidence = z.enum(["verified", "observed", "inferred", "user_provided"]);
export type EvidenceKind = z.infer<typeof Evidence>;
export const evidenceNames: Record<EvidenceKind, string> = { verified: "Verified", observed: "Observed", inferred: "Inferred", user_provided: "Your note" };
const text = z.string().max(30000);
const link = z.string().max(2000).refine(v => !v || /^https:\/\//.test(v), "仅接受 HTTPS 来源链接");
export const artworkSchema = z.object({
  id: z.string().max(100), title: z.string().max(2000), titleZh: z.string().max(2000).default(""),
  artist: z.string().max(6000), date: z.string().max(200), medium: z.string().max(6000), description: z.string().max(1500).optional(), dimensions: z.string().max(6000),
  source: z.string().min(1).max(80), sourceName: z.string().max(200),
  url: link, apiUrl: link, image: link, localImage: z.string().max(100).optional(),
  license: z.string().max(200), tags: z.array(z.string().max(150)).max(30), wikidata: link.default(""), aliases: z.array(z.string().max(200)).max(100).optional(), domains: z.array(z.string().max(100)).max(10).optional(), cataloged: z.string().max(100).optional(), sourceClassification: z.string().max(500).optional(), sourceDepartment: z.string().max(500).optional(), expiresAt: z.string().max(100).optional(), retrievedAt: z.string().max(100),
});
export type Artwork = z.infer<typeof artworkSchema>;
export const profileSchema = z.object({
  major: z.string().min(1).max(100), stage: z.string().max(100), goals: z.array(z.string().max(100)).max(8),
  focus: z.array(z.string().max(100)).max(8), depth: z.enum(["精简", "详细"]),
});
export type Profile = z.infer<typeof profileSchema>;
export const defaultProfile: Profile = { major: "通用学习", stage: "自学", goals: ["学技法"], focus: ["怎么做出来的"], depth: "精简" };
export const assetSchema = z.object({ id: z.string().uuid(), name: z.string().max(200), role: z.enum(["整体", "局部", "展签", "速写", "视频", "录音"]), type: z.string().max(100), previewUrl: z.string().max(200).optional(), classificationStatus: z.enum(["pending","detected","user"]).optional() });
export const sectionSchema = z.object({ id: z.string().max(100), title: z.string().max(300), body: text, evidence: Evidence, sourceUrl: link.default(""), reason: z.string().max(1000).default("") });
export type Section = z.infer<typeof sectionSchema>;
export const annotationSchema = z.object({ id: z.string().uuid(), assetId: z.string().max(100), x: z.number().min(0).max(1), y: z.number().min(0).max(1), label: z.string().max(100).optional(), short: z.string().max(300).optional(), imageIndex: z.number().int().min(0).max(7).optional(), note: z.string().min(1).max(2000), evidence: Evidence, sourceUrl: link.optional(), reason: z.string().max(2000).optional() });
// An exploded view's part list (sizes in centimetres, y up); the drawing itself comes from the image model. Hidden parts must cite a library entry.
export const partShapes = ["shell", "panel", "board", "block", "cylinder", "disc", "ring", "strip", "clip", "tube", "frame", "projector", "camera", "screen", "figure"] as const;
const vec3 = z.tuple([z.number().min(-2000).max(2000), z.number().min(-2000).max(2000), z.number().min(-2000).max(2000)]);
export const explodedPartSchema = z.object({
  id: z.string().max(60), name: z.string().min(1).max(80), role: z.string().max(240).default(""), shape: z.enum(partShapes),
  size: z.tuple([z.number().min(0.05).max(2000), z.number().min(0.05).max(2000), z.number().min(0.05).max(2000)]), position: vec3, explode: vec3.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), evidence: Evidence, libraryRef: z.object({ library: z.enum(["component", "sensor"]), id: z.string().max(80), name: z.string().max(120), sourceUrl: link }).optional(),
});
export const explodedViewSchema = z.object({
  kind: z.enum(["product", "installation", "layers"]), title: z.string().max(160), caveat: z.string().max(600).default(""),
  parts: z.array(explodedPartSchema).min(2).max(16),
});
export type ExplodedView = z.infer<typeof explodedViewSchema>;
export type ExplodedPart = z.infer<typeof explodedPartSchema>;
export const recordSchema = z.object({
  id: z.string().uuid(), title: z.string().min(1).max(2000), exhibition: z.string().max(200),
  artwork: artworkSchema.nullable(), assets: z.array(assetSchema).max(8), sections: z.array(sectionSchema).max(100),
  annotations: z.array(annotationSchema).max(100), tags: z.array(z.string().max(150)).max(40),
  questions: z.array(z.object({ id: z.string().max(100), question: z.string().max(500), options: z.array(z.string().max(2000)).max(4), answer: z.string().max(3000).default("") })).max(8),
  notes: z.array(z.object({ id: z.string().uuid(), text, createdAt: z.string().max(100) })).max(100),
  exploded: explodedViewSchema.optional(),
  knowledge: z.object({entryIds:z.array(z.string().max(100)).max(12),query:z.string().max(4000),retrievedAt:z.string().max(100),scope:z.literal("reference_only")}).optional(),
  analysis: z.object({engine:z.string().max(100),status:z.enum(["matched","needs_confirmation","unidentified","pending"]),semanticStatus:z.enum(["not_configured","grounded","failed"]).optional(),semanticDomain:z.enum(["painting","sculpture","graphic_design","product_design","interaction_design","general"]).optional(),visualConcepts:z.array(z.string().max(150)).max(20).optional(),interactionBehaviors:z.array(z.string().max(40)).max(20).optional(),visualCues:z.array(z.string().max(40)).max(20).optional(),productCues:z.array(z.string().max(40)).max(20).optional(),identityConfidence:z.number().min(0).max(1).optional(),matchingMethod:z.string().max(200).optional(),referenceImage:z.boolean().optional(),matchedArtworkId:z.string().max(100).optional(),ocrText:z.string().max(30000).optional(),warnings:z.array(z.string().max(2000)).max(30).optional(),capabilities:z.array(z.string().max(200)).max(20).optional(),candidates:z.array(z.object({id:z.string().max(100),title:z.string().max(500),score:z.number(),sourceUrl:link})).max(10).optional()}).optional(),
  createdAt: z.string().max(100), updatedAt: z.string().max(100), version: z.number().int().min(0), favorite: z.boolean(),
});
export type StudyRecord = z.infer<typeof recordSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type Annotation = z.infer<typeof annotationSchema>;
// Offered choices. Older majors (painting, craft…) stay valid for existing profiles but are no longer offered.
export const majors = ["产品与空间设计", "交互与新媒体", "平面与视觉设计", "艺术史论", "通用学习"];

export type LearningDomain = "painting" | "sculpture" | "graphic_design" | "product_design" | "interaction_design" | "general";
const subjectRules: [LearningDomain, RegExp][] = [
  ["interaction_design", /interactive|interaction|new media|sensor|kinect|touchdesigner|交互|互动|新媒体|传感|深度摄像/i],
  ["graphic_design", /graphic|poster|typograph|平面|视觉设计|版式|字体|海报|书籍设计/i],
  ["product_design", /product|industrial design|furniture|chairs?|lamps?|产品|工业设计|家具|器皿|灯具|空间设计|建筑/i],
  ["sculpture", /sculptur|ceramic|porcelain|pottery|雕塑|雕刻|陶瓷|工艺/i],
  ["painting", /paint|oil on|watercolou?r|acrylic|drawings?|etching|woodblock|prints?|油画|油彩|绘画|水彩|水墨|国画|书法|版画/i],
];
function domainFromText(value: string): LearningDomain | undefined { return subjectRules.find(([, pattern]) => pattern.test(value))?.[0]; }
export function getLearningDomain(artwork: Artwork | null | undefined, profile: Pick<Profile, "major">): LearningDomain {
  if (artwork) {
    const domains = [...new Set((artwork.domains || []).filter((domain): domain is LearningDomain => subjectRules.some(([known]) => known === domain)))];
    if (domains.length === 1) return domains[0];
    // The work determines its subject; the student's major is only a fallback for an unknown subject.
    for (const evidence of [artwork.sourceClassification || "", artwork.medium, artwork.tags.join(" ")]) {
      const domain = domainFromText(evidence); if (domain) return domain;
    }
    if (domains.length) return domains[0];
  }
  return domainFromText(profile.major) || "general";
}
const sourceLearningGuidance: Record<LearningDomain, { title: string; observation: string; exercise: string; focusOptions: string[]; roomQuestion: string }> = {
  painting: {
    title: "从画面与材料开始观察",
    observation: "先画一张明暗与构图小稿，再记录边缘、色层和表面质感。靠近看与退后看各记录一次，区分亲眼看到的现象和对制作过程的猜测。",
    exercise: "选择一个局部，做一张构图或配色练习。写下你改变了什么、看到了什么，以及准备向老师确认的一个问题。",
    focusOptions: ["技法与材料", "构图与色彩", "练习建议"],
    roomQuestion: "靠近和退后看，哪些笔触、色彩或画面关系发生了变化？",
  },
  interaction_design: {
    title: "从交互机制开始观察",
    observation: "记录观众做了什么、作品如何回应，以及输入与输出之间的变化。分别列出传感、处理、输出三个环节；无法确认的设备和软件保留为空。",
    exercise: "用流程草图画出输入、规则和输出。选择一种已确认的输入方式，写一个最小实验；如设备尚未确认，先记录需要补查的问题。",
    focusOptions: ["实现机制", "设备与软件", "复刻练习"],
    roomQuestion: "换一个位置或动作，作品的回应有变化吗？",
  },
  sculpture: {
    title: "从体量与成形开始观察",
    observation: "从不同角度记录体量、连接方式和表面痕迹。分开记录可见的材料特征与尚未确认的成形工艺，不凭一张图片断定雕刻、铸造或烧制方法。",
    exercise: "画出正面和侧面的体量小稿，再选择一个连接或表面细节，列出需要查证的材料与工序。",
    focusOptions: ["材料与工艺", "体量与空间", "制作练习"],
    roomQuestion: "绕到另一侧观察，体量、连接和表面细节有什么变化？",
  },
  graphic_design: {
    title: "从版式与信息层级开始观察",
    observation: "拆分文字、图像、留白和对齐关系，记录视线先后落在哪里。字体、印刷和制作方式需要资料支持，先把可见的版式关系画出来。",
    exercise: "用简单色块与文字占位重画版式，再改变一个对齐或字号关系，比较阅读顺序怎样变化。",
    focusOptions: ["版式与字体", "信息层级", "设计练习"],
    roomQuestion: "先看哪里、再看哪里？文字、图像和留白怎样引导阅读？",
  },
  product_design: {
    title: "从结构与使用开始观察",
    observation: "记录形态、尺度、连接与可见材料，分开描述结构和使用方式。不能确认的内部构造、生产工艺和操作体验保留为待查问题。",
    exercise: "画一张结构与使用流程草图，选择一个连接或操作细节，列出复现前需要确认的材料、尺寸和工艺。",
    focusOptions: ["结构与材料", "使用方式", "制作练习"],
    roomQuestion: "换个角度看，哪些连接、支撑或使用细节更清楚了？",
  },
  general: {
    title: "从可见细节开始观察",
    observation: "先记录形态、色彩、材料表象与空间关系，再列出你想查证的问题。把亲眼看到的现象和对制作过程的猜测分开。",
    exercise: "选择一个让你好奇的细节，做一张观察小稿，并写下一个可以继续查资料或向老师确认的问题。",
    focusOptions: ["材料与技法", "形式与结构", "练习建议"],
    roomQuestion: "靠近和退后看，哪些细节或空间关系更清楚了？",
  },
};
export const learningGuidance = Object.fromEntries(Object.entries(sourceLearningGuidance).map(([domain, guidance]) => [domain, {
  title: uiText(guidance.title), observation: uiText(guidance.observation), exercise: uiText(guidance.exercise),
  focusOptions: guidance.focusOptions.map(uiText), roomQuestion: uiText(guidance.roomQuestion),
}])) as typeof sourceLearningGuidance;


const aliases: [RegExp, string[]][] = [
  [/kinect|深度摄像|深度相机|depth camera/i, ["Kinect", "深度摄像头", "交互装置"]],
  [/touchdesigner/i, ["TouchDesigner", "交互装置"]], [/投影|projection/i, ["投影", "空间"]],
  [/oil|油画|油彩/i, ["油画"]], [/watercolou?r|水彩/i, ["水彩"]], [/版画|woodblock|print/i, ["版画"]],
  [/构图|composition/i, ["构图参考"]], [/色彩|colou?r/i, ["色彩参考"]], [/笔触|brush/i, ["笔触"]],
  [/glaz|罩染/i, ["罩染"]], [/丙烯|acrylic/i, ["丙烯"]], [/雕塑|sculpture/i, ["雕塑"]],
];
export function extractTags(value: string): string[] { return [...new Set(aliases.flatMap(([r, tags]) => r.test(value) ? tags : []))]; }
export function displayTitle(a: Artwork): string { return a.title || a.titleZh; }
export function displayRecordTitle(record: StudyRecord): string { return record.artwork && [record.artwork.title, record.artwork.titleZh].includes(record.title) ? displayTitle(record.artwork) : record.title === "未识别作品" ? "Unidentified work" : record.title; }
export function englishGeneratedRecord(record: StudyRecord): StudyRecord {
  return { ...record, title: displayRecordTitle(record),
    sections: record.sections.map(section => ({ ...section, title: uiText(section.title), body: section.evidence === "user_provided" || section.id === "ocr" ? section.body : uiText(section.body), reason: uiText(section.reason) })),
    annotations: record.annotations.map(annotation => annotation.evidence === "user_provided" ? annotation : ({ ...annotation, label: uiText(annotation.label), short: uiText(annotation.short), note: uiText(annotation.note), reason: uiText(annotation.reason) })),
    questions: record.questions.map(question => ({ ...question, question: uiText(question.question), options: question.options.map(uiText) })),
    ...(record.analysis ? { analysis: { ...record.analysis, warnings: record.analysis.warnings?.map(uiText) } } : {}),
  };
}
export function makeReport(input: { artwork: Artwork | null; assets: Asset[]; title: string; exhibition: string; note: string; profile: Profile }): StudyRecord {
  const { artwork: a, assets, profile: p, note } = input;
  const now = new Date().toISOString();
  const domain = getLearningDomain(a, p);
  const guidance = learningGuidance[domain];
  const interaction = domain === "interaction_design";
  const sections: Section[] = [];
  if (a && a.source !== "manual") sections.push({ id: "catalog", title: "馆藏资料", body: [a.title, a.artist && `作者：${a.artist}`, a.date && `年代：${a.date}`, a.medium && `材料：${a.medium}`, a.dimensions && `尺寸：${a.dimensions}`].filter(Boolean).join("\n"), evidence: "verified", sourceUrl: a.url, reason: "来自所选馆藏条目；作品身份由你手动确认。" });
  else sections.push({ id: "identity", title: "作品身份待确认", body: "暂未关联馆藏条目。作品名称、作者、年代和媒介需要展签或资料支持。你可以先保存现场观察，之后再补充。", evidence: "inferred", sourceUrl: "", reason: "尚未接入自动识图，也未取得对应馆藏记录。" });
  if (note.trim()) sections.push({ id: "field-note", title: "现场笔记", body: note.trim(), evidence: "user_provided", sourceUrl: "", reason: "保留你的原话，尚未由外部来源核实。" });
  sections.push({ id: "learning", title: guidance.title, body: guidance.observation, evidence: "inferred", sourceUrl: "", reason: "依据作品领域提供的观察建议；未知作品按学习方向引导，不代表对实际技法或技术的鉴定。" });
  sections.push({ id: "exercise", title: "带走一个练习", body: guidance.exercise, evidence: "inferred", sourceUrl: "", reason: "练习建议，不等于还原了艺术家的真实制作流程。" });
  return englishGeneratedRecord({ id: crypto.randomUUID(), title: input.title.trim() || (a ? displayTitle(a) : "Unidentified work"), exhibition: input.exhibition.trim(), artwork: a, assets, sections, annotations: [], tags: [...new Set([...(a?.tags || []).slice(0, 5), ...extractTags(`${a?.medium || ""} ${note} ${p.focus.join(" ")}`)])].slice(0, 25), questions: [{ id: "medium", question: interaction ? "现场说明提到过什么设备或软件？" : "你能从展签确认媒介吗？", options: interaction ? ["没有看到说明", "Kinect", "TouchDesigner"] : [...(a?.medium ? [a.medium.slice(0, 500)] : []), "展签没有写", "暂时不确定"], answer: "" }], notes: [], createdAt: now, updatedAt: now, version: 0, favorite: false });
}
export function addSupplement(record: StudyRecord, value: string): StudyRecord {
  const note = value.trim();
  if (!note) return record;
  const now = new Date().toISOString(); const id = crypto.randomUUID();
  const conflict = !!record.artwork && (/acrylic|丙烯/i.test(note) && /oil/i.test(record.artwork.medium) || /油画|油彩/i.test(note) && /acrylic/i.test(record.artwork.medium));
  return { ...record, updatedAt: now, notes: [...record.notes, { id, text: note, createdAt: now }], sections: [...record.sections, { id: `note-${id}`, title: conflict ? "Your note differs from the collection record" : "Added notes", body: note, evidence: "user_provided", sourceUrl: "", reason: uiText(conflict ? `馆藏记载为「${record.artwork!.medium}」。两条信息均已保留，请核对作品或展签。` : "这是你提供的信息，尚未核实；原有馆藏资料与分析保持可追溯。") }], tags: [...new Set([...record.tags, ...extractTags(note)])].slice(0, 40) };
}
export function matchesRecord(r: StudyRecord, query: string): boolean {
  const q = query.trim().toLowerCase(); if (!q) return true;
  const hay = [r.title, r.exhibition, r.artwork?.title, r.artwork?.artist, r.artwork?.medium, ...r.tags, ...r.tags.map(uiText), ...r.sections.map(s => uiText(s.body)), ...r.annotations.map(a => uiText(a.note))].join(" ").toLowerCase();
  if (hay.includes(q)) return true;
  const concepts = aliases.filter(([pattern]) => pattern.test(q)).map(([, tags]) => tags.includes("深度摄像头") ? tags.slice(0, 2) : tags.slice(0, 1));
  if (concepts.length) return concepts.every(group => group.some(t => hay.includes(t.toLowerCase())));
  const cleaned = q.replace(/我看过的|我看过|所有|帮我找|帮我|查找|有关|相关|作品|的|使用了|用了|用过|用/g, " ").trim();
  return !!cleaned && cleaned.split(/\s+/).filter(Boolean).every(t => hay.includes(t));
}
// "Painting", "Paintings" and "绘画" are one tag for display and matching.
export function tagKey(tag: string): string {
  const text = uiText(tag).trim().toLowerCase();
  return text.length > 4 && text.endsWith("s") && !text.endsWith("ss") ? text.slice(0, -1) : text;
}
export function displayTags(tags: string[], exclude: string[] = []): string[] {
  const seen = new Set(exclude.map(tagKey));
  return tags.filter(tag => { const key = tagKey(tag); if (!key || seen.has(key)) return false; seen.add(key); return true; }).map(uiText);
}
export function sharedTags(a: StudyRecord, b: StudyRecord): string[] {
  const keys = new Set(a.tags.map(tagKey));
  return displayTags(b.tags.filter(tag => keys.has(tagKey(tag))));
}
// Two traces of the same collection artwork count as one work.
export function workKey(record: StudyRecord): string { return record.artwork?.id ? `artwork:${record.artwork.id}` : `record:${record.id}`; }
export function relatedRecords(r: StudyRecord, all: StudyRecord[]): StudyRecord[] {
  return all.filter(x => x.id !== r.id).map(x => ({ x, n: sharedTags(r, x).length })).filter(v => v.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map(v => v.x);
}
