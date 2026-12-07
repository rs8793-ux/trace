# Trace 本地识别

识别在本机执行，不需要 OpenAI 密钥。当前实现包括：

- RapidOCR / PP-OCRv6：读取中文、英文展签。
- OpenCV SIFT + RANSAC：把上传图、局部或透视图与本地开放馆藏图库比对。
- 真实像素统计：主要色块、较亮/较暗区域、边缘密集区域。高可靠几何匹配时，统计限定在作品多边形中，排除外部展墙；标注坐标仍对应原上传图。未知作品全图统计并明确可能包含背景。它不能鉴定画材或断言制作步骤。
- MP4、MOV、WebM：分析约 10%、50%、90% 位置的三个静态帧，保存一张预览。它不能确定交互延迟或传感器。
- HEIC/HEIF：本地解码，另存 JPEG 供浏览器预览。

## 环境

Python 3.12。组件与模型已安装在本项目 `.runtime/python-packages`，其中 OCR 模型约 31 MB。当前安装是 macOS Apple Silicon 版；换到其他平台时，应重新安装 requirements 对应的二进制包。

启动器优先使用 `TRACE_PYTHON`，其次 `.runtime/python/bin/python3`，再使用当前机器的 Codex 捆绑 Python；其他机器会退回 `python3`。

重新安装组件：

```sh
python3.12 -m pip install --target .runtime/python-packages -r recognition/requirements.txt
```

ONNX Runtime 遥测通过 `disable_telemetry_events()` 关闭。推理固定使用 CPU，不调用系统 Apple Vision。

## Node 调用

```js
import {analyzeMedia} from './recognition/engine.mjs';
const result = await analyzeMedia('/absolute/path/to/upload.jpg', {ocr: true});
```

文件路径作为独立参数传入 Python，不经过 shell。最长执行 120 秒，stdout 只包含一条 JSON，stderr 限制为最后 6000 字符以便诊断。

主要输出：

```text
ok, engine, image:{width,height}, role
ocr:[{text,similarity,box:[[x,y],...]}]
matches:[{id,method,similarity,inliers,matchRatio,accepted,corners,reason}]
ocrMatches:[{id,method,similarity,accepted,artistSeen,reason}]
match: 候选或 null
visual:{palette:[{hex,rgb,name,share}],annotations:[{x,y,label,note,evidence,reason}],contrast,region,method}
previewPath: 视频或 HEIC 的 JPEG 预览路径，其他情况为 null
video:{durationSec,sampledFrames,previewPath,method,limitation} 或 null
indexedImages, warnings, elapsedMs, scoreMeaning
```

`similarity` 是启发式相似检索分数，不是经过校准的识别概率。视觉候选需要足够多的局部特征通过几何检查；多个接近候选会保持未确认。未匹配的作品不会得到虚构作者或年代。

图录读自 `data/catalog.json`，图像读自 `data/catalog-images/<id>.jpg`。索引保存在 `data/recognition-index.npz`；图像目录内容改变后自动重建。

## 验证

```sh
python3.12 recognition/test_engine.py
```

测试覆盖缩放压缩、裁剪、合成透视、留出的未知作品、合成中英文展签、视频抽帧、HEIC 和歧义候选选择；同时检查作品多边形排除合成展墙、标注点位于作品内、未知边界保持全图说明。结果保存在 `recognition/test-results.json`。这些测试验证功能回归，不代表真实展厅总体准确率。
