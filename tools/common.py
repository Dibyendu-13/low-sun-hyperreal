"""Shared helpers for the offline asset pipeline (glTF reading, rasterising, packing)."""
import json, numpy as np, numba as nb, os
from PIL import Image
import meshoptimizer as mo
SRC = os.environ.get('LOWSUN_SRC', '/tmp/x/src')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets')
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def load_gltf(name):
    d = f'{SRC}/{name}'
    g = json.load(open(f'{d}/{name}.gltf'))
    b = np.memmap(f'{d}/{name}.bin', dtype=np.uint8, mode='r')
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0); t = CT[a['componentType']]; n = NC[a['type']]
        return np.frombuffer(b[o:o + a['count'] * n * np.dtype(t).itemsize].tobytes(), dtype=t).reshape(-1, n)
    out = {}
    for n in g['nodes']:
        if 'mesh' not in n: continue
        prims = []
        for p in g['meshes'][n['mesh']]['primitives']:
            at = p['attributes']; m = g['materials'][p['material']]
            tex = {}
            pbr = m.get('pbrMetallicRoughness', {})
            for k, r in (('diff', pbr.get('baseColorTexture')), ('nor', m.get('normalTexture'))):
                if r is not None: tex[k] = f"{d}/" + g['images'][g['textures'][r['index']]['source']]['uri']
            prims.append(dict(mat=m['name'], pos=acc(at['POSITION']).astype(np.float32), nor=acc(at['NORMAL']).astype(np.float32),
                              uv=acc(at['TEXCOORD_0']).astype(np.float32), idx=acc(p['indices']).reshape(-1, 3).astype(np.uint32), tex=tex))
        out[n['name']] = prims
    return out

def img(path, size=None, mode='RGB'):
    im = Image.open(path).convert(mode)
    if size: im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im)

@nb.njit(fastmath=True, cache=True)
def raster(P, UV, N, idx, tex, alp, W, H, col, nrm, zb):
    """Orthographic textured z-buffer raster. P is already in pixel space (x, y, z toward viewer)."""
    th, tw = tex.shape[0], tex.shape[1]
    for t in range(idx.shape[0]):
        a, b, c = idx[t, 0], idx[t, 1], idx[t, 2]
        ax, ay = P[a, 0], P[a, 1]; bx, by = P[b, 0], P[b, 1]; cx, cy = P[c, 0], P[c, 1]
        area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(area) < 1e-9: continue
        x0 = max(0, int(np.floor(min(ax, bx, cx)))); x1 = min(W - 1, int(np.ceil(max(ax, bx, cx))))
        y0 = max(0, int(np.floor(min(ay, by, cy)))); y1 = min(H - 1, int(np.ceil(max(ay, by, cy))))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px = x + .5; py = y + .5
                w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area
                w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area
                w2 = 1 - w0 - w1
                if w0 < 0 or w1 < 0 or w2 < 0: continue
                z = w0 * P[a, 2] + w1 * P[b, 2] + w2 * P[c, 2]
                if z <= zb[y, x]: continue
                u = w0 * UV[a, 0] + w1 * UV[b, 0] + w2 * UV[c, 0]; v = w0 * UV[a, 1] + w1 * UV[b, 1] + w2 * UV[c, 1]
                tx = int((u - np.floor(u)) * tw) % tw; ty = int((v - np.floor(v)) * th) % th
                if alp[ty, tx] < 110: continue
                zb[y, x] = z
                for k in range(3):
                    col[y, x, k] = tex[ty, tx, k]
                    nrm[y, x, k] = w0 * N[a, k] + w1 * N[b, k] + w2 * N[c, k]

