# **Trace — 交互装置拆解与教学工作台（交接包）**

这份工程包是基于 12 月 9 日课上讨论重新整理的 Trace 完整代码与资产包，已经把界面、交互、3D 剖面模型和上传扫描流程收束到可以直接演示、也可以继续交给 Claude 开发的状态。

在开始运行前，可以先打开 [docs/screenshots](docs/screenshots) 浏览当前版本的 6 张高清运行画面。

---

## 一、这个版本做了哪些核心调整

对照 12 月 9 日课上确认的方向，这版改动集中在五件事：

1. **聚焦交互装置，去掉油画模块**：收窄为专门拆解交互装置（Interactive Installations）的工具，保留 3 件具备完整 3D 剖面模型的作品（`01 Particle Mirror Installation`、`02 Unsupervised · MoMA`、`03 Suspended Mesh Projection`），清除原有油画示例与绘画滤镜。
2. **用 Tripo 3D 资产重做 360° 可旋转爆炸剖面**：用 7 件模块化 Tripo 3D PBR 模型（观众、深度相机、FPGA 控制板、模块化 LED 箱体、2U GPU 服务器、吊顶激光投影仪）替换了原来的几何拼块，像搭积木一样在 Three.js 中组合。在 MoMA 案例里，推翻投影仪假设后，3D 与 2D 剖面会同步切换为 6×6 LED 墙与 2U GPU 服务器。
3. **重做右侧内置教学助手（`Understand` 与 `Build`）**：删掉原来繁琐的多重 Tab 切换、底部控制条与冗长备注卡片，顶栏只保留 `Photo · Exploded · 3D` 唯一一组视图切换。右侧改为围绕「学明白怎么做的（`Understand`）」和「按手头硬件复刻出来（`Build`）」设计的引导式教学面板，每一步都能直接操作左侧 3D 舞台（如拔掉深度相机断粒子流、0.7 米无影测试改判），`Build` 模式内嵌可随光标交互的迷你预览画布与可复制的起步代码，底部悬浮提问框会自动关联当前选中的部件。
4. **补全 `Analyze installation` 实时扫描分析流**：点右上角 `+ Analyze installation` 后可拖入现场照片或选用 3 组装置样本，在工作台内直接展开光学扫描动效、空间标注、步骤计时与单步现场核对题（支持随时点击方块 `Stop` 中断），答完后直接进入 3D 剖面。
5. **切换为 Vercel Geist 浅色颜色系统**：去掉花哨渐变与密集分割线，改用 `#FAFAFA` 画布、`#FFFFFF` 悬浮纸面、`#171717` 主墨配合 Geist Blue (`#0070F3`)、Amber (`#A35200`) 与 Green (`#107D32`) 语义色，桌面端与 390px 移动端均已完成适配。

---

## 二、在你的 Mac 上 3 秒运行（不需要先装依赖）

工程包内已经放好预构建产物（`dist/`）和零依赖本地服务（`server/index.mjs`），**不需要先跑 `npm install`** 就能直接体验完整版（支持 Node 18 及以上任意版本：Node 22.5+ 自动用内置 SQLite，Node 18–21 自动用本地 JSON 文件持久化）。

### 方式 1：双击启动（推荐第一次看效果）

1. 解压本文件夹到你的 Mac 本地目录（例如「桌面」或「文稿」）。
2. 在 Finder 中找到 `Start-Trace.command`，**右键点击 → 选择「打开」**（从网络下载的 `.zip` 解压后，macOS 初次双击可能弹出安全确认，右键选「打开」即可放行）。
3. 终端会自动启动本地服务并弹出默认浏览器，打开 `http://127.0.0.1:4310/`。
4. 体验完后，在终端窗口按 `Control + C` 即可停止服务。

### 方式 2：终端 2 行命令启动（100% 不受弹窗影响）

打开 Mac 的「终端（Terminal）」，输入 `cd `（注意后面有空格），把解压后的文件夹拖进终端窗口并回车，然后运行：

```bash
node server/index.mjs
```

看到 `Trace local server running at http://127.0.0.1:4310` 后，用浏览器打开 `http://127.0.0.1:4310/` 即可。

