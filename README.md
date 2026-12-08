# Trace

双击这个文件夹里的 `启动Trace.command`，然后在浏览器中使用 Trace。默认地址是 <http://127.0.0.1:5173/>。终端窗口需要保持打开，按 `Control+C` 可以停止服务。

Trace 是艺术学生的个人看展学习档案，应用界面为英文。第一次使用时填写专业与学习目的，之后上传整体图、局部、展签、HEIC 照片或短视频。后台分别查询馆藏资料和学习知识库；配置视觉模型后，才能根据实际画面生成语义分析与图上标注。作品确认、问题卡片和补充输入框都在报告之后；补充内容会保存到同一份档案。

## 现在可以使用的功能

本地图像识别会将上传图片与预装的 100 张开放馆藏图比较，支持缩放、局部裁剪和透视变化。中英文 OCR 可以读取展签。匹配到的馆藏材料、作者和年代保留原始出处，照片中的作品身份仍需确认。

整张照片的主色、亮区和边缘统计不能解释作品的笔触、光影技法、设备或设计决策，尤其可能把展墙和背景算进去。报告已停止把这类统计显示为作品分析或图上结论。没有视觉模型时，报告明确显示尚未进行画面语义理解；未知作品不会从学生专业推定为油画或交互装置。

视频会在约 10%、50%、90% 的位置抽取三帧，HEIC/HEIF 会生成浏览器可显示的 JPEG 预览。视频抽帧不能据此测定完整交互行为、反应延迟或传感器型号。现场录音可随档案保存，当前没有自动语音转写。

数据库预装约 16.1 万件作品元数据、16,018 名艺术家、26 条词表记录。作品覆盖油画与绘画、雕塑、平面设计、产品设计和新媒体相关分类。其中只有 100 件配有可用于本地视觉匹配的图片，其余元数据支持文字检索和查证。在线查询会继续积累允许保存的条目，实际数量见应用内「后台与资料来源」。V&A 资料单独作为 28 天限期缓存，不计入永久作品总数。

未知作品会保留为待确认状态。当前可用的本地识别与 OCR 有明确范围，通用视觉理解和网页研究需要另行配置；项目没有提供真实展厅总体识别准确率。

## 学习知识库

学习知识库与馆藏目录分开存储。当前预装 **59 条学习知识，引用 53 个原始来源页面**，覆盖绘画 12 条、交互与媒体 25 条、平面设计 12 条、雕塑 5 条、产品制作 5 条。每条含原理、观察线索、不能据此下的结论、练习、原始出处和中英文检索别名。

- 绘画：厚涂、罩染、擦染、柔边、明暗塑造、底画、底料、点彩、空气透视等。
- 交互：Arduino 模拟输入、按键与消抖，PIR、超声波、压力、光敏、电容触摸、加速度和压电输入，以及校准、平滑、串口、深度图、摄像头、光流、PWM、舵机和电机接口。
- 平面设计：配色关系、文字对比度、RGB/CMYK、字体结构与搭配、文字层级、字距行距、可变字体，以及读出文字和精确识别字体的区别。
- 雕塑与产品：雕刻、塑造、铸造、拼装、浮雕，以及打印工艺、方向、支撑和材料方向性。

知识可以随时按关键词检索；报告会利用馆藏字段、展签文字、你的补充、明确问题或视觉模型观察来检索，并保存引用条目 ID。只有专业档案而没有作品线索时，不自动附上“相关技法”。后续问题优先于旧资料，避免油画背景把 Arduino 问题带到不相关结果。

知识库给出的是一般原理与学习路线，统一保留 `reference_only` 范围。查到 Kinect 的资料不代表照片中的作品用了 Kinect；读出海报文字不代表精确识别了字体；分析配色可能产生的效果也不等于知道作者的真实意图。具体设备、字体、工序和意图仍需作品级证据。

资料在自己的 SQLite 中检索，无需每次重新访问来源网页。当前实现使用全文索引、关键词和别名排序，不是向量检索，也不保证每个提问都能找到答案。完整来源与范围见 [docs/KNOWLEDGE_SOURCES.md](docs/KNOWLEDGE_SOURCES.md)。

## 文件放在哪里

整个项目、资料库和个人文件都在 `Trace` 文件夹内：

