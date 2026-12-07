#!/usr/bin/env python3
"""Trace local recognition. SIFT scores are retrieval scores, not probabilities."""
from __future__ import annotations
import argparse, contextlib, hashlib, json, math, os, pathlib, re, sys, time, unicodedata
from difflib import SequenceMatcher
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.runtime/python-packages'))
import cv2
import numpy as np
from PIL import Image, ImageOps
cv2.setNumThreads(2)
cv2.setRNGSeed(23)
Image.MAX_IMAGE_PIXELS = 60_000_000
try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except ImportError:
    pass


def load_image(path):
    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image).convert('RGB')
        if min(image.width, image.height) < 32:
            raise ValueError('图片分辨率过低，请上传至少 32×32 像素的图片。')
        if image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError('图片尺寸过大，请压缩到 6000 万像素以内。')
        return cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)


def features(image):
    height, width = image.shape[:2]
    ratio = min(1.0, 1280 / max(height, width))
    small = cv2.resize(image, (max(1, round(width * ratio)), max(1, round(height * ratio)))) if ratio < 1 else image
    points, descriptors = cv2.SIFT_create(nfeatures=1700, contrastThreshold=.025).detectAndCompute(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), None)
    xy = np.float32([p.pt for p in points]).reshape(-1, 2)
    return xy, descriptors, (small.shape[1], small.shape[0]), ratio


def load_catalog(path):
    data = json.loads(path.read_text())
    if isinstance(data, dict):
        data = data.get('items', data.get('artworks', data.get('records', [])))
    return [a for a in data if isinstance(a, dict) and a.get('id')]


def build_index(catalog, images, cache):
    files = []
    for artwork in catalog:
        ident = str(artwork['id'])
        if not re.fullmatch(r'[A-Za-z0-9_-]+', ident):
            continue
        path = next((images / f'{ident}{suffix}' for suffix in ['.jpg', '.jpeg', '.png', '.webp'] if (images / f'{ident}{suffix}').is_file()), None)
        if path:
            files.append((ident, path))
    signature = hashlib.sha256('|'.join(f'{ident}:{p.stat().st_size}:{p.stat().st_mtime_ns}' for ident, p in files).encode()).hexdigest()
    if cache.is_file():
        try:
            z = np.load(cache, allow_pickle=False)
            if str(z['signature']) == signature:
                return {ident: (z[f'p{i}'], z[f'd{i}'], tuple(z[f's{i}'])) for i, ident in enumerate(z['ids'].tolist())}
        except (OSError, ValueError, KeyError):
            pass
    index, arrays = {}, {'signature': np.array(signature), 'ids': np.array([], dtype='U100')}
    for ident, path in files:
        try:
            xy, desc, size, _ = features(load_image(path))
            if desc is None or len(desc) < 8:
                continue
            i = len(index)
            index[ident] = xy, desc, size
            arrays.update({f'p{i}': xy, f'd{i}': desc, f's{i}': np.array(size)})
        except (OSError, ValueError, cv2.error):
            continue
    arrays['ids'] = np.array(list(index), dtype='U100')
    cache.parent.mkdir(parents=True, exist_ok=True)
    temporary = cache.with_name(cache.name + f'.{os.getpid()}.tmp')
    with temporary.open('wb') as stream:
        np.savez_compressed(stream, **arrays)
    os.replace(temporary, cache)
    return index