> **如果提示 `command not found: node`**：去 [nodejs.org](https://nodejs.org/) 下载安装 macOS LTS 版 Node.js（或运行 `brew install node`），安装完成后重开终端即可。

---

## 三、怎么让你的 Claude 直接看懂并完全接手

这个仓库根目录专门为 Claude 写好了完整的工程与设计说明书 [CLAUDE.md](CLAUDE.md)（Claude Code 打开目录时会自动读取），并在 [docs/HANDOVER-AND-ROADMAP.md](docs/HANDOVER-AND-ROADMAP.md) 里写清了接下来的扩展路线。

**用 Claude Code（或 Cursor / Claude Desktop）打开本文件夹后，直接把下面这段话发给它：**

```text
请先完整阅读根目录的 CLAUDE.md 和 docs/HANDOVER-AND-ROADMAP.md，并查看 docs/screenshots/ 里的 6 张界面截图，理解 Trace 的产品定位、Vercel Geist 颜色与布局约束、Tripo 3D 组装方式以及本地 API 结构。读完后先用简洁的语言告诉我你对这个项目的理解，然后等待我给你下一步修改需求。
```

当你让 Claude 改界面或加功能时，可以随时提醒它遵守 `CLAUDE.md` 第 4 节的视觉与交互约束（不要加回紫色渐变、不要堆多余的 Tab 和 1px 分割线、所有界面文案集中写在 `src/copy.ts`）。

---

## 四、周五 Final 演示建议动线（2 分钟讲清产品价值）

如果周五学校 Final 需要现场演示，可以顺着下面 5 个动作展示，节奏最稳：

1. **目录页（`Installations`）**：展示 3 件聚焦交互装置的研究条目，点进 `Particle Mirror Installation`。
2. **理解原理（`Understand`）**：左侧 3D 默认聚焦 `B1 Depth camera`，点右侧第 01 步的 `Unplug B1 to test the feed`，观众可以立刻看到 3D 屏幕粒子熄灭、红外探测锥消失，顶部弹出带 `Undo` 的实时回执。
3. **跟着复刻（`Build`）**：切到右侧 `Build`，在 `MacBook webcam $0` / `iPhone LiDAR $0` / `Depth camera $150` 之间切换，直接在迷你画布里移动鼠标演示光流效果，再展开起步代码并点 `Copy`。
4. **证据可证伪（`Unsupervised · MoMA`）**：从顶栏下拉切换到 `Unsupervised`，点第 02 步 `Test the shadow at 0.7 meters`，触发无影测试改判，现场演示 3D 模型从吊顶投影仪实时切换成 6×6 LED 模组墙与 2U GPU 服务器，再切到 `Exploded` 展示 2D 建筑剖面图同步更新。
5. **上传新装置（`Analyze installation`）**：点右上角 `+ Analyze installation`，选 `Fluid wall` 样本点 `Analyze`，展示工作台内实时光学扫描、空间标注与单步现场核对，选完 `No shadow (emissive LED)` 后直接落入新生成的 3D 剖面。

---

## 五、修改代码与上线部署

### 本地开发模式（改代码实时热更新）

如果你或你的 Claude 需要修改前端代码，先安装一次依赖：

```bash
npm install
```

开发时开两个终端窗口：

```bash
# 窗口 1：启动后端 API 服务（端口 4310）
npm run server

# 窗口 2：启动 Vite 前端热更新（端口 5173，已配置 /api 代理到 4310）
npm run dev
```

改完后运行 `npm run build` 更新 `dist/`，之后再次运行 `npm start` 或 `Start-Trace.command` 就会使用最新版。

### 解决旧版线上加载慢：部署到 Vercel 或 Cloudflare Pages

课上提到旧版部署在 GitHub Pages + Fly.io 时有较长冷启动等待。本版前端内置了完整的本地离线回退（`src/api.ts`），**可以直接作为一个纯静态站点部署到 Vercel 或 Cloudflare Pages**，享受全球 CDN 加速且无后端休眠前摇：

1. 把本文件夹推到你的 GitHub 仓库。
2. 在 [vercel.com](https://vercel.com/) 或 Cloudflare Pages 导入仓库：
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. 如果后续接入了真实大模型 API（见 [CLAUDE.md](CLAUDE.md) 第 6 节），再把 `server/index.mjs` 部署到 Fly.io / Railway / Render（环境变量 `HOST=0.0.0.0`，`PORT=4310`）即可。

### 当前线上地址：GitHub Pages

现在线上版本是纯静态站点，网址为 https://rs8793-ux.github.io/trace/ 。网站没有后端，所以每位访客看到的都是 3 件初始作品，他们的改动刷新后就会恢复。改完代码后，用一条命令重新构建并发布：

```bash
npm run deploy:pages
```

它会以 `/trace/` 为路径前缀构建到 `dist-pages/`，然后推到 `gh-pages` 分支。如果只想构建、不发布，运行 `npm run build:pages`。代码里凡是以 `/` 开头的图片、模型或接口地址，都要用 `src/base.ts` 里的 `withBase()` 包一层，否则在 `/trace/` 下会找不到文件。

旧版（带 Claude 分析和 AI 画图的 AI agent）保存在 GitHub 分支 `old-ai-version`（源码）和 `old-ai-version-site`（当时的网站）里，随时可以取回。

---

## 六、常见问题排查

- **想恢复最干净的初始 3 件演示作品**：停止服务后，删除 `data/trace.db`（或 `data/trace-store.json`）再重新启动，服务会自动从 `data/seed-works.json` 重建初始数据。
- **提示端口 `4310` 被占用**：可以临时换端口启动，例如 `PORT=4320 node server/index.mjs`，然后打开 `http://127.0.0.1:4320/`。
- **想单独检查通用组件在不同主题下的状态**：访问 `http://127.0.0.1:4310/?workbench=1`。
