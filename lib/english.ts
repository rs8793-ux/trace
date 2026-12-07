import artworkTitles from "./english-artwork-titles.ts";
// Display translations keep stored enum values and the user's original notes intact.
const copy: Record<string, string> = {
  ...artworkTitles,
  "已核实": "Verified", "看到的": "Observed", "推测": "Inferred", "你提供的": "Your note",
  "油画与西方绘画": "Painting & printmaking", "交互与新媒体": "Interaction & media", "国画与书法": "Chinese painting & calligraphy", "平面与视觉设计": "Graphic & visual design", "雕塑与工艺": "Sculpture & craft", "产品与空间设计": "Product design", "艺术史论": "Art history & theory", "通用学习": "General study",
  "基础阶段": "Foundation", "艺考准备": "Art school preparation", "艺考生": "Art school applicant", "本科": "Undergraduate", "研究生": "Postgraduate", "自学": "Self-taught", "高中 / 艺考": "High school / art school preparation", "高中/艺考": "High school / art school preparation", "基础": "Foundation",
  "学技法": "Learn techniques", "找创作灵感": "Find inspiration", "做课程作业": "Coursework", "准备作品集": "Build a portfolio", "纯兴趣": "Personal interest", "研究技法": "Study techniques", "课程研究": "Course research", "创作参考": "Creative research",
  "怎么做出来的": "How it's made", "用了什么技术": "Tools & technology", "能不能复刻": "How to rebuild it", "构图与色彩": "Composition & color", "材料与工艺": "Materials & processes", "背景与概念": "Context & concept", "精简": "Concise", "详细": "Detailed",
  "整体": "Whole work", "局部": "Detail", "展签": "Wall label", "速写": "Your sketch", "视频": "Video", "录音": "Audio",
  "全部": "All", "交互": "Interaction", "产品": "Product", "视觉": "Visual", "绘画": "Painting", "设计": "Design", "工艺": "Craft", "收藏": "Saved", "其他": "Other", "学习记录": "Study note", "未识别作品": "Unidentified work",
  "油画": "Oil painting", "雕塑": "Sculpture", "平面设计": "Graphic design", "产品设计": "Product design", "深度摄像头": "Depth camera", "交互装置": "Interactive installation", "投影": "Projection", "空间": "Space", "水彩": "Watercolor", "版画": "Printmaking", "构图参考": "Composition", "色彩参考": "Color study", "笔触": "Brushwork", "罩染": "Glazing", "丙烯": "Acrylic",
  "技法与材料": "Technique & materials", "练习建议": "Practice ideas", "实现机制": "How it works", "设备与软件": "Tools & software", "复刻练习": "Rebuild exercise", "体量与空间": "Form & space", "制作练习": "Making exercise", "版式与字体": "Layout & typography", "信息层级": "Visual hierarchy", "设计练习": "Design exercise", "结构与材料": "Structure & materials", "使用方式": "How it's used", "材料与技法": "Materials & technique", "形式与结构": "Form & structure",
  "从画面与材料开始观察": "Start with the image and materials",
  "先画一张明暗与构图小稿，再记录边缘、色层和表面质感。靠近看与退后看各记录一次，区分亲眼看到的现象和对制作过程的猜测。": "Make a small value and composition study, then note edges, color layers and surface texture. Look close up and from a distance. Separate what you can see from ideas about how it was made.",
  "选择一个局部，做一张构图或配色练习。写下你改变了什么、看到了什么，以及准备向老师确认的一个问题。": "Choose one detail for a composition or color study. Write down what you changed, what you noticed and one question to discuss with your tutor.",
  "靠近和退后看，哪些笔触、色彩或画面关系发生了变化？": "Look close up, then step back. Which brush marks, colors or relationships change?",
  "从交互机制开始观察": "Start with the interaction",
  "记录观众做了什么、作品如何回应，以及输入与输出之间的变化。分别列出传感、处理、输出三个环节；无法确认的设备和软件保留为空。": "Record what the visitor does, how the work responds and the rule connecting input to output. Separate sensing, processing and output. Leave unconfirmed hardware and software open.",
  "用流程草图画出输入、规则和输出。选择一种已确认的输入方式，写一个最小实验；如设备尚未确认，先记录需要补查的问题。": "Sketch the input, rule and output. Build a small experiment around one confirmed input. If the equipment is unknown, list what you need to check first.",
  "换一个位置或动作，作品的回应有变化吗？": "Change your position or movement. Does the work respond differently?",
  "从体量与成形开始观察": "Start with form and making",
  "从不同角度记录体量、连接方式和表面痕迹。分开记录可见的材料特征与尚未确认的成形工艺，不凭一张图片断定雕刻、铸造或烧制方法。": "Observe volume, joints and surface marks from different angles. Separate visible material properties from unconfirmed processes. One photograph cannot establish how a work was carved, cast or fired.",
  "画出正面和侧面的体量小稿，再选择一个连接或表面细节，列出需要查证的材料与工序。": "Sketch the form from the front and side. Choose a joint or surface detail and list the materials and processes you need to verify.",
  "绕到另一侧观察，体量、连接和表面细节有什么变化？": "Move to the other side. What changes in the form, joints and surface details?",
  "从版式与信息层级开始观察": "Start with layout and hierarchy",
  "拆分文字、图像、留白和对齐关系，记录视线先后落在哪里。字体、印刷和制作方式需要资料支持，先把可见的版式关系画出来。": "Separate type, images, space and alignment. Note where your eye goes first and next. Sketch the visible layout before identifying typefaces, printing or production methods.",
  "用简单色块与文字占位重画版式，再改变一个对齐或字号关系，比较阅读顺序怎样变化。": "Recreate the layout with blocks and placeholder type. Change one alignment or type size and compare the reading order.",
  "先看哪里、再看哪里？文字、图像和留白怎样引导阅读？": "Where do you look first, then next? How do type, images and space guide you?",
  "从结构与使用开始观察": "Start with structure and use",
  "记录形态、尺度、连接与可见材料，分开描述结构和使用方式。不能确认的内部构造、生产工艺和操作体验保留为待查问题。": "Record shape, scale, joints and visible materials. Describe structure and use separately. Keep internal construction, manufacturing and untested interactions as open questions.",
  "画一张结构与使用流程草图，选择一个连接或操作细节，列出复现前需要确认的材料、尺寸和工艺。": "Sketch the structure and use sequence. Choose a joint or interaction, then list the materials, dimensions and processes to confirm before rebuilding it.",
  "换个角度看，哪些连接、支撑或使用细节更清楚了？": "From another angle, which joints, supports or details of use become clearer?",
  "从可见细节开始观察": "Start with visible details",
  "先记录形态、色彩、材料表象与空间关系，再列出你想查证的问题。把亲眼看到的现象和对制作过程的猜测分开。": "Record form, color, visible material qualities and spatial relationships. Then list your questions. Separate direct observations from ideas about the making process.",
  "选择一个让你好奇的细节，做一张观察小稿，并写下一个可以继续查资料或向老师确认的问题。": "Sketch a detail that interests you. Write one question to research further or discuss with your tutor.",
  "靠近和退后看，哪些细节或空间关系更清楚了？": "Look close up, then step back. Which details or spatial relationships become clearer?",
  "在职学习": "Studying alongside work", "写作业或展评": "Coursework & exhibition reviews", "备考": "Exam preparation", "历史与语境": "History & context",
  "馆藏资料": "Collection record", "作品身份待确认": "Work not yet identified", "现场笔记": "Field note", "带走一个练习": "A practice to take away", "补充记录": "Added notes", "补充与馆藏媒介存在差异": "Your note differs from the collection record",
  "暂未关联馆藏条目。作品名称、作者、年代和媒介需要展签或资料支持。你可以先保存现场观察，之后再补充。": "No collection record is linked yet. A wall label or source is needed to confirm the title, artist, date and medium. Save your observations now and add details later.",
  "尚未接入自动识图，也未取得对应馆藏记录。": "No matching collection record has been confirmed.",
  "来自所选馆藏条目；作品身份由你手动确认。": "From the selected collection record. Confirm the work's identity below.",
  "保留你的原话，尚未由外部来源核实。": "Your original words, not yet verified against an external source.",
  "依据作品领域提供的观察建议；未知作品按学习方向引导，不代表对实际技法或技术的鉴定。": "Study guidance based on the work's field, or your interests when its field is unknown. This does not establish the artist's actual technique or technology.",
  "依据学习方向提供的观察建议，不是对作品实际技法或技术的鉴定。": "Study guidance based on your interests. This does not establish the artist's actual technique or technology.",
  "练习建议，不等于还原了艺术家的真实制作流程。": "A suggested exercise, rather than a verified reconstruction of the artist's process.",
  "这是你提供的信息，尚未核实；原有馆藏资料与分析保持可追溯。": "Information you added, not independently verified. The original collection record and analysis remain traceable.",
  "现场说明提到过什么设备或软件？": "Did the wall label or guide mention any hardware or software?", "你能从展签确认媒介吗？": "Can you confirm the medium from the wall label?", "没有看到说明": "No information available", "展签没有写": "Not on the wall label", "暂时不确定": "Not sure yet",
  "能补充作品名称、作者或一张展签照片吗？": "Can you add the title, artist or a photo of the wall label?", "是这件作品": "Yes, this work", "不是，重新确认": "No, identify it again", "补拍展签": "Add a wall label", "我来输入信息": "I'll add the details", "暂时不知道": "I don't know yet", "接下来想重点了解哪一层？": "What would you like to explore next?",
  "主要色块": "Main color", "较亮的区域": "Lighter area", "细节密集处": "Detail-rich area", "较深的色块": "Darker area", "材料与年代": "Medium & date", "画面观察": "Image observation",
  "局部亮度较高，可以继续观察视觉焦点。": "A lighter area to examine as a possible visual focus.", "局部明暗边缘较密集，适合放大观察。": "Dense light–dark edges reward a closer look.", "与亮部对照，观察画面的明暗组织。": "Compare with the light areas to study the value structure.",
  "这个区域的平均亮度高于其余取样区域。可以对照周围，观察它怎样吸引视线。": "This area's average brightness is higher than the other sampled regions. Compare it with its surroundings to see how it draws the eye.",
  "这里检测到较密集的明暗边缘。放大后可继续确认这些细节来自笔触、材质、轮廓还是图像噪声。": "This area has dense light–dark edges. Zoom in to check whether they come from brushwork, texture, contours or image noise.",
  "这里是取样中较暗的区域。可以和亮部一起比较画面的明暗组织，不据此推断真实光源。": "This is a darker sampled region. Compare it with the light areas to study the value structure; it does not establish the actual light source.",
  "近黑色": "Near-black", "浅灰色": "Light gray", "灰色": "Gray", "红色": "Red", "橙褐色": "Orange-brown", "黄色": "Yellow", "绿色": "Green", "蓝绿色": "Blue-green", "蓝色": "Blue", "紫色": "Purple",
  "已按几何匹配的作品多边形限定取样，排除外部展墙；表框或作品边缘仍需结合原图判断。": "Sampling is limited to the geometrically matched artwork boundary, excluding the surrounding wall. Check the original image for frame and edge effects.",
  "未取得可靠作品边界，统计针对整张上传图，可能包含展墙或背景。": "No reliable artwork boundary was found. Statistics cover the full uploaded image and may include the wall or background.",
  "这是像素与边缘统计，不据此鉴定画材或制作步骤。": "These are pixel and edge statistics, not an identification of materials or making steps.",
  "由当前图片的像素、色彩或边缘分布计算；不代表材料或制作工艺的鉴定。": "Calculated from pixels, color or edge distribution in this image; it does not establish materials or production methods.",
  "本地图像检索分数用于排序，不是经过校准的识别概率。": "Local image scores rank possible matches. They are not calibrated identification probabilities.",
  "未在当前图库中确认身份；不会补写作者或年代。": "Identity is unconfirmed in the current image library. Artist and date remain unknown.",
  "依据你选择的馆藏条目整理。": "Based on the collection record you selected.", "自动关联到本地馆藏记录。": "Automatically linked to a local collection record. ", "馆藏字段有出处，上传作品身份仍可在下方确认。": "The collection fields have a source. Confirm the identity of the photographed work below.",
  "已分析上传资料，但尚未在 Trace 当前图库中确认作品身份。你可以补拍展签，或直接在下方写下作品名、作者与现场说明。": "Your files have been analyzed, but Trace has not confirmed the work's identity. Add a wall label, or enter the title, artist and any information from the guide below.",
  "本地识别没有可靠匹配；未知作品保留未知。": "No reliable local match was found. Unknown details remain unknown.",
  "MoMA原始数据未标为已编目，条目仍需进一步核对。": "MoMA does not mark this original record as cataloged. Further checking is needed.", "材料与年代来自馆藏条目；作品身份可在下方确认。": "Medium and date come from the collection record. Confirm the work's identity below.",
  "这张图里能直接观察到的": "What is visible in this image", "先抓住这几个画面线索": "Start with these visual clues", "读到的展签与画面文字": "Text read from the label and image",
  "仅根据视频抽样帧的可见特征，无法据此判断完整交互行为。": "Based only on visible features in sampled video frames. This cannot establish the full interaction.",
  "依据实际上传图像的色彩与边缘分布生成；未据此断定作者、材料或制作工具。": "Based on color and edge distribution in the uploaded image. This does not establish the artist, materials or tools.",
  "图上观察使用馆藏参考图，上传的展签原件保存在现场资料中。": "Visual observations use the collection reference image. Your original wall-label photo remains in the field files.",
  "对实际上传图像可见特征的摘要，详细依据在下方。": "A summary of visible features in the uploaded image. Supporting details appear below.",
  "本地 OCR 原始识读结果，可能存在错字；可以在下方纠正。": "Raw local OCR output may contain errors. You can correct it below.",
  "录音已保存，本地版本没有自动语音转写。": "Audio saved. Automatic transcription is not available in the local version.",
  "围绕深度输入做一个实验": "Try a depth-input experiment", "把交互拆成可验证的环节": "Break the interaction into testable steps", "把构图与色彩变成练习": "Turn composition and color into a study", "从可见痕迹走向技法练习": "From visible marks to a technique study", "顺着你的问题继续学": "Follow your question further",
  "你补充了深度摄像头这一线索，可以先画出「深度图 → 人体或位置数据 → 视觉输出」的流程。先用一项输入控制一个画面变量，再记录延迟和多人同时进入时的变化。设备信息来自你的补充，尚未与艺术家技术资料核实。": "Your depth-camera note suggests a flow to sketch: depth image → body or position data → visual output. Let one input control one visual variable, then observe delay and multiple visitors. The equipment detail comes from your note and has not been verified against the artist's documentation.",
  "分别记录观众的动作、作品的响应，以及动作到响应之间的规则。每个环节只填写有现场证据或技术资料支持的部分；软件、传感器和连接方式暂不确定时，保留成下一张问题卡。": "Record the visitor's action, the work's response and the rule connecting them. Fill in only what field evidence or technical sources support. Keep unconfirmed software, sensors and connections as open questions.",
  "根据图上已标出的可见区域，先归纳三块主要形状，再用三到五种颜色画一张小稿。做第二张时只改变一个色块的位置或面积，比较视觉重心的变化。这个步骤是学习建议，不代表原作者采用了相同工序。": "Use the annotated areas to identify three main shapes, then make a study with three to five colors. For a second version, change only one color block's position or size and compare the visual balance. This is a learning exercise, not a verified account of the artist's process.",
  "选择图上一个局部，分别记录能直接看到的色块、边缘和表面变化。把尚未确认的制作顺序列为假设，再做一张小样检验；材料名称以展签或馆藏资料为依据。": "Choose a detail and note the visible color blocks, edges and surface changes. List unconfirmed making steps as hypotheses, then test one in a small study. Use the label or collection record to name materials.",
  "依据你的问题组织的学习建议，技术和工序仍需证据支持。": "Study guidance based on your question. Technical details and processes still require evidence.",
  "大都会艺术博物馆": "The Metropolitan Museum of Art", "芝加哥艺术博物馆": "Art Institute of Chicago", "克利夫兰艺术博物馆": "Cleveland Museum of Art", "荷兰国立博物馆 Rijksmuseum": "Rijksmuseum", "纽约现代艺术博物馆 MoMA": "Museum of Modern Art (MoMA)", "Cooper Hewitt 史密森尼设计博物馆": "Cooper Hewitt, Smithsonian Design Museum", "Getty AAT 艺术与建筑词表": "Getty Art & Architecture Thesaurus (AAT)", "Getty ULAN 艺术家姓名词表": "Getty Union List of Artist Names (ULAN)", "Iconclass 图像主题分类": "Iconclass subject classification", "故宫数字文物库": "Palace Museum digital collection", "艺术家官网与制作说明": "Artist websites & production notes", "GitHub 公开项目与技术文档": "GitHub projects & technical documentation",
  "本地为受控样本，逐条验证 isPublicDomain=true；完整馆藏通过API检索，不冒称已镜像全库。": "A selected local sample, with isPublicDomain=true checked for every record. The wider collection is available through live API search.",
  "官方公开API已登记；本次访问返回HTTP403，未装入虚构条目。可在后台重新检测。": "The official public API is registered. The last connection returned HTTP 403, so no records were imported from that attempt.",
  "本地开放图像与元数据样本均逐条核对CC0字段。": "The CC0 rights field was checked for each local image and metadata record.",
  "新版Search API实测无需key；通过Linked Art解析ID。样本保留返回的Public Domain标识与馆方链接，未转存图像。": "The current Search API was tested without a key, with IDs resolved through Linked Art. Samples retain the returned public-domain statement and museum link; images are not mirrored.",
  "已下载当前官方Artworks.csv和Artists.csv完整快照。Cataloged状态与原始分类保留；非所有记录都获策展确认，未下载不随数据授权的图片。": "Complete official Artworks.csv and Artists.csv snapshots are installed. Original classifications and Cataloged flags are preserved. Not every record is curator-confirmed, and images excluded from the data license are not downloaded.",
  "使用官方GitHub开放数据样本，包含Roomba与iPod；不把旧快照当作实时API，不复制未随数据授权的图像。": "Official GitHub open-data samples include Roomba and iPod. This is a historical snapshot; images outside its license are not copied.",
  "实测公开API可用；缓存单独存va-cache.json并带expiresAt，不作为永久镜像。图像只保留馆方URL；商业使用需另联系馆方。": "The public API was tested successfully. Entries are stored separately with expiry dates, rather than as a permanent mirror. Only museum image URLs are retained. Commercial use requires contacting the museum.",
  "词条由真实SPARQL结果导入，包括oil paint、canvas和paintings；为防服务超时优先使用ID精确查询。": "Terms were imported from real SPARQL results, including oil paint, canvas and paintings. Exact ID lookups are preferred to reduce timeouts.",
  "已验证一个ULAN实体；MoMA艺术家数据同时保留官方ULAN对应ID，可按需精确解析。": "One ULAN entity was verified. MoMA artist records also retain their official ULAN IDs for precise lookup.",
  "已实测代码.json接口并导入7个真实主题节点；不是训练图像集，也未下载3GB图像包。": "The code.json interface was tested and seven real subject nodes were imported. This is a classification vocabulary, not a training image dataset.",
  "预装Kinect、TouchDesigner等真实技术条目；社区数据是查证线索，具体制作结论还需核对艺术家或机构来源。": "Real technology entries include Kinect and TouchDesigner. Community data provides research leads; claims about a work's construction still need artist or institutional sources.",
  "保留官方外部查询入口；未确认可供本产品批量镜像的许可，不抓取案例图或完整文本。": "An official external search link is available. Bulk mirroring permission has not been verified, so case images and full texts are not copied.",
  "保留馆方文物查询链接；未确认公开API与批量复用许可，不镜像官网图像或数据库。": "The museum's collection search is linked. A public API and bulk reuse permission have not been verified, so its images and database are not mirrored.",
  "官方档案可查数字媒体艺术与Prix记录。保留查询入口与出处，技术细节逐条查证，不把网页公开等同于可镜像。": "The official archive covers digital media art and Prix records. It is linked for research; technical details need checking per work, and public access does not grant mirroring rights.",
  "保留数字艺术档案外链；本次自动读取受robots限制，未绕过限制，未声称已接入整库。": "The digital art archive is linked externally. Automated access was restricted by robots rules, so no full collection was imported.",
  "官方存在ArtBase查询服务；本次自动请求返回403/超时，因此保留官方链接，不绕过防护或伪造导入记录。": "The official ArtBase query service is linked. Automated requests returned HTTP 403 or timed out, so no import is claimed.",
  "用于核对制作过程、设备与艺术家说明。按实际作品查询并保存引用链接，不预先批量镜像。": "Use these sources to verify making processes, equipment and artist statements. Research is per work, with source links retained.",
  "官方公开仓库API已用于读取博物馆数据与许可。艺术项目代码是否可复用，仍以各仓库LICENSE为准。": "The public repository API was used to read museum data and licenses. Reuse of art-project code depends on each repository's LICENSE.",
  "作者：": "Artist: ", "年代：": "Date: ", "材料：": "Medium: ", "尺寸：": "Dimensions: ", "馆藏元数据记载：": "Collection metadata: ",
  "图片分辨率过低，请上传至少 32×32 像素的图片。": "The image resolution is too low. Upload an image of at least 32 × 32 pixels.",
  "图片尺寸过大，请压缩到 6000 万像素以内。": "The image is too large. Reduce it to fewer than 60 million pixels.",
  "视频无法解码，请使用 MP4、MOV 或 WebM 格式。": "The video could not be decoded. Use MP4, MOV or WebM.",
  "未能读取视频帧，请重新导出为 MP4 后上传。": "Video frames could not be read. Export it as MP4 and try again.",
  "本地文字识别失败：": "Local text recognition failed: ",
  "仅分析三个采样静态帧，不代表完整理解互动、时序、延迟或传感器。": "Only three still frames are sampled. This does not establish the full interaction, timing, latency or sensor type.",
};

