"""把左上角头像（assets/portrait-sketch.png）拆成一笔一笔的 SVG，给首页开场按滚动逐笔画出来用。
输出 assets/intro-avatar.svg：一条墨迹外轮廓（原图描下来，样子和原画一模一样）+ 一组中心线（只当遮罩，决定画的顺序和方向）。
改笔顺：调下面的 ORDER / FLIP，重跑 `python tools/avatar_strokes.py`，再 `python build.py`。"""
import sys
import numpy as np, cv2, potrace
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

SRC, OUT = 'assets/portrait-sketch.png', 'assets/intro-avatar.svg'
DEBUG = '--debug' in sys.argv

a = np.array(Image.open(SRC).convert('RGBA')).astype(float)
ink = (a[..., 3] > 128) & (a[..., :3].mean(-1) < 128)
n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), 8)
ink = np.isin(lab, [i for i in range(1, n) if st[i][4] >= 200])          # 去掉扫描的小灰点
H, W = ink.shape

# ── 墨迹外轮廓：potrace 描边，2 倍采样更顺 ──
def trace(mask, scale=2):
    big = cv2.resize(mask.astype(np.uint8) * 255, (W * scale, H * scale), interpolation=cv2.INTER_CUBIC) > 127
    pl = potrace.Bitmap(~big).trace(turdsize=8, alphamax=1.0, opticurve=True, opttolerance=0.4)
    f = lambda p: f'{p.x / scale:.1f},{p.y / scale:.1f}'
    d = []
    for c in pl:
        d.append('M' + f(c.start_point))
        for s in c.segments:
            d.append(('C' + f(s.c1) + ' ' + f(s.c2) + ' ' + f(s.end_point)) if not s.is_corner else ('L' + f(s.c) + ' L' + f(s.end_point)))
        d.append('Z')
    return ''.join(d)
INK = trace(ink, 1)

# ── 中心线：骨架 → 图（端点/交点之间的边）→ 去毛刺 ──
smooth = cv2.medianBlur(ink.astype(np.uint8) * 255, 7) > 127
smooth = ndi.binary_fill_holes(smooth) if False else smooth
dist = ndi.distance_transform_edt(ink)
sk = skeletonize(smooth)
K = np.array([[1, 1, 1], [1, 0, 1], [1, 1, 1]])
deg = ndi.convolve(sk.astype(int), K, mode='constant') * sk
nbrs = lambda y, x: [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and 0 <= y + dy < H and 0 <= x + dx < W and sk[y + dy, x + dx]]
nodes = {tuple(p) for p in np.argwhere(sk & (deg != 2))}
edges, seen = [], set()
def walk(start, nxt):
    path, prev, cur = [start], start, nxt
    while True:
        path.append(cur)
        if cur in nodes: return path
        cand = [q for q in nbrs(*cur) if q != prev and q not in path[-3:]]
        if not cand: return path
        prev, cur = cur, cand[0]
for s in nodes:
    for q in nbrs(*s):
        key = frozenset((s, q))
        if key in seen: continue
        p = walk(s, q)
        for i in range(len(p) - 1): seen.add(frozenset((p[i], p[i + 1])))
        edges.append(p)
# 纯闭环（没有端点/交点）
left = sk.copy()
for p in edges:
    for y, x in p: left[y, x] = False
ll, nl = ndi.label(left, np.ones((3, 3)))
for i in range(1, nl + 1):
    pts = [tuple(p) for p in np.argwhere(ll == i)]
    if len(pts) > 20:
        start = pts[0]; path = [start]; cur = start; prev = None
        while True:
            c = [q for q in nbrs(*cur) if q != prev and ll[q[0], q[1]] == i and q not in path]
            if not c: break
            prev, cur = cur, c[0]; path.append(cur)
        edges.append(path)

