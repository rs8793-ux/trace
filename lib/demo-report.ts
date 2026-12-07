import { makeReport, defaultProfile, Artwork, StudyRecord } from "./domain";
import seed from "./catalog-seed.json";
export const demoProfile = { ...defaultProfile, major: "油画与西方绘画", focus: ["笔触", "构图与色彩"] };
const artwork = seed.find(a => a.id === "met-436535") as Artwork;
export function createDemoReport(): StudyRecord {
  const r = makeReport({ artwork, assets: [], title: "麦田与柏树", exhibition: "示例作品 · 大都会艺术博物馆", note: "", profile: demoProfile });
  r.id = "00000000-0000-4000-8000-000000000001";
  r.tags = ["油画", "笔触", "冷暖关系", "构图参考", "色彩参考"];
  r.annotations = [
    { id: "00000000-0000-4000-8000-000000000011", assetId: "catalog", x: .43, y: .2, note: "天空里的弧线笔触相互衔接，让云层产生旋转、流动的视觉感受。", evidence: "observed" },
    { id: "00000000-0000-4000-8000-000000000012", assetId: "catalog", x: .835, y: .39, note: "右侧柏树形成深色的竖向重心，与横向铺开的麦田构成方向上的对照。", evidence: "observed" },
    { id: "00000000-0000-4000-8000-000000000013", assetId: "catalog", x: .47, y: .79, note: "金黄区域可见条状的颜料起伏，可能使用了较厚的直接用笔；仅凭照片不能确定上色顺序。", evidence: "inferred", reason: "根据可见肌理提出的技法假设，尚无制作过程资料支持。" },
    { id: "00000000-0000-4000-8000-000000000014", assetId: "catalog", x: .97, y: .96, note: "大都会馆藏条目登记：Oil on canvas（布面油画），1889 年。", evidence: "verified", sourceUrl: artwork.url, reason: "材料与年代来自馆方条目。" },
  ];
  r.sections = [
    { id: "summary", title: "先看懂画面的三个关系", body: "横向的麦田、竖直的柏树、旋转的天空，在同一幅画里形成了三种运动方向。你可以先用这三个形状，抓住画面的组织方式。", evidence: "observed", sourceUrl: "", reason: "基于这张馆藏图像的视觉观察。" },
    { id: "technique", title: "笔触怎样参与塑形？", body: "天空里的线条弯曲、相接，麦田里的短线更密集，柏树的笔触大体沿竖向延伸。笔触方向和对象的形态相互呼应，不只是填满一块颜色。\n\n放大浅色云层，还能看到表面凸起的颜料纹理。图像能帮助观察这些痕迹，但不能替代对原作表面的现场观察。", evidence: "observed", sourceUrl: "", reason: "可直接从图像观察笔触方向、色块关系与可见纹理。" },
    { id: "process", title: "它可能是怎样画出来的？", body: "从可见的色层和肌理推测，可以用分区域、随形运笔和局部较厚的铺色，做一个相近视觉效果的练习。\n\n这张图不足以确定颜料的完整叠加顺序、底层是否干透，或每一处用了什么工具。复刻练习应和艺术家的真实制作过程分开。", evidence: "inferred", sourceUrl: "", reason: "由可见画面提出的练习假设，尚无制作过程资料支持。" },
    { id: "catalog", title: "匹配到的馆藏资料", body: `作品：${artwork.title}\n作者：${artwork.artist}\n年代：${artwork.date}\n材料：${artwork.medium}\n尺寸：${artwork.dimensions}`, evidence: "verified", sourceUrl: artwork.url, reason: "这些字段来自大都会馆藏条目。真实使用时，上传图片是否对应这件作品仍可在下方确认。" },
    { id: "exercise", title: "带走一个可以做的练习", body: "先做一张只保留蓝、黄、深绿的色块小稿；再做一张只画笔触方向的小稿。对照两张练习，写下：色块决定了什么，笔触又额外带来了什么？", evidence: "inferred", sourceUrl: "", reason: "面向油画学习的练习建议，不代表复原了原作工序。" },
  ];
  r.questions = [
    { id: "identity", question: "展签上写的是梵高的《麦田与柏树》吗？", options: ["是这件", "不是", "没看到展签"], answer: "" },
    { id: "focus", question: "接下来，你想重点拆解哪一部分？", options: ["笔触", "构图色彩", "交互改编"], answer: "" },
  ];
  return r;
}
