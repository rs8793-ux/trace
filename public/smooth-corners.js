/* smooth-corners.js：iOS / macOS 式连续曲率圆角（丝滑圆角、squircle），网页里默认就用。
   冲 2026-10-08 定，2026-10-14 升级：以后做开发，圆角一律用丝滑圆角；嵌套圆角必须同心。

   ── 怎么接入 ──
   一行：在页面的 head 里加一个 script 标签，src 写 smooth-corners.js（放 body 末尾也行），或把整个文件内联。
   CSS 照常写设计稿上的 border-radius（按 Figma 里的数值写），不用写别的。之后动态出现的元素也会自动处理。
   chong-ui-kit 的 kit.js、portfolio-kit 的作品集起始项目已经自带，不用再引。

   ── 它做了什么 ──
   - 标准：Figma「corner smoothing 60%」（和 Apple 的连续曲率圆角一致：弯曲从直边上 1.6 倍半径处开始，曲率连续）。
   - 支持 CSS corner-shape 的浏览器（Chrome / Edge 139+）：给元素加 corner-shape: superellipse(k)，半径乘 m。
     k、m 是用数值拟合找的（拟合脚本 smooth-corners-fit.py）：平滑 60% 时 k = 1.32、m = 1.197，
     和 Figma 曲线的最大偏差 0.0044 倍半径（半径 40px 时 0.18px）。旧版的 squircle × 1.8 偏差是它的 3 倍多。
   - 空间不够时和 Figma 一样自动降低平滑度。
   - 圆形保持正圆。胶囊（2026-10-14 改）用 Apple 的连续胶囊 Capsule(style: .continuous)：两端不是正半圆，
     直边进入端头有一段平滑过渡。CSS 里写成每个角的椭圆圆角（长边方向约 1.085r，短边方向 r）+ superellipse(1.06)，
     和 Apple 的路径最大偏差 0.0074r；SVG 用 SmoothCorners.capsule 画精确路径。（Figma 60% 的胶囊是正半圆，和 Apple 不同。）
   - 嵌套同心：子元素贴着父元素的角（离父元素边的距离小于父元素圆角）、且设计稿满足「内圆角 = 外圆角 − 间距」时，
     子元素的曲线跟父元素同一形状，半径按「父元素实际半径 − 间距」重算，放大后内外仍然平行。
     父元素是正圆或胶囊时，子元素也保持正圆。
   - 不支持 corner-shape 的浏览器（Safari、Firefox）：保持普通圆角，不用 clip-path 兜底。
     理由：普通圆角和 Figma 60% 曲线的位置偏差只有 0.0125 倍半径（半径 40px 时 0.5px），差在曲率不在轮廓；
     clip-path 会裁掉阴影、描边外沿和焦点框，还要逐个元素跟着尺寸重算，代价远大于收益。

   ── 怎么排除 ──
   在元素或祖先元素上加 data-no-squircle：里面全部保持原样（比如作品集里要原样还原的非平滑圆角设计稿）。
   作品集的设计稿边界 <pf-design> 里面一律不处理（冲 2026-10-14：设计稿原样还原）。设计稿本身就是连续曲率圆角时，
   在它自己的样式里写 corner-shape: superellipse(1.32)，border-radius 乘 1.197（等于 Figma 平滑 60%），不靠这个脚本。

   ── SVG ──
   - <rect x y width height rx data-squircle> 会被自动换成同位置的 <path>（class、fill、stroke 等属性都保留）。
     data-squircle="0.8" 可以指定平滑度，默认 0.6。rx 不写就是 0。
   - 自己算路径：SmoothCorners.path(宽, 高, 圆角, 平滑度=0.6) 返回 SVG 路径字符串，在 (0,0) 起画；
     圆角可以是数字，或 [左上, 右上, 右下, 左下]。哪个浏览器都能用（比如 Safari 里要精确形状的大图形就用它）。
   - Apple 原样的连续曲率：SmoothCorners.apple(宽, 高, 圆角, x, y) 和 SmoothCorners.capsule(宽, 高, x, y)，
     是 SwiftUI RoundedRectangle / Capsule(style: .continuous) 的路径逐点移植（宽高相等时 capsule 返回正圆）。
     带 data-squircle 的 SVG rect 如果 rx ≥ 短边一半，自动换成 capsule 路径。
   - SmoothCorners.refresh()：强制重算全页（一般不用，改了 class、尺寸、新增元素都会自动处理）。
     尺寸变了只重算这个元素和贴着它的那层子元素，输出不变不写样式（2026-10-18）；改 class、新增元素、窗口变化才整棵重算。
   - SmoothCorners.params(平滑度) 返回 { k, m }；SmoothCorners.smoothing 是当前默认平滑度。

   ── 同心检查（开发时用）──
   在 <html> 上加 data-squircle-check，或网址加 ?squircle-check，或运行 SmoothCorners.check()：
   页面上父子都有圆角、子元素贴着父元素的角，而「内圆角 ≠ 外圆角 − 间距」（差超过 1px）时，控制台给出警告，
   写明元素、现在的值和应该改成多少。SmoothCorners.check() 同时返回问题列表。不支持 corner-shape 的浏览器里也能查。

   ── 其他环境 ──
   - 全页平滑度：<html data-squircle-smoothing="0.6">。
   - Figma 抓取（网址带 ?figma，作品集的抓取页就是）：不处理，元素保持设计稿圆角，进 Figma 后是普通圆角，
     在 Figma 里给图层设 corner smoothing 60% 即可。SVG 的 data-squircle 照常换成路径（路径进 Figma 是矢量）。
   - 打印和 Chrome 导出 PDF：平滑圆角保留，是矢量（PDF 里是贴合 superellipse 的裁剪路径，2026-10-14 实测）。
     脚本在 beforeprint 时同步处理一遍；自己用 Playwright 的 page.pdf 时，打印前先运行 SmoothCorners.refresh()。

   SVG 路径算法移植自 figma-squircle（https://github.com/phamfoo/figma-squircle ，MIT，Copyright (c) 2021 Tien Pham），
   其算法源自 Figma 博客 Desperately seeking squircles 和 MartinRGB 的 Figma_Squircles_Approximation。 */