def match_visual(image, index):
    query_xy, query_desc, (qw, qh), _ = features(image)
    if query_desc is None or len(query_desc) < 8:
        return []
    candidates = []
    for ident, (ref_xy, ref_desc, (rw, rh)) in index.items():
        matcher = cv2.FlannBasedMatcher(dict(algorithm=1, trees=4), dict(checks=40))
        pairs = matcher.knnMatch(ref_desc, query_desc, k=2)
        good = [p[0] for p in pairs if len(p) == 2 and p[0].distance < .70 * p[1].distance]
        if len(good) < 8:
            continue
        src = np.float32([ref_xy[m.queryIdx] for m in good]).reshape(-1, 1, 2)
        dst = np.float32([query_xy[m.trainIdx] for m in good]).reshape(-1, 1, 2)
        transform, mask = cv2.findHomography(src, dst, cv2.RANSAC, 4.0)
        if transform is None or mask is None:
            continue
        inliers = int(mask.sum())
        match_ratio = inliers / len(good)
        if inliers < 8 or match_ratio < .35:
            continue
        dst_good = dst[mask.ravel().astype(bool)].reshape(-1, 2)
        spread = np.ptp(dst_good, axis=0) / [qw, qh]
        corners = cv2.perspectiveTransform(np.float32([[0, 0], [rw, 0], [rw, rh], [0, rh]]).reshape(-1, 1, 2), transform).reshape(-1, 2)
        area = abs(float(cv2.contourArea(corners))) / (qw * qh)
        if not np.isfinite(corners).all() or not cv2.isContourConvex(corners) or area < .01 or area > 25 or min(spread) < .055:
            continue
        accepted = bool(inliers >= 14 and match_ratio >= .5 and min(spread) >= .10)
        similarity = round(min(.99, (1 - math.exp(-inliers / 30)) * (.65 + .35 * match_ratio)), 4)
        candidates.append({'id': ident, 'method': 'sift_homography', 'similarity': similarity, 'inliers': inliers, 'matchRatio': round(match_ratio, 4), 'accepted': accepted, 'corners': (corners / [qw, qh]).round(5).tolist(), 'reason': f'{inliers} 个局部特征通过几何一致性检查；该数值是相似检索分数，不是识别概率。'})
    candidates.sort(key=lambda x: (x['accepted'], x['inliers'], x['similarity']), reverse=True)
    if len(candidates) > 1 and candidates[0]['inliers'] < candidates[1]['inliers'] * 1.35:
        candidates[0]['accepted'] = False
        candidates[0]['reason'] += '前两项接近，需要用户确认。'
    return candidates[:5]


def run_ocr(image):
    import onnxruntime
    onnxruntime.disable_telemetry_events()
    from rapidocr import RapidOCR
    with contextlib.redirect_stdout(sys.stderr):
        engine = RapidOCR(params={'Global.log_level': 'critical', 'EngineConfig.onnxruntime.intra_op_num_threads': 2, 'EngineConfig.onnxruntime.inter_op_num_threads': 2, 'EngineConfig.onnxruntime.use_coreml': False})
        result = engine(image)
    height, width = image.shape[:2]
    if result.txts is None:
        return []
    rows = []
    for text, score, box in zip(result.txts, result.scores, result.boxes):
        if float(score) < .65:
            continue
        polygon = np.asarray(box) / [width, height]
        rows.append({'text': str(text), 'similarity': round(float(score), 4), 'box': polygon.clip(0, 1).round(5).tolist()})
    return rows[:120]


def normalized(text):
    return re.sub(r'[^\w\u4e00-\u9fff]', '', unicodedata.normalize('NFKC', str(text)).casefold())


def match_text(rows, catalog):
    strings = [normalized(r['text']) for r in rows]
    combined = ''.join(strings)
    matches = []
    for artwork in catalog:
        best, matched_title = 0.0, ''
        for title in [artwork.get('title', ''), artwork.get('titleZh', ''), *(artwork.get('aliases', []) or [])]:
            title = normalized(title)
            if len(title) < 4:
                continue
            score = 1.0 if title in combined else max((SequenceMatcher(None, title, line).ratio() for line in strings if min(len(line), len(title)) >= 5), default=0)
            if score > best:
                best, matched_title = score, title
        if best < .72:
            continue
        artist = normalized(artwork.get('artist', ''))
        artist_seen = bool(artist and len(artist) >= 5 and (artist in combined or any(word in combined for word in re.findall(r'[a-z]{5,}', str(artwork.get('artist', '')).lower()))))
        matches.append({'id': artwork['id'], 'method': 'ocr_title', 'similarity': round(best, 4), 'accepted': best >= .95, 'artistSeen': artist_seen, 'reason': '展签文字与本地资料库中的作品名匹配。OCR 文字仍可在报告中确认。'})
    matches.sort(key=lambda x: (x['similarity'], x['artistSeen']), reverse=True)
    if len(matches) > 1 and matches[0]['similarity'] == matches[1]['similarity'] and not matches[0]['artistSeen']:
        matches[0]['accepted'] = False
    return matches[:5]