def prune(edges):
    while True:
        cnt = {}
        for e in edges:
            for v in (e[0], e[-1]): cnt[v] = cnt.get(v, 0) + 1
        drop = None
        for i, e in enumerate(edges):
            ends = [cnt[e[0]], cnt[e[-1]]]
            if 1 in ends and max(ends) >= 3:
                w = max(dist[p] for p in e)
                if len(e) < 2.2 * w + 6: drop = i; break
        if drop is None: return edges
        edges.pop(drop)
edges = [e for e in edges if len(e) > 3]
edges = prune(edges)

# ── 把边串成笔：在交点处接上拐弯最小的那条 ──
def direction(e, at_start, k=12):
    seg = e[:k] if at_start else e[::-1][:k]
    v = np.subtract(seg[-1], seg[0]).astype(float)
    return v / (np.hypot(*v) + 1e-9)
used, strokes = set(), []
order = sorted(range(len(edges)), key=lambda i: -len(edges[i]))
for i in order:
    if i in used: continue
    used.add(i); chain = list(edges[i])
    for forward in (True, False):
        while True:
            end = chain[-1] if forward else chain[0]
            dout = direction(chain, not forward)   # 朝外的方向
            dout = -dout
            best, bestc = None, 0.35
            for j, e in enumerate(edges):
                if j in used: continue
                if e[0] == end: din, ee = direction(e, True), e
                elif e[-1] == end: din, ee = direction(e, False), e[::-1]
                else: continue
                c = float(np.dot(dout, din))
                if c > bestc: best, bestc, bestee = j, c, ee
            if best is None: break
            used.add(best)
            chain = chain + bestee[1:] if forward else bestee[::-1][:-1] + chain
    strokes.append(chain)
strokes = [s for s in strokes if len(s) > 12]

# ── 每笔管哪些墨迹像素：离哪条中心线最近归哪条 ──
skel_id = np.zeros((H, W), int)
for k, s in enumerate(strokes):
    for y, x in s: skel_id[y, x] = k + 1
_, (iy, ix) = ndi.distance_transform_edt(skel_id == 0, return_indices=True)
owner = np.where(ink, skel_id[iy, ix], 0)

def smooth_line(s, sig=3.0):
    p = np.array(s, float)[:, ::-1]                        # (x, y)
    if len(p) > 9:
        q = np.stack([ndi.gaussian_filter1d(p[:, i], sig, mode='nearest') for i in range(2)], 1)
        q[0], q[-1] = p[0], p[-1]
    else: q = p
    keep = [0]
    for i in range(1, len(q) - 1):
        if np.hypot(*(q[i] - q[keep[-1]])) >= 4: keep.append(i)
    keep.append(len(q) - 1)
    return q[keep]

info = []
for k, s in enumerate(strokes):
    reg = owner == k + 1
    ys, xs = np.nonzero(reg)
    w = max(dist[p] for p in s)
    pts = smooth_line(s)
    L = float(np.sum(np.hypot(*np.diff(pts, axis=0).T)))
    info.append(dict(k=k, pts=pts, reg=reg, w=float(w), L=L, cx=float(xs.mean()), cy=float(ys.mean())))

# ── 笔顺：先头发顶上两笔，再脸两侧，眉、眼、鼻、嘴、下巴，最后下面散开的发梢 ──
# 每项：('a', 编号) 自动中心线；('j', [编号…]) 几段接成一笔；('m', [编号…], [(x, y)…], 笔宽) 眼睛嘴唇这种块面，手写一条扫过去的线
ORDER = [
    ('a', 1), ('a', 0),                                   # 头顶两缕，从发缝往外
    ('a', 5), ('j', [4, 10]),                             # 脸两侧
    ('a', 7), ('a', 15),                                  # 左眉连鼻梁、右眉
    ('a', 17), ('m', [22, 25, 30, 31], [(256, 402), (285, 386), (346, 386)], 74),
    ('a', 18), ('m', [21, 23, 24], [(444, 372), (488, 374), (534, 404)], 82),
    ('a', 20), ('a', 16),                                 # 鼻子
    ('m', [32, 19, 28, 11, 27, 12], [(272, 500), (318, 528), (380, 524), (440, 522), (500, 514), (536, 506)], 66),
    ('m', [13, 14], [(326, 545), (368, 570), (420, 578), (470, 562), (498, 532)], 62),
    ('m', [29, 26], [(374, 600), (420, 604), (466, 602)], 44),
    ('a', 2),                                             # 下巴
    ('a', 9), ('a', 3), ('a', 6), ('a', 8),               # 下面散开的发梢
]