(function () {
  if (window.SmoothCorners) return;   // 引了两次时只跑一份
  var root = document.documentElement;
  var DEFAULT_S = parseFloat(root.getAttribute('data-squircle-smoothing'));
  if (!(DEFAULT_S >= 0)) DEFAULT_S = 0.6;

  // ── 拟合表：平滑度 s → superellipse(k)、半径倍数 m（smooth-corners-fit.py，最大偏差都在 0.007 倍半径以内）
  var TABLE = [[0, 1, 1], [0.1, 1.0104, 1.0059], [0.2, 1.0314, 1.0161], [0.3, 1.0693, 1.0360], [0.4, 1.1264, 1.0686],
    [0.5, 1.2088, 1.1197], [0.6, 1.3225, 1.1971], [0.7, 1.4746, 1.3129], [0.8, 1.6690, 1.4823], [1.0, 1.7996, 1.6488]];
  function params(s) {
    s = Math.max(0, Math.min(1, +s || 0));
    for (var i = 1; i < TABLE.length; i++) {
      if (s <= TABLE[i][0]) {
        var a = TABLE[i - 1], b = TABLE[i], t = (s - a[0]) / (b[0] - a[0]);
        return { k: a[1] + (b[1] - a[1]) * t, m: a[2] + (b[2] - a[2]) * t };
      }
    }
    return { k: TABLE[TABLE.length - 1][1], m: TABLE[TABLE.length - 1][2] };
  }

  // ── SVG 路径：移植自 figma-squircle（MIT）
  function cornerParams(R, s, budget) {
    var p = (1 + s) * R;
    if (R > 0) { s = Math.max(0, Math.min(s, budget / R - 1)); p = Math.min(p, budget); }
    var rad = Math.PI / 180, arc = 90 * (1 - s);
    var arcLen = Math.sin(arc / 2 * rad) * R * Math.SQRT2;
    var p34 = R * Math.tan((90 - arc) / 4 * rad);
    var c = p34 * Math.cos(45 * s * rad), d = c * Math.tan(45 * s * rad);
    var b = (p - arcLen - c - d) / 3;
    return { a: 2 * b, b: b, c: c, d: d, p: p, R: R, L: arcLen };
  }
  function budgets(w, h, r) {        // 每个角能用的空间，大角先分（figma-squircle 的 distributeAndNormalize）
    var names = ['tl', 'tr', 'br', 'bl'];
    var adj = { tl: [['tr', w], ['bl', h]], tr: [['tl', w], ['br', h]], br: [['bl', w], ['tr', h]], bl: [['br', w], ['tl', h]] };
    var rad = { tl: r[0], tr: r[1], br: r[2], bl: r[3] }, bud = { tl: -1, tr: -1, br: -1, bl: -1 };
    names.slice().sort(function (x, y) { return rad[y] - rad[x]; }).forEach(function (n) {
      var v = Math.min.apply(null, adj[n].map(function (a) {
        if (rad[n] === 0 && rad[a[0]] === 0) return 0;
        return bud[a[0]] >= 0 ? a[1] - bud[a[0]] : rad[n] / (rad[n] + rad[a[0]]) * a[1];
      }));
      bud[n] = v; rad[n] = Math.min(rad[n], v);
    });
    return names.map(function (n) { return [rad[n], bud[n]]; });
  }
  function f(v) { return +v.toFixed(3); }
  function path(w, h, r, s) {
    s = s == null ? DEFAULT_S : +s;
    var rs = Array.isArray(r) ? r.map(Number) : [+r || 0, +r || 0, +r || 0, +r || 0];
    var bd;
    if (rs[0] === rs[1] && rs[1] === rs[2] && rs[2] === rs[3]) {
      var B = Math.min(w, h) / 2, R0 = Math.min(rs[0], B);
      bd = [[R0, B], [R0, B], [R0, B], [R0, B]];
    } else bd = budgets(w, h, rs);
    var P = bd.map(function (x) { return cornerParams(x[0], s, x[1]); });
    var tl = P[0], tr = P[1], br = P[2], bl = P[3];
    function seg(q, sx, sy, horizontalFirst) {   // 一个角：贝塞尔 + 圆弧 + 贝塞尔（相对坐标）
      if (!q.R) return horizontalFirst ? 'l ' + f(sx * q.p) + ' 0' : 'l 0 ' + f(sy * q.p);
      var a = q.a, b = q.b, c = q.c, d = q.d;
      if (horizontalFirst) {
        return 'c ' + f(sx * a) + ' 0 ' + f(sx * (a + b)) + ' 0 ' + f(sx * (a + b + c)) + ' ' + f(sy * d) +
          ' a ' + f(q.R) + ' ' + f(q.R) + ' 0 0 1 ' + f(sx * q.L) + ' ' + f(sy * q.L) +
          ' c ' + f(sx * d) + ' ' + f(sy * c) + ' ' + f(sx * d) + ' ' + f(sy * (b + c)) + ' ' + f(sx * d) + ' ' + f(sy * (a + b + c));
      }
      return 'c 0 ' + f(sy * a) + ' 0 ' + f(sy * (a + b)) + ' ' + f(sx * d) + ' ' + f(sy * (a + b + c)) +
        ' a ' + f(q.R) + ' ' + f(q.R) + ' 0 0 1 ' + f(sx * q.L) + ' ' + f(sy * q.L) +
        ' c ' + f(sx * c) + ' ' + f(sy * d) + ' ' + f(sx * (b + c)) + ' ' + f(sy * d) + ' ' + f(sx * (a + b + c)) + ' ' + f(sy * d);
    }
    return ['M', f(w - tr.p), 0, seg(tr, 1, 1, true), 'L', f(w), f(h - br.p), seg(br, -1, 1, false),
      'L', f(bl.p), f(h), seg(bl, -1, -1, true), 'L', 0, f(tl.p), seg(tl, 1, -1, false), 'Z'].join(' ');
  }
  function pathAt(x, y, w, h, r, s) {   // 起点平移到 (x, y)：只改绝对坐标的 M、L
    var d = path(w, h, r, s);
    if (!x && !y) return d;
    return d.replace(/([ML]) (-?[\d.]+) (-?[\d.]+)/g, function (_, c, a, b) { return c + ' ' + f(+a + x) + ' ' + f(+b + y); });
  }

  // ── Apple 连续曲率（SwiftUI RoundedRectangle / Capsule 的 style: .continuous），原样移植（冲 2026-10-14）
  // 来源：在本机用 SwiftUI 的 Path 把 Capsule(style: .continuous)、RoundedRectangle(cornerRadius:style: .continuous)
  // 的路径逐段打出来（Xcode 自带的 swift，macOS 上的 SwiftUI 和 iOS 同一套），按圆角 r 归一化得到下面的常数：
  // - 每个角三段三次贝塞尔；从直边上离角 1.528665r 处开始弯（比 Figma 平滑 60% 的 1.6r 略短），曲率从 0 连续升起。
  // - 中间那段固定不变；靠两条边的两段在「这条边的一半 < 1.528665r」时把起点收到边的中点，
  //   控制点在两组值之间按可用长度 L（以 r 为单位，1 到 1.528665）线性插值。
  // - 胶囊就是 r = 短边一半：长边方向照常从 1.528665r 处开始弯，短边方向收进半高里，
  //   所以两端不是正半圆，直边进入端头有一段平滑过渡（和 Capsule(style: .continuous) 逐点一致，误差 < 0.0001r）。
  var AE = 1.52866495, AP = [0.63149399, 0.0749114], AM = [0.37282401, 0.16906001];
  function actl(L) {                  // 靠边那段的两个控制点（离角的距离，以 r 为单位）
    var t = Math.max(0, Math.min(1, (L - 1) / (AE - 1)));
    return [0.96 + t * (1.08849 - 0.96), 0.82 + t * (0.86840701 - 0.82)];
  }
  // 一个角：角点 (cx, cy)，u 是来时那条边从角往回的方向，v 是去的那条边的方向
  function acorner(cx, cy, ux, uy, vx, vy, r, Lu, Lv, first) {
    function pt(a, b) { return f(cx + (a * ux + b * vx) * r) + ' ' + f(cy + (a * uy + b * vy) * r); }
    if (!(r > 0)) return (first ? 'M ' : 'L ') + pt(0, 0);
    var cu = actl(Lu), cv = actl(Lv);
    return (first ? 'M ' : 'L ') + pt(Lu, 0) +
      ' C ' + pt(cu[0], 0) + ' ' + pt(cu[1], 0) + ' ' + pt(AP[0], AP[1]) +
      ' C ' + pt(AM[0], AM[1]) + ' ' + pt(AM[1], AM[0]) + ' ' + pt(AP[1], AP[0]) +
      ' C ' + pt(0, cv[1]) + ' ' + pt(0, cv[0]) + ' ' + pt(0, Lv);
  }
  // SmoothCorners.apple(宽, 高, 圆角, x=0, y=0)：Apple 连续曲率圆角矩形的路径。圆角可以是数字或 [左上, 右上, 右下, 左下]，
  // 超过短边一半时按短边一半算（= 连续胶囊）
  function apple(w, h, r, x, y) {
    x = +x || 0; y = +y || 0;
    var rs = Array.isArray(r) ? r.map(Number) : [+r || 0, +r || 0, +r || 0, +r || 0];
    var hw = w / 2, hh = h / 2;
    rs = rs.map(function (v) { return Math.max(0, Math.min(v || 0, hw, hh)); });
    function L(half, v) { return v > 0 ? Math.min(AE, half / v) : 0; }
    var tl = rs[0], tr = rs[1], br = rs[2], bl = rs[3];
    return [
      acorner(x + w, y, -1, 0, 0, 1, tr, L(hw, tr), L(hh, tr), true),
      acorner(x + w, y + h, 0, -1, -1, 0, br, L(hh, br), L(hw, br)),
      acorner(x, y + h, 1, 0, 0, -1, bl, L(hw, bl), L(hh, bl)),
      acorner(x, y, 0, 1, 1, 0, tl, L(hh, tl), L(hw, tl)), 'Z'].join(' ');
  }
  // SmoothCorners.capsule(宽, 高, x=0, y=0)：连续胶囊（= Capsule(style: .continuous)）。宽高相等时返回正圆：圆形一律保持正圆
  function capsule(w, h, x, y) {
    x = +x || 0; y = +y || 0;
    if (Math.abs(w - h) < 0.5) {
      var r = Math.min(w, h) / 2, cx = x + w / 2, cy = y + h / 2;
      return 'M ' + f(cx + r) + ' ' + f(cy) + ' A ' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(cx - r) + ' ' + f(cy) +
        ' A ' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(cx + r) + ' ' + f(cy) + ' Z';
    }
    return apple(w, h, Math.min(w, h) / 2, x, y);
  }
  // CSS 里的胶囊（只有 corner-shape 能用）：每个角写成椭圆圆角「长边方向 a·r / 短边方向 r」+ superellipse(k)，
  // a、k 按「长边 ÷ 短边」查表（拟合脚本同目录 smooth-corners-fit.py 的 capsule 一节）。和 Apple 连续胶囊的最大偏差 0.0074r，
  // 正半圆是 0.0138r（r = 短边一半）
  var CAP = [[1, 1, 1], [1.1, 1.0076, 1], [1.2, 1.0264, 1.0138], [1.3, 1.0463, 1.0295], [1.4, 1.0643, 1.0442], [AE, 1.0854, 1.0618]];
  function capParams(ratio) {
    var L = Math.max(1, Math.min(AE, ratio));
    for (var i = 1; i < CAP.length; i++) if (L <= CAP[i][0]) {
      var a = CAP[i - 1], b = CAP[i], t = (L - a[0]) / (b[0] - a[0]);
      return { a: a[1] + (b[1] - a[1]) * t, k: a[2] + (b[2] - a[2]) * t };
    }
    return { a: CAP[CAP.length - 1][1], k: CAP[CAP.length - 1][2] };
  }

  var SUPPORTED = !!(window.CSS && CSS.supports && CSS.supports('corner-shape', 'superellipse(2)'));
  var FIGMA = /[?&]figma(&|=|$)/.test(location.search);
  var APPLY = SUPPORTED && !FIGMA;
  var CHECK = root.hasAttribute('data-squircle-check') || /[?&]squircle-check(&|=|$)/.test(location.search);
  var CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
  var LONG = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  var NAMES = ['左上', '右上', '右下', '左下'];
  var state = new WeakMap();          // 元素 → { inline, inlineShape, design, out, applied, warned }
  var issues = [], ro = null;

  function radii(cs) { return CORNERS.map(function (c) { return cs['border' + c + 'Radius']; }); }
  function toPx(v, w, h) {             // '12px' → 12；'50%' → 按短边换算；椭圆（两个值）→ null
    if (v.indexOf(' ') >= 0) return null;
    if (v.indexOf('%') >= 0) return parseFloat(v) / 100 * Math.min(w, h);
    return parseFloat(v) || 0;
  }
  function restore(el, st) {
    el.style.setProperty('border-radius', st.inline);
    el.style.setProperty('corner-shape', st.inlineShape);
  }
  function roundedAncestor(el) {
    for (var p = el.parentElement, i = 0; p && i < 8; p = p.parentElement, i++) {
      var s = state.get(p);
      if (s && s.design && s.design.some(function (r) { return r > 0; })) return p;
    }
    return null;
  }

  // 重算的范围（2026-10-18 改：以前尺寸一变就把整棵子树恢复原样再重读，大页面上一次要几十毫秒）
  // STYLE：行内 style 被改了，只看这个元素的圆角是不是被别人改掉
  // GEO：父元素的输出变了，按上次读到的设计稿圆角重算位置和同心，不恢复、不重读
  // SIZE：ResizeObserver 报尺寸变了，尺寸真变了才按 GEO 重算
  // FULL：class 改了、新加的元素、refresh()：恢复成设计稿圆角重新读，子元素全部重算
  var STYLE = 0, GEO = 1, SIZE = 2, FULL = 3;
  function rounded(el) { var s = state.get(el); return !!(s && s.design && s.design.some(function (r) { return r > 0; })); }

  // 处理一个元素：0 没重算，1 重算了但输出没变，2 输出变了（变了就要重算子元素）
  function fix(el, mode) {
    if (el.nodeType !== 1) return 0;
    if (el.tagName === 'rect' && el.hasAttribute('data-squircle')) { svgRect(el); return 0; }
    if (!APPLY && !CHECK || el instanceof SVGElement || el.closest('[data-no-squircle], pf-design')) return 0;
    var st = state.get(el);
    if (mode === SIZE && st && el.offsetWidth === st.w && el.offsetHeight === st.h) return 0;   // 刚开始观察时也会报一次，尺寸其实没变
    var cs = getComputedStyle(el), raw = radii(cs), key = raw.join('|'), restored = false;
    if (st && key === st.applied) {
      if (mode === STYLE) return 0;
      if (mode === FULL || !st.raw) { restore(el, st); raw = radii(getComputedStyle(el)); key = raw.join('|'); restored = true; }   // 读回设计稿上的圆角
      else raw = st.raw;                                       // 只是尺寸或父元素变了：设计稿圆角没变，恢复再读会让浏览器多排一次版
    } else if (st || raw.some(function (v) { return v !== '0px'; })) {
      st = st || {};
      st.inline = el.style.getPropertyValue('border-radius');  // 别人改过行内样式，以新的为准
      st.inlineShape = el.style.getPropertyValue('corner-shape');
      state.set(el, st); restored = true;
    } else return 0;

    var w = el.offsetWidth, h = el.offsetHeight;
    st.raw = raw; st.w = w; st.h = h;
    var r = raw.map(function (v) { return toPx(v, w, h); });
    var prevOut = st.out ? st.out.join() : '';
    if (!w || !h || r.some(function (v) { return v === null; }) || r.every(function (v) { return v === 0; })) {
      if (!restored && st.out) { restore(el, st); key = radii(getComputedStyle(el)).join('|'); }   // 之前写过平滑圆角，先撤掉
      st.design = r.map(function (v) { return v || 0; }); st.out = null; st.applied = key;
      if (ro) ro.observe(el);
      return prevOut !== '' ? 2 : 1;
    }
    var half = Math.min(w, h) / 2, out = [];
    r = r.map(function (v) { return Math.min(v, half); });   // 按实际生效的半径算（999px 的胶囊写法 = 短边一半）
    st.design = r;
    var pa = roundedAncestor(el), ps = pa && state.get(pa), er, pr, sc;
    if (pa) { er = el.getBoundingClientRect(); pr = pa.getBoundingClientRect(); sc = pr.width ? pa.offsetWidth / pr.width : 1; }

    for (var i = 0; i < 4; i++) {
      var ri = r[i], done = false;
      if (ri <= 0) { out.push(['0px', 'round']); continue; }
      if (ri >= half - 0.5) {
        // 圆形保持正圆；胶囊（长短边差 1px 以上）用连续胶囊：椭圆圆角「长边方向 a·r / 短边方向 r」+ superellipse(k)，见 capParams
        if (Math.abs(w - h) < 1) { out.push([raw[i], 'round']); continue; }
        var cp = capParams(Math.max(w, h) / Math.min(w, h)), rl = (half * cp.a).toFixed(2) + 'px', rsh = half.toFixed(2) + 'px';
        out.push([w > h ? rl + ' ' + rsh : rsh + ' ' + rl, cp.k > 1.001 ? 'superellipse(' + cp.k.toFixed(3) + ')' : 'round', 'capsule']);
        continue;
      }
      // 嵌套：子元素贴着父元素这个角时，按「外 − 间距」处理
      if (pa && ps.design[i] > 0) {
        var gx = ((i === 0 || i === 3) ? er.left - pr.left : pr.right - er.right) * sc;
        var gy = ((i < 2) ? er.top - pr.top : pr.bottom - er.bottom) * sc;
        var R = ps.design[i];
        if (gx > -0.5 && gy > -0.5 && gx < R && gy < R && Math.abs(gx - gy) <= 2) {
          var g = (gx + gy) / 2, want = Math.max(0, R - g);
          if (Math.abs(ri - want) <= 1) {
            var po = ps.out && ps.out[i];
            if (po && po[1] !== 'round' && !po[2]) {      // 跟父元素同一条曲线，半径 = 父元素实际半径 − 间距（父元素是胶囊时走下一支）
              out.push([Math.max(0, parseFloat(po[0]) - g).toFixed(2) + 'px', po[1]]);
              done = true;
            } else if (po) {                                         // 父元素是正圆、胶囊，或子元素本身是圆：保持正圆
              out.push([ri.toFixed(2) + 'px', 'round']);
              done = true;
            }
          } else if (CHECK) warn(el, pa, i, ri, R, g, want, st);
        }
      }
      if (done) continue;
      var s =Math.max(0, Math.min(DEFAULT_S, half / ri - 1)), km = params(s);   // 空间不够时降平滑度（同 Figma）
      out.push([Math.min(ri * km.m, half).toFixed(2) + 'px', 'superellipse(' + km.k.toFixed(3) + ')']);
    }
    st.out = out;
    if (!restored && out.join() === prevOut) return 1;   // 输出没变就不写样式
    if (APPLY) {
      el.style.setProperty('border-radius', '0px');   // 先清掉简写，再逐角写（胶囊的角是椭圆圆角，简写里写不下逐角的两个值）
      LONG.forEach(function (n, j) { el.style.setProperty('border-' + n + '-radius', out[j][0]); });
      el.style.setProperty('corner-shape', out.map(function (o) { return o[1]; }).join(' '));
      st.applied = radii(getComputedStyle(el)).join('|');
    } else st.applied = key;
    if (ro) ro.observe(el);
    return out.join() !== prevOut ? 2 : 1;
  }

  function warn(el, pa, i, ri, R, g, want, st) {
    var id = i + ':' + ri + ':' + R + ':' + g.toFixed(1), seen = st.warned && st.warned[id];
    (st.warned = st.warned || {})[id] = 1;
    var msg = '[丝滑圆角] 嵌套圆角不同心（' + NAMES[i] + '角）：内圆角 ' + +ri.toFixed(2) + 'px，外圆角 ' + +R.toFixed(2) +
      'px，间距 ' + +g.toFixed(2) + 'px。内圆角应为 ' + +want.toFixed(2) + 'px（外圆角 − 间距），或把外圆角改成 ' + +(ri + g).toFixed(2) + 'px。';
    issues.push({ el: el, parent: pa, corner: NAMES[i], inner: ri, outer: R, gap: g, expected: want, message: msg });
    if (!seen) console.warn(msg, el, pa);
  }

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgRect(el) {
    if (!el.parentNode || el.closest('[data-no-squircle], pf-design')) return;
    var A = function (n) { return el.getAttribute(n); };
    if (/%/.test([A('x'), A('y'), A('width'), A('height'), A('rx'), A('ry')].join())) return;   // 百分比尺寸不处理
    var w = parseFloat(A('width')), h = parseFloat(A('height'));
    if (!(w > 0 && h > 0)) return;
    var x = parseFloat(A('x')) || 0, y = parseFloat(A('y')) || 0;
    var rx = parseFloat(A('rx') != null ? A('rx') : A('ry')) || 0;
    var s = parseFloat(A('data-squircle')); if (!(s >= 0)) s = DEFAULT_S;
    var p = document.createElementNS(SVGNS, 'path');
    Array.prototype.forEach.call(el.attributes, function (a) {
      if (!/^(x|y|width|height|rx|ry|data-squircle)$/.test(a.name)) p.setAttribute(a.name, a.value);
    });
    // 胶囊（rx ≥ 短边一半、宽高不等）用 Apple 连续胶囊；正圆保持正圆；其余按 Figma 平滑 s
    p.setAttribute('d', rx >= Math.min(w, h) / 2 - 0.01 ? capsule(w, h, x, y) : pathAt(x, y, w, h, rx, s));
    p.setAttribute('data-squircle-rect', [x, y, w, h, rx, s].join(' '));
    el.parentNode.replaceChild(p, el);
  }

  // FULL 往下全部重算。输出变了、或尺寸变了的元素，往下按 GEO 重算离它最近的那层有圆角的子元素
  // （子元素到角的距离可能跟着变；中间隔着没有圆角的包裹层也算，最多 8 层，同 roundedAncestor）。GEO 只读不写，输出没变就停
  function walk(el, mode, depth) {
    var res = fix(el, mode), next, d = 8;
    if (mode === FULL) next = FULL;
    else if (res === 2 || (mode === SIZE && res)) next = GEO;
    else if (mode === GEO && depth > 0 && !rounded(el)) { next = GEO; d = depth - 1; }
    else return;
    for (var c = el.firstElementChild, n; c; c = n) { n = c.nextElementSibling; walk(c, next, d); }   // 先记下一个：SVG rect 会被换成 path，换完原节点就没有兄弟了
  }

  // 只处理新出现或改过的元素，动画每帧改样式时不扫全页
  var pending = new Map(), queued = false, mo = null;
  function flush() {
    queued = false;
    var list = Array.from(pending); pending.clear();
    // 按文档顺序，先父后子：父元素先算完，子元素的 SIZE 再来时尺寸已经记过，不重复算
    list.sort(function (a, b) { return a[0] === b[0] ? 0 : a[0].compareDocumentPosition(b[0]) & 4 ? -1 : 1; });
    var full = [];
    list.forEach(function (e) {
      if (!e[0].isConnected || full.some(function (p) { return p.contains(e[0]); })) return;   // 已经不在页面上（SVG rect 换成了 path），或已经在整棵重算的子树里
      if (e[1] === FULL) full.push(e[0]);
      walk(e[0], e[1], 8);
    });
    if (mo) mo.takeRecords();         // 丢掉自己写样式引起的记录
  }
  function add(el, mode) {
    if (!el || el.nodeType !== 1) return;
    pending.set(el, pending.has(el) ? Math.max(pending.get(el), mode) : mode);
    if (!queued) { queued = true; requestAnimationFrame(flush); }
  }
  function start() {
    if (!APPLY && !CHECK) {                       // 只换 SVG 的 data-squircle
      document.querySelectorAll('rect[data-squircle]').forEach(svgRect);
    }
    mo = new MutationObserver(function (recs) {
      recs.forEach(function (r) {
        if (r.type === 'childList') r.addedNodes.forEach(function (n) { add(n, FULL); });
        else if (r.attributeName === 'style') add(r.target, STYLE);
        else add(r.target, FULL);
      });
    });
    var attrs = APPLY || CHECK ? ['class', 'style', 'data-no-squircle', 'data-squircle'] : ['data-squircle'];
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: attrs });
    if (!APPLY && !CHECK) return;
    if (window.ResizeObserver) ro = new ResizeObserver(function (es) {
      es.forEach(function (e) { add(e.target, SIZE); });   // 只重算尺寸真变了的这个元素；它的输出变了才往下带子元素
    });
    window.addEventListener('resize', function () { add(document.body, FULL); });   // 窗口变了：vw、clamp 写的圆角会变，整页重读
    window.addEventListener('beforeprint', function () { SmoothCorners.refresh(); });   // 打印、导出 PDF 前同步处理完
    SmoothCorners.refresh();
  }

  window.SmoothCorners = {
    path: path,
    apple: apple,
    capsule: capsule,
    capParams: capParams,
    params: params,
    smoothing: DEFAULT_S,
    supported: SUPPORTED,
    refresh: function () {
      if (!document.body) return;
      if (APPLY || CHECK) { pending.set(document.body, FULL); flush(); }
      else document.querySelectorAll('rect[data-squircle]').forEach(svgRect);   // 不支持 corner-shape 时也把 SVG 圆角换掉
    },
    check: function () {
      CHECK = true; issues = [];
      if (document.body) { walk(document.body, FULL, 8); if (mo) mo.takeRecords(); }
      if (!issues.length) console.info('[丝滑圆角] 嵌套圆角都同心。');
      return issues.map(function (x) { return x; });
    }
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