def choose_match(visual_matches, text_matches):
    # A lower-ranked candidate cannot override a rejection caused by top-candidate ambiguity.
    visual = visual_matches[0] if visual_matches else None
    if visual and visual.get('accepted'):
        return visual
    ocr = text_matches[0] if text_matches else None
    return ocr if ocr and ocr.get('accepted') else None


def color_name(rgb):
    hsv = cv2.cvtColor(np.uint8([[rgb]]), cv2.COLOR_RGB2HSV)[0, 0]
    h, s, v = (float(x) for x in hsv)
    if v < 45: return '近黑色'
    if s < 30: return '浅灰色' if v > 175 else '灰色'
    if h < 10 or h > 170: return '红色'
    if h < 25: return '橙褐色'
    if h < 38: return '黄色'
    if h < 80: return '绿色'
    if h < 100: return '蓝绿色'
    if h < 135: return '蓝色'
    return '紫色'


def describe_pixels(image, match):
    height, width = image.shape[:2]
    ox = oy = 0
    region = image
    mask = np.ones((height, width), dtype=np.uint8) * 255
    scope = 'uploaded_image'
    if match and match.get('accepted') and match.get('corners'):
        corners = np.asarray(match['corners']) * [width, height]
        if np.isfinite(corners).all() and np.max(np.abs(corners)) < 100 * max(width, height):
            x0, y0 = np.maximum(0, corners.min(axis=0)).astype(int)
            x1, y1 = np.minimum([width, height], corners.max(axis=0)).astype(int)
            if x1 - x0 > width * .1 and y1 - y0 > height * .1:
                candidate_mask = np.zeros((y1 - y0, x1 - x0), dtype=np.uint8)
                cv2.fillConvexPoly(candidate_mask, np.rint(corners - [x0, y0]).astype(np.int32), 255)
                if cv2.countNonZero(candidate_mask) >= 100:
                    ox, oy = x0, y0
                    region = image[y0:y1, x0:x1]
                    mask = candidate_mask
                    scope = 'matched_artwork_polygon'
    rh, rw = region.shape[:2]
    small = cv2.resize(region, (192, 192))
    selected = cv2.resize(mask, (192, 192), interpolation=cv2.INTER_NEAREST) > 0
    # Exclude the mask boundary so gallery-wall edges do not become texture observations.
    interior = cv2.erode(selected.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    if interior.sum() < 50:
        interior = selected
    rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
    eligible = rgb[interior].astype(np.float32)
    pixels = eligible[::max(1, len(eligible) // 12000)]
    _, labels, colors = cv2.kmeans(pixels, 5, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, .3), 3, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.ravel(), minlength=5)
    order = np.argsort(counts)[::-1]
    palette = []
    for k in order:
        color = colors[k].round().astype(int).clip(0, 255).tolist()
        palette.append({'hex': '#' + ''.join(f'{v:02x}' for v in color), 'rgb': color, 'name': color_name(color), 'share': round(float(counts[k] / counts.sum()), 3)})
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32)
    gradient = cv2.magnitude(cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1))
    cells = []
    for y in range(3):
        for x in range(3):
            y0, x0 = 12 + y * 56, 12 + x * 56
            bounds = (slice(y0, y0 + 56), slice(x0, x0 + 56))
            valid = interior[bounds]
            if valid.sum() < 16:
                continue
            yy, xx = np.where(valid)
            cells.append({'x': (x0 + float(xx.mean())) / 192, 'y': (y0 + float(yy.mean())) / 192, 'brightness': float(gray[bounds][valid].mean()), 'edges': float(gradient[bounds][valid].mean())})
    if not cells:
        yy, xx = np.where(interior)
        cells = [{'x': float(xx.mean()) / 192, 'y': float(yy.mean()) / 192, 'brightness': float(gray[interior].mean()), 'edges': float(gradient[interior].mean())}]
    bright = max(cells, key=lambda c: c['brightness']); dark = min(cells, key=lambda c: c['brightness']); texture = max(cells, key=lambda c: c['edges'])
    dominant = palette[0]
    distances = np.sum((rgb.astype(np.float32) - np.asarray(dominant['rgb'])) ** 2, axis=2)
    distances[~interior] = np.inf
    yy, xx = np.unravel_index(np.argmin(distances), distances.shape)
    scope_note = '已按几何匹配的作品多边形限定取样，排除外部展墙；表框或作品边缘仍需结合原图判断。' if scope == 'matched_artwork_polygon' else '未取得可靠作品边界，统计针对整张上传图，可能包含展墙或背景。'
    def annotation(title, note, cell, short):
        return {'title': title, 'label': title, 'short': short, 'note': note, 'x': round((ox + cell['x'] * rw) / width, 5), 'y': round((oy + cell['y'] * rh) / height, 5), 'evidence': 'observed', 'reason': scope_note + ' 这是像素与边缘统计，不据此鉴定画材或制作步骤。'}
    annotations = [
        annotation('主要色块', f"取样中，{dominant['name']}约占 {round(dominant['share'] * 100)}%。这是照片的颜色统计，现场光线与拍摄白平衡可能影响结果。", {'x': xx / 192, 'y': yy / 192}, f"{dominant['name']}约占取样像素的 {round(dominant['share'] * 100)}%。"),
        annotation('较亮的区域', '这个区域的平均亮度高于其余取样区域。可以对照周围，观察它怎样吸引视线。', bright, '局部亮度较高，可以继续观察视觉焦点。'),
        annotation('细节密集处', '这里检测到较密集的明暗边缘。放大后可继续确认这些细节来自笔触、材质、轮廓还是图像噪声。', texture, '局部明暗边缘较密集，适合放大观察。'),
        annotation('较深的色块', '这里是取样中较暗的区域。可以和亮部一起比较画面的明暗组织，不据此推断真实光源。', dark, '与亮部对照，观察画面的明暗组织。'),
    ]
    return {'palette': palette, 'annotations': annotations, 'contrast': round(float(gray[interior].std()), 2), 'region': {'x': ox / width, 'y': oy / height, 'width': rw / width, 'height': rh / height}, 'analysisScope': scope, 'scopeNote': scope_note, 'maskedFraction': round(float(selected.mean()), 4), 'method': 'pixel_palette_and_local_gradient'}