```text
Trace/
  app/                         页面与交互
  server/                      本地后台与报告处理
  lib/                         数据结构与共享逻辑
  recognition/                 OCR、图像匹配与媒体分析
  data/
    trace.sqlite               自有 SQLite 数据库
    uploads/                   你上传的照片、视频和录音
    derived/                   视频与 HEIC 的显示预览
    catalog-images/            100 张开放馆藏图
    recognition-index.npz      本地图像特征索引
    raw/                       官方原始元数据快照
    source-registry.json       18 项来源及实际接入状态
    knowledge-seed.json        59 条有出处的学习知识
    va-cache.json              V&A 限期缓存
  docs/KNOWLEDGE_SOURCES.md     学习知识的来源与边界
  .runtime/python-packages/    本地识别组件与 OCR 模型
  .env.example                 可选的本机配置样例
  启动Trace.command             macOS 一键启动
```

SQLite 是后台实际查询的数据库；馆藏记录、学习知识和知识全文索引使用独立表。原始 CSV、JSONL、知识种子和馆藏图片保留在同一目录，便于重新导入和核对出处。馆藏来源许可和缓存边界见 [DATA_SOURCES.md](DATA_SOURCES.md)。

备份个人档案时，先停止 Trace，再复制整个 `Trace` 文件夹或完整的 `data/` 目录。数据库运行期间可能同时存在 `trace.sqlite-wal` 和 `trace.sqlite-shm`，不要只复制单独一个数据库文件。

## 环境与启动

需要 Node.js 24 或更新版本，以及 Python 3.12。当前识别组件安装包面向 macOS Apple Silicon；换电脑或操作系统时，需要为对应平台重新安装 Python 组件。

这份交付目录已包含数据库和本地识别组件。一键启动器会寻找系统 Node，也会检查当前电脑的 Codex 捆绑 Node；如果 Trace 已在 5173 端口运行，只打开现有页面。缺少页面构建时，它会先构建再启动。

在终端中开发：

```sh
npm run dev
```

开发模式由 Vite 提供 5173 页面，本地后台运行在 5174。使用构建后的版本：

```sh
npm run build
npm start
```

需要重新导入现有资料包时：

```sh
npm run db:import
npm run db:inspect
```

`db:import` 将目录内的资料包写入 SQLite，不会重新下载整个外部数据库。下载或更新开放资料的脚本在 `scripts/data/`，其中 V&A 缓存必须继续遵守过期时间。

如果 `node_modules/` 缺失，先运行 `npm install`。Python 组件需要重装时，在 `Trace` 目录执行：

```sh
python3.12 -m pip install --target .runtime/python-packages -r recognition/requirements.txt
```

也可以在 `.env` 中设置 `TRACE_PYTHON` 为本机 Python 3.12 的完整路径。识别组件和模型的细节见 [recognition/README.md](recognition/README.md)。

## 可选的大模型与网页研究

没有 API 密钥时，本地上传、馆藏图像匹配、OCR、知识检索、补充、归档和导出可以运行；这不包含对库外作品的通用视觉理解。

需要通用视觉分析时，复制 `.env.example` 为 `.env`，在本机文件中填写 `OPENAI_API_KEY` 和 `OPENAI_MODEL`。所选模型需要支持图片输入；启用网页搜索时，还需要支持 Responses API 的 `web_search` 工具。

```dotenv
OPENAI_API_KEY=
OPENAI_MODEL=
OPENAI_WEB_SEARCH=true
```

密钥由服务端读取，不需要发到聊天里，也不要写进浏览器代码或提交到版本库。修改 `.env` 后重启 Trace。模型调用与网页搜索产生的费用由对应 API 账户承担。

已接入的模型流程分成三个环节：先检查实际上传画面，输出可见特征和未确认问题；再用这些线索检索本地知识库；最后依据检索到的条目生成学习解释并引用条目 ID。一般知识不能把特定作品的推测升级为“已核实”。实际模型能力、检索相关性和图片质量仍影响结果。没有配置密钥时不会假装已经运行这个流程；本次交付也没有完成真实云端模型调用验证。

## 让所有人使用 Trace（Run Trace for everyone）

完整版 Trace 可以公开给任何拿到链接的人使用：上传、AI 分析、爆炸图、补充笔记都在。网页放在 GitHub Pages（https://rs8793-ux.github.io/trace/ ），API 密钥只放在 Fly.io 上的 Trace 服务器里，网页和 GitHub 仓库里都没有密钥。

服务器以公开模式运行（`TRACE_PUBLIC=1`，见 `server/public.mjs`）：