const translatedFragments = Object.entries(copy).sort((a, b) => b[0].length - a[0].length);

export function uiText(value: string | undefined | null): string {
  if (!value) return "";
  if (copy[value]) return copy[value];
  let result = value;
  result = result.replace(/这组照片对应《(.+?)》吗？/g, (_, title: string) => `Do these photos show “${copy[title] || title}”?`);
  result = result.replace(/(近黑色|浅灰色|灰色|红色|橙褐色|黄色|绿色|蓝绿色|蓝色|紫色)约占取样像素的\s*(\d+)%。/g, (_, color: string, share: string) => `${copy[color]}, about ${share}% of the sample.`);
  result = result.replace(/取样中，(.+?)约占\s*(\d+)%。这是照片的颜色统计，现场光线与拍摄白平衡可能影响结果。/g, (_, color: string, share: string) => `${copy[color] || color} accounts for about ${share}% of the sample. Lighting and camera white balance can affect these photo color statistics.`);
  result = result.replace(/馆藏记载为「(.+?)」。两条信息均已保留，请核对作品或展签。/g, (_, medium: string) => `The collection lists “${medium}”. Both accounts are retained; check the work or its wall label.`);
  for (const [original, english] of translatedFragments) result = result.split(original).join(english);
  return result.replace(/，/g, ", ").replace(/；/g, "; ").replace(/。/g, ".");
}

// Notes keep the user's own words. Only whole lines that are Trace's own question or option text get translated.
export function noteText(value: string | undefined | null): string {
  if (!value) return "";
  return value.split("\n").map(line => {
    const trimmed = line.trim();
    if (copy[trimmed]) return copy[trimmed];
    const asked = /^这组照片对应《(.+?)》吗？$/.exec(trimmed);
    return asked ? `Do these photos show “${copy[asked[1]] || asked[1]}”?` : line;
  }).join("\n");
}