def sample_video(path, index, preview_dir):
    capture = cv2.VideoCapture(str(path))
    if not capture.isOpened():
        raise ValueError('视频无法解码，请使用 MP4、MOV 或 WebM 格式。')
    total = max(0, int(capture.get(cv2.CAP_PROP_FRAME_COUNT)))
    fps = max(1.0, float(capture.get(cv2.CAP_PROP_FPS)))
    duration = total / fps
    frames = []
    for fraction in [.1, .5, .9]:
        position = min(max(0, total - 1), round(max(0, total - 1) * fraction))
        capture.set(cv2.CAP_PROP_POS_FRAMES, position)
        ok, image = capture.read()
        if not ok:
            continue
        matches = match_visual(image, index)
        best = matches[0] if matches else None
        frames.append((image, matches, {'timeSec': round(position / fps, 2), 'matchedId': best['id'] if best and best['accepted'] else None, 'similarity': best['similarity'] if best else 0}))
    capture.release()
    if not frames:
        raise ValueError('未能读取视频帧，请重新导出为 MP4 后上传。')
    selected = max(frames, key=lambda f: ((f[1][0]['accepted'], f[1][0]['inliers']) if f[1] else (False, 0)))
    preview_dir.mkdir(parents=True, exist_ok=True)
    ident = hashlib.sha256(f'{path.resolve()}:{path.stat().st_size}:{path.stat().st_mtime_ns}'.encode()).hexdigest()[:24]
    preview_path = preview_dir / f'{ident}.jpg'
    cv2.imwrite(str(preview_path), selected[0], [cv2.IMWRITE_JPEG_QUALITY, 90])
    return selected[0], selected[1], {'durationSec': round(duration, 2), 'sampledFrames': [f[2] for f in frames], 'previewPath': str(preview_path.resolve()), 'method': 'three_static_frames', 'limitation': '仅分析三个采样静态帧，不代表完整理解互动、时序、延迟或传感器。'}


