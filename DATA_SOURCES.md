# Trace 的资料来源

Trace 的 SQLite 数据库由可本地保存的馆藏元数据、开放图像样本、艺术家资料和词表组成。当前作品总数是 161,147，艺术家 16,018 名，词表记录 26 条。这里的数量来自本次导入快照，不代表这些机构的当前全部馆藏。

来源状态和精确数量保存在 `data/source-registry.json`。作品保留馆方链接、原始名称、材料记录、授权信息和获取时间。中文别名用于检索，原始字段继续保留。

## 可以长期保留的资料

### 大都会艺术博物馆

导入 59 件作品及 59 张图像。每条都检查了馆方 `isPublicDomain=true` 字段，使用 CC0 开放数据与图像。本地是受控样本；完整馆藏可继续通过官方接口检索。

[官方 API 文档](https://metmuseum.github.io/)

### 克利夫兰艺术博物馆

导入 41 件作品及 41 张图像，逐条检查 `share_license_status=CC0`。与大都会一起组成 100 张本地视觉匹配图库。

[官方 Open Access API](https://openaccess-api.clevelandart.org/)

### MoMA

完整下载了本次官方 `Artworks.csv` 和 `Artists.csv` 快照，分别解析出 161,038 件作品、16,018 名艺术家。原始文件位于 `data/raw/`，归一化文件为 `data/moma-catalog.jsonl` 和 `data/moma-artists.jsonl`。

官方数据以 CC0 发布，图片明确不在这份数据许可中，因此没有随元数据转存 MoMA 图片。记录保留官方 `Cataloged` 状态；其中一部分尚未获得策展确认。学习方向标签由源数据的部门和分类映射得到，不能据此认定每件媒体作品都具有交互功能。

[MoMA 官方开放数据及许可说明](https://github.com/MuseumofModernArt/collection)

### Rijksmuseum

导入 5 条官方 Linked Art 记录，保留返回的 Public Domain 标识和馆方链接，未转存图像。新版 Search API 无需密钥，本次检索与记录解析均返回了资料。其他记录仍应逐条检查 PDM、CC0 或 CC BY 4.0 等权利声明。

[Search API](https://data.rijksmuseum.nl/docs/search) · [数据使用政策](https://data.rijksmuseum.nl/policy)

### Cooper Hewitt

从官方 GitHub 快照导入 4 条 CC0 元数据样本，包括 Roomba 与 iPod。图片不随这份数据获得同样授权，因此没有下载。作者字段只采用设计者、制造者等创作相关角色，排除了捐赠者和出借者。

[官方开放数据及图像边界](https://github.com/cooperhewitt/collection)

## 词表与技术条目

### Getty AAT

保存 11 条真实词条，其中包含油画颜料、画布和绘画作品等条目。数据采用 ODC-By 1.0，Trace 保留 Getty 名称、词条 ID 和出处。精确 ID 查询可继续使用官方 SPARQL 服务。

[Getty 数据服务与署名要求](https://www.getty.edu/research-conservation/tools-databases/vocabularies/data-services/)

### Getty ULAN

保存 1 条已查询的 ULAN 实体。MoMA 艺术家数据还保留了官方提供的 ULAN 对应 ID，可用于之后按需解析；这些对应 ID 不计作已经下载的 Getty 实体。

[ULAN 官方说明](https://www.getty.edu/research/tools/vocabularies/ulan/)

### Iconclass

保存 7 个通过官方 JSON 接口读取的主题节点。核心分类数据在官方 GitHub 仓库中以 CC0 发布。当前没有下载 Iconclass 的大型训练图像包。

[API 说明](https://iconclass.org/help/api) · [核心数据与许可](https://github.com/iconclass/data)

### Wikidata

保存 7 个技术相关条目，包括 Kinect、TouchDesigner、距离成像、投影映射、Arduino、openFrameworks 和 p5.js。结构化数据使用 CC0。社区条目帮助查找概念与出处，具体设备或制作方法仍需由艺术家、机构说明等资料核对。

[Wikidata 数据访问说明](https://www.wikidata.org/wiki/Help:Data_access)

## 限期缓存

### V&A

官方 API 本次可用，缓存了 9 条资料，单独保存在 `data/va-cache.json` 并写入 `expiresAt`。它们不计入永久作品数量。

V&A API 条款要求缓存内容不超过四周，图像使用馆方返回的 URL，不能复制到本地服务器。Trace 使用 28 天 TTL；过期缓存需要排除或刷新。当前资料路径用于非商业的个人学习，商业用途需要另联系馆方。

[API 文档](https://developers.vam.ac.uk/guide/v2/) · [官方条款第 9 节](https://www.vam.ac.uk/info/va-websites-terms-conditions/)

## 当前保留外部入口的来源

### 芝加哥艺术博物馆

公开 API 已登记，本次请求返回 HTTP 403，尚未导入作品。元数据许可与描述文本、图像的适用条件有区别；图像需要检查 `is_public_domain`。后台可以重新检测接口，不将失败状态当作空馆藏。

[官方 API 文档](https://api.artic.edu/docs/)

### Fonts In Use

保留官方案例查询入口。本次没有确认供 Trace 批量镜像的元数据和图像许可，因此没有复制案例图或完整案例文本。

[Fonts In Use](https://fontsinuse.com/)

### 故宫数字文物库

保留馆方文物查询入口。本次未确认供本产品批量使用的公开接口与许可，没有镜像故宫官网图像或数据库。

[故宫数字文物库](https://digicol.dpm.org.cn/)

### Ars Electronica Archive

保留官方档案与 Prix 查询入口，用于查找数字媒体艺术、展览和艺术家制作资料。档案材料有具体的署名和使用条件，当前未将其作为可整体镜像的数据集导入。

[官方档案介绍](https://ars.electronica.art/archive/en/) · [Prix 档案](https://archive.aec.at/prix/)

### ADA Archive of Digital Art

保留官方数字艺术档案链接。本次自动读取受到 robots 限制，未绕过限制，也没有导入整库。

[ADA](https://www.digitalartarchive.at/)

### Rhizome ArtBase

官方提供 ArtBase 查询服务。本次自动请求出现 403 或超时，当前保留外链，未复制图像，也未声称本地已有 ArtBase 数据。

[ArtBase](https://artbase.rhizome.org/) · [官方查询服务](https://query.artbase.rhizome.org/)

### 艺术家官网与制作说明

这是按作品查证的来源类别，没有一个统一数据库。Trace 可以保存实际引用的页面链接；设备型号、软件和制作工序应对应到能支持该结论的页面。网站公开可读，并不自动授予批量镜像权利。

### GitHub

公开仓库 API 已用于读取博物馆开放数据。艺术项目的代码和素材是否可复用，应查看各自的 `LICENSE`；公开仓库不能统一按 CC0 处理。

[GitHub 官方 REST API](https://docs.github.com/en/rest)

## 更新与核对

`npm run db:import` 从现有本地资料包重新写入 SQLite。需要更新下载快照时，可使用 `scripts/data/` 中的导入脚本，再运行 `python3.12 scripts/data/validate-data.py`。校验结果保存在 `data/data-validation-report.json`。

Getty 词条继续保留 ODC-By 署名；V&A 继续执行 28 天过期规则。对尚未取得批量复用许可的来源，保留出处链接并逐条研究。