- 只有 `TRACE_ALLOWED_ORIGINS` 里的网页能从浏览器调用它。
- 付费的 AI 工作有每日额度：每位访客 `TRACE_VISITOR_DAILY_CREDITS`（默认 10 张照片），全站 `TRACE_SITE_DAILY_CREDITS`（默认 60），爆炸图全站 `TRACE_SITE_DAILY_DRAWINGS`（默认 25）。同时最多处理 `TRACE_CONCURRENT_JOBS` 个，其余排队。额度在 `fly.toml` 的 `[env]` 里改。
- 每条 trace 只能由创建它的浏览器修改；所有人都能看到全部 trace（共享档案）。
- 拥有者用 `TRACE_OWNER_TOKEN` 登录（档案页底部的 “Owner sign-in”），可以修改一切、编辑学习档案，且不受额度限制。
- 上传的照片会被扶正并去掉位置、相机等元数据，文件名改成中性名称；视频和录音用 ffmpeg 去掉元数据。
- 给访客看的错误信息不包含文件路径、密钥或 API 账户详情（详情只写进服务器日志）。

### 第一次部署

需要：Fly.io 账户（需绑定付款卡；1 GB 常开机器约 $6.70/月，3 GB 存储约 $0.45/月，另加 API 用量）和 `flyctl`。

1. 准备起始资料库（艺术数据库 + 选定的报告，去掉本机路径、搜索记录和照片元数据）：

   ```bash
   ~/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 scripts/deploy/make_seed.py <报告 id 的前几位> [更多 id]
   ```

2. 登录并创建应用和存储卷（应用名要全球唯一；若改名，同时改 `fly.toml` 的 `app`）：

   ```bash
   fly auth login
   fly apps create trace-rs8793
   fly volumes create trace_data --region ewr --size 3 --app trace-rs8793 --yes
   ```

3. 在自己的终端里设置密钥（从 `.env` 只取 API 相关的行，不会显示在屏幕上），并生成拥有者密钥：

   ```bash
   grep -E '^(ANTHROPIC|OPENAI)_[A-Z_]+=.+' .env | fly secrets import --app trace-rs8793
   openssl rand -hex 24 > ~/.trace-owner-key && fly secrets set TRACE_OWNER_TOKEN="$(cat ~/.trace-owner-key)" --app trace-rs8793
   ```

   登录 Trace 时用 `pbcopy < ~/.trace-owner-key` 复制拥有者密钥。

4. 部署服务器，然后构建并发布网页：

   ```bash
   fly deploy
   npm run pages
   npm run pages:publish
   ```

以后改了服务器代码就再运行 `fly deploy`（资料库在存储卷里，不会被覆盖）；改了网页就再运行后两条。服务器日志：`fly logs`。

## 公开展示版（GitHub Pages）

只读展示版和完整版共用 `gh-pages` 分支，发布其中一个会替换另一个。只读展示版是：几份选定的报告、爆炸图和部件裁图，不能上传、补充或重新分析，也不连接任何 API 密钥。

更新步骤（Trace 需在本机运行）：

```bash
npm run showcase -- <报告 id 的前几位> [更多 id]
npm run showcase:publish
```

第一步构建 `dist/showcase`，从本机 Trace 复制所选报告；照片会被扶正、缩到最长边 1600 像素，并去掉相机和位置信息。第二步把它推送到 `gh-pages` 分支（每次整体替换）。本地预览：在 `dist/showcase` 构建后运行 `npx vite preview --base /trace/ --outDir dist/showcase`。

## 已验证的范围

`recognition/test-results.json` 记录了 8 项通过的回归检查（7 项媒体样例与 1 项候选选择规则）：

1. 同一幅馆藏图缩小并压缩为 JPEG。
2. 裁掉画面四周后的局部图。
3. 加入背景和透视变换的合成展厅照片。
4. 将一幅自画像从匹配库中留出，确认系统保持未匹配。
5. 合成的中英文展签，读取文字并匹配《麦田与柏树》。
6. 包含作品图的短视频，抽取三帧并生成预览。
7. 同一幅作品的 HEIC 文件，解码并生成预览。
8. 最高排名候选不满足判定条件时保持未匹配，不转而认定较低排名作品。

这些样例用于检查回归，不能代替真实展厅照片的泛化评估。反光、遮挡、极端角度、低照度和库外作品仍需继续测试；相似度分数也不是经过校准的识别概率。

可以重新运行：

```sh
npm run typecheck
npm test
npm run test:api
python3.12 recognition/test_engine.py
python3.12 scripts/data/validate-data.py
```

API 回归在独立临时数据库中检查上传、匹配、OCR、媒体预览、保存、英文补充、知识检索和权限边界，不修改个人档案。其通过结果不代表技法、字体或隐藏设备已获视觉识别准确率验证。