def natural(pts):
    d = pts[-1] - pts[0]
    if abs(d[0]) > 1.5 * abs(d[1]): return pts if d[0] > 0 else pts[::-1]
    return pts if d[1] > 0 else pts[::-1]

if DEBUG:
    vis = cv2.cvtColor((~ink).astype(np.uint8) * 255, cv2.COLOR_GRAY2BGR)
    rng = np.random.default_rng(3)
    for it in info:
        col = [int(c) for c in rng.integers(40, 220, 3)]
        vis[it['reg']] = (np.array(col) * .5 + 127).astype(np.uint8)
        p = natural(it['pts']).astype(int)
        cv2.polylines(vis, [p.reshape(-1, 1, 2)], False, (0, 0, 0), 2)
        cv2.circle(vis, tuple(p[0]), 5, (0, 0, 255), -1)
        cv2.putText(vis, str(it['k']), (int(it['cx']) + 6, int(it['cy'])), cv2.FONT_HERSHEY_SIMPLEX, .6, (255, 0, 0), 2)
        print(it['k'], round(it['L']), round(it['w'], 1), round(it['cx']), round(it['cy']))
    cv2.imwrite('/tmp/av/strokes.png', vis)
    sys.exit()

# 每笔覆盖范围：自己那块墨迹略放大一点，避免缝
lines, clips, cover = [], [], np.zeros((H, W), np.uint8)
done = set()
for n_, item in enumerate(ORDER):
    kind, ids = item[0], item[1] if isinstance(item[1], list) else [item[1]]
    done |= set(ids)
    reg = np.any([info[k]['reg'] for k in ids], axis=0)
    if kind == 'm':
        pts, sw = np.array(item[2], float), item[3]
    else:
        parts = [natural(info[k]['pts']) for k in ids]
        pts = np.concatenate(parts)
        sw = 2 * max(info[k]['w'] for k in ids) * 1.35 + 6
    reg = cv2.dilate(reg.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    m = np.zeros((H, W), np.uint8)
    cv2.polylines(m, [pts.astype(np.int32).reshape(-1, 1, 2)], False, 1, int(sw))
    cover |= (m.astype(bool) & reg).astype(np.uint8)
    clips.append(f'<clipPath id="av-c{n_}"><path d="{trace(reg, 1)}"/></clipPath>')
    d = 'M' + ' '.join(f'{x:.1f},{y:.1f}' for x, y in pts)
    lines.append(f'<path clip-path="url(#av-c{n_})" stroke-width="{sw:.0f}" d="{d}"/>')
missing = set(range(len(info))) - done
if missing: print('笔顺里漏了：', sorted(missing))
gap = ink & ~cover.astype(bool)
print('没盖住的墨迹像素：', int(gap.sum()))
if gap.sum(): cv2.imwrite('/tmp/av/gap.png', np.where(gap, 0, 255).astype(np.uint8))

svg = f'''<svg class="av" viewBox="0 0 {W} {H}" aria-hidden="true">
<defs>{''.join(clips)}
<mask id="av-m" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">{''.join(lines)}</g></mask></defs>
<path class="av-ink" mask="url(#av-m)" d="{INK}"/>
</svg>
'''
open(OUT, 'w').write(svg)
print(f'{len(ORDER)} strokes -> {OUT} ({len(svg) // 1024} KB)')