def analyze(args):
    start = time.monotonic()
    catalog = load_catalog(args.catalog)
    index = build_index(catalog, args.images, args.cache)
    video = None
    if args.image.suffix.lower() in {'.mp4', '.mov', '.webm', '.m4v', '.avi'}:
        image, visual_matches, video = sample_video(args.image, index, ROOT / 'data/video-previews')
    else:
        image = load_image(args.image)
        visual_matches = match_visual(image, index)
    rows, warnings = [], []
    if not args.no_ocr:
        try: rows = run_ocr(image)
        except Exception as error: warnings.append('本地文字识别失败：' + str(error))
    text_matches = match_text(rows, catalog)
    match = choose_match(visual_matches, text_matches)
    role = '展签' if len(rows) >= 3 and sum(len(r['text']) for r in rows) >= 25 else '整体'
    preview = video['previewPath'] if video else None
    if args.image.suffix.lower() in {'.heic', '.heif'}:
        target = ROOT / 'data/image-previews'
        target.mkdir(parents=True, exist_ok=True)
        ident = hashlib.sha256(f'{args.image.resolve()}:{args.image.stat().st_size}:{args.image.stat().st_mtime_ns}'.encode()).hexdigest()[:24]
        converted = target / f'{ident}.jpg'
        cv2.imwrite(str(converted), image, [cv2.IMWRITE_JPEG_QUALITY, 92])
        preview = str(converted.resolve())
    return {'ok': True, 'engine': 'rapidocr-cpu+sift-homography', 'image': {'width': image.shape[1], 'height': image.shape[0], 'previewPath': preview}, 'role': role, 'ocr': rows, 'matches': visual_matches, 'ocrMatches': text_matches, 'match': match, 'visual': describe_pixels(image, match), 'indexedImages': len(index), 'previewPath': preview, 'video': video, 'warnings': warnings, 'elapsedMs': round((time.monotonic() - start) * 1000), 'scoreMeaning': 'similarity 是启发式相似检索分数，不是经过校准的识别概率。'}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', type=pathlib.Path, required=True)
    parser.add_argument('--catalog', type=pathlib.Path, default=ROOT / 'data/catalog.json')
    parser.add_argument('--images', type=pathlib.Path, default=ROOT / 'data/catalog-images')
    parser.add_argument('--cache', type=pathlib.Path, default=ROOT / 'data/recognition-index.npz')
    parser.add_argument('--no-ocr', action='store_true')
    args = parser.parse_args()
    try:
        with contextlib.redirect_stdout(sys.stderr): result = analyze(args)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
    except Exception as error:
        print(json.dumps({'ok': False, 'error': str(error)}, ensure_ascii=False))
        return 1
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