def down(col, nrm, zb, ss):
    """Supersample resolve -> rgb (uncovered pixels bled), alpha, normal."""
    m = (zb > -1e8).astype(np.float32); H, W = m.shape
    f = lambda a: a.reshape(H // ss, ss, W // ss, ss, -1).mean((1, 3))
    a = f(m[..., None]); c = f(col * m[..., None]) / np.maximum(a, 1e-4); n = f(nrm * m[..., None]) / np.maximum(a, 1e-4)
    return c, a[..., 0], n

def bleed(c, a, it=12):
    """Push edge colour outwards so mipmaps never pick up black."""
    c = c.copy(); w = (a > .02).astype(np.float32)
    if w.sum() == 0: return c
    avg = (c * w[..., None]).sum((0, 1)) / w.sum()
    for _ in range(it):
        s = np.zeros_like(c); n = np.zeros_like(w)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            s += np.roll(c * w[..., None], (dy, dx), (0, 1)); n += np.roll(w, (dy, dx), (0, 1))
        k = (w == 0) & (n > 0); c[k] = s[k] / n[k][:, None]; w[k] = 1
    c[w == 0] = avg
    return c

def simplify(pr, target, err=.05, attr=True):
    """meshoptimizer edge collapse that keeps UV seams; returns a compacted primitive."""
    pos, idx = pr['pos'].astype(np.float32), pr['idx'].reshape(-1).astype(np.uint32)
    if len(idx) // 3 > target:
        dst = np.zeros_like(idx)
        n = mo.simplify(dst, idx, pos, target_index_count=target * 3, target_error=err, options=0)
        n = n if isinstance(n, (int, np.integer)) else n[0]
        r = dst[:n]
        if n // 3 > target * 1.6:
            dst = np.zeros_like(idx); n = mo.simplify_sloppy(dst, idx, pos, target_index_count=target * 3, target_error=1.0)
            n = n if isinstance(n, (int, np.integer)) else n[0]; r = dst[:n]
    else: r = idx
    u, inv = np.unique(r, return_inverse=True)
    return dict(pos=pos[u], nor=pr['nor'][u], uv=pr['uv'][u], idx=inv.reshape(-1, 3).astype(np.uint32), mat=pr.get('mat'))

class Pack:
    """Binary mesh container: one blob + JSON directory. Positions are 16-bit, normals 8-bit, uvs 16-bit."""
    def __init__(s): s.b = bytearray(); s.d = {}
    def put(s, a):
        while len(s.b) % 4: s.b.append(0)
        o = len(s.b); s.b += a.tobytes(); return [o, int(a.size)]
    def mesh(s, name, pos, nor, uv, idx, col=None, extra=None):
        lo, hi = pos.min(0), pos.max(0); sz = np.maximum(hi - lo, 1e-5)
        q = np.round((pos - lo) / sz * 65535).astype(np.uint16)
        n = nor / np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
        ulo, uhi = uv.min(0), uv.max(0); us = np.maximum(uhi - ulo, 1e-5)
        e = dict(lo=[float(x) for x in lo], sz=[float(x) for x in sz], ulo=[float(x) for x in ulo], us=[float(x) for x in us],
                 p=s.put(q), n=s.put(np.round(n * 127).astype(np.int8)), u=s.put(np.round((uv - ulo) / us * 65535).astype(np.uint16)))
        i = idx.reshape(-1); big = len(pos) > 65535
        e['i'] = s.put(i.astype(np.uint32 if big else np.uint16)); e['big'] = big
        if col is not None: e['c'] = s.put(np.clip(np.round(col * 255), 0, 255).astype(np.uint8))
        for k, v in (extra or {}).items(): e[k] = s.put(v) + [str(v.dtype)] if isinstance(v, np.ndarray) else v
        s.d[name] = e
    def save(s, fn):
        j = json.dumps(s.d, separators=(',', ':')).encode()
        while len(j) % 4: j += b' '
        open(f'{OUT}/{fn}', 'wb').write(np.uint32(len(j)).tobytes() + j + bytes(s.b))
        print(fn, len(s.b) // 1024, 'KB', len(s.d), 'meshes')

def save_webp(a, fn, q=82):
    a = np.clip(np.round(a), 0, 255).astype(np.uint8)
    Image.fromarray(a, 'RGBA' if a.shape[2] == 4 else 'RGB').save(f'{OUT}/{fn}', quality=q, method=5, exact=True, alpha_quality=90)
    print(fn, os.path.getsize(f'{OUT}/{fn}') // 1024, 'KB')
