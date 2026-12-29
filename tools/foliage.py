"""Film-resolution scanned plants -> game-ready "billboard clouds" plus 8-view far impostors.
Leaf geometry (up to 7M triangles) is clustered; every cluster is rendered onto two fitted cards."""
from common import *
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree
import sys
rng = np.random.default_rng(7)

def alpha_for(tex_path, name):
    d = f'{SRC}/{name}/textures'
    for f in os.listdir(d):
        if 'lpha' in f:
            return np.asarray(Image.open(f'{d}/{f}').convert('L').resize((1024, 1024)))
    return None

def crown_normals(P, c, r):
    d = (P - c) / r; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-5)
    d[:, 1] += .35
    return d / np.linalg.norm(d, axis=1, keepdims=True)

def process(pack, name, prims, src, K, atlas, tile, trunk_t, branch_t, leafkeys, trunkkeys, cardkeys, scale, sharp=1.0):
    leaves = [p for p in prims if any(k == p['mat'] for k in leafkeys)]
    trunk = [p for p in prims if any(k == p['mat'] for k in trunkkeys)]
    cards = leaves + [p for p in prims if any(k == p['mat'] for k in cardkeys)]
    al = alpha_for(None, src); full = np.full((1024, 1024), 255, np.uint8)
    T = [(p, img(p['tex']['diff'], 1024), al if (p in leaves and al is not None) else full) for p in cards]
    allp = np.concatenate([p['pos'] for p in leaves])
    lo, hi = np.percentile(allp, 1, 0), np.percentile(allp, 99, 0); cc, cr = (lo + hi) / 2, (hi - lo) / 2 + 1e-3
    cen = np.concatenate([p['pos'][p['idx'][:, 0]] for p in leaves])
    smp = cen[rng.choice(len(cen), min(60000, len(cen)), replace=False)]
    ctr, _ = kmeans2(smp, K, iter=18, minit='++', seed=3)
    tree = cKDTree(ctr)
    n = atlas // tile; ss = 3; A = np.zeros((atlas, atlas, 4), np.float32); slot = 0
    asg = [tree.query(p['pos'][p['idx'][:, 0]])[1] for p, _, _ in T]
    order = [np.argsort(a, kind='stable') for a in asg]; st = [np.searchsorted(a[o], np.arange(K + 1)) for a, o in zip(asg, order)]
    V, N, U, I, C = [], [], [], [], []
    for k in range(K):
        pts = np.concatenate([p['pos'][p['idx'][order[i][st[i][k]:st[i][k + 1]], 0]] for i, (p, _, _) in enumerate(T)])
        if len(pts) < 12: continue
        m = pts.mean(0); w, E = np.linalg.eigh(np.cov((pts - m).T)); e1, e2, e3 = E[:, 2], E[:, 1], E[:, 0]
        for a1, a2, a3 in ((e1, e2, e3), (e1, e3, e2)):
            if slot >= n * n: break
            a3 = np.cross(a1, a2)
            q = (pts - m); lo2 = np.array([(q @ a1).min(), (q @ a2).min()]) - .02; hi2 = np.array([(q @ a1).max(), (q @ a2).max()]) + .02
            R = tile * ss; col = np.zeros((R, R, 3), np.float32); nr = np.zeros((R, R, 3), np.float32); z = np.full((R, R), -1e9, np.float32)
            sx, sy = R / (hi2 - lo2)
            for i, (p, tx, ap) in enumerate(T):
                tri = p['idx'][order[i][st[i][k]:st[i][k + 1]]]
                if len(tri) == 0: continue
                u, inv = np.unique(tri, return_inverse=True); d = p['pos'][u] - m
                S = np.stack([((d @ a1) - lo2[0]) * sx, ((d @ a2) - lo2[1]) * sy, d @ a3], 1).astype(np.float32)
                raster(S, p['uv'][u], p['nor'][u], inv.reshape(-1, 3).astype(np.uint32), tx, ap, R, R, col, nr, z)
            c, a, _ = down(col, nr, z, ss); c = bleed(c, a)
            a = np.clip(a * 1.35, 0, 1)  # keep thin needles from vanishing
            y0, x0 = (slot // n) * tile, (slot % n) * tile
            a[0, :] = a[-1, :] = a[:, 0] = a[:, -1] = 0
            A[y0:y0 + tile, x0:x0 + tile, :3] = c; A[y0:y0 + tile, x0:x0 + tile, 3] = a * 255
            b = sum(map(len, V))
            q4 = np.array([m + a1 * x + a2 * y for x, y in ((lo2[0], lo2[1]), (hi2[0], lo2[1]), (hi2[0], hi2[1]), (lo2[0], hi2[1]))])
            V.append(q4); N.append(crown_normals(q4, cc, cr)); e = .6 / atlas
            U.append(np.array([[x0 / atlas + e, y0 / atlas + e], [(x0 + tile) / atlas - e, y0 / atlas + e], [(x0 + tile) / atlas - e, (y0 + tile) / atlas - e], [x0 / atlas + e, (y0 + tile) / atlas - e]]))
            dd = np.linalg.norm((q4 - cc) / cr, axis=1); ao = np.clip(.35 + .75 * dd * dd, .3, 1) * np.clip(.7 + .4 * (q4[:, 1] - lo[1]) / (hi[1] - lo[1]), 0, 1)
            C.append(np.stack([ao, np.clip(q4[:, 1] / hi[1], 0, 1), rng.random() * np.ones(4), np.ones(4)], 1)); I.append(np.array([[0, 1, 2], [0, 2, 3]]) + b); slot += 1
    V, N, U, C = map(np.concatenate, (V, N, U, C)); I = np.concatenate(I)
    print(name, 'cards', slot, 'of', n * n)
    pack.mesh(name + '_leaf', V * scale, N, U, I, C)
    save_webp(A, name + '_leaf.webp', 80)
    # wood
    W = []; lods = []
    for tt in ((trunk_t, branch_t),):
        for j, p in enumerate(trunk):
            s = simplify(p, tt[0] if j == 0 else tt[1], .03)
            h = np.clip(s['pos'][:, 1] / hi[1], 0, 1); s['col'] = np.stack([np.clip(.55 + .45 * h, 0, 1), h, np.zeros_like(h), np.ones_like(h)], 1); W.append(s)
            pack.mesh(f'{name}_wood{j}', s['pos'] * scale, s['nor'], s['uv'], s['idx'], s['col'])
            print('  wood', j, p['mat'], len(s['idx']))
            im = img(p['tex']['diff'], 512); save_webp(im, f'{name}_wood{j}.webp', 78)
    # impostor strip: 8 azimuths, colour(+alpha) and object-space normal
    vw, vh = 192, 384; ss = 2
    every = [(p, img(p['tex']['diff'], 1024), al if (p in leaves and al is not None) else full, p in leaves) for p in prims if 'diff' in p['tex']]
    H = max(p['pos'][:, 1].max() for p in prims) * 1.01; hw = max(np.abs(p['pos'][:, [0, 2]]).max() for p in prims)
    wd = max(hw * 2, H * vw / vh) ; ht = wd * vh / vw
    CI = np.zeros((vh, vw * 8, 4), np.float32); NI = np.zeros((vh, vw * 8, 3), np.float32)
    for v in range(8):
        a = v * np.pi / 4; f = np.array([np.sin(a), 0, np.cos(a)]); r = np.array([np.cos(a), 0, -np.sin(a)])
        R = (vh * ss, vw * ss); col = np.zeros(R + (3,), np.float32); nr = np.zeros(R + (3,), np.float32); z = np.full(R, -1e9, np.float32)
        for p, tx, ap, lf in every:
            P = p['pos']; el = .16
            up = np.array([0, np.cos(el), 0]) - f * np.sin(el); S = np.stack([(P @ r / wd + .5) * vw * ss, (P @ np.array([0., 1, 0])) / ht * vh * ss, P @ f], 1).astype(np.float32)
            nn = crown_normals(P, cc, cr).astype(np.float32) if lf else p['nor']
            if lf:
                dd = np.clip(np.linalg.norm((P - cc) / cr, axis=1), 0, 1.2); sh = (.5 + .5 * dd * dd).astype(np.float32)
                nn = (nn * .75 + p['nor'] * .25) * sh[:, None]
            raster(S, p['uv'], nn, p['idx'], tx, ap, vw * ss, vh * ss, col, nr, z)
        c, a_, nn = down(col, nr, z, ss); sh = np.clip(np.linalg.norm(nn, axis=2, keepdims=True), .3, 1)
        c = bleed(c * sh, a_, 20); a_ = np.clip(a_ * 1.25, 0, 1); a_[:, 0] = a_[:, -1] = 0; a_[-1] = 0
        CI[:, v * vw:(v + 1) * vw, :3] = c; CI[:, v * vw:(v + 1) * vw, 3] = a_ * 255
        nn = nn / np.maximum(np.linalg.norm(nn, axis=2, keepdims=True), 1e-4); nn[a_ < .02] = (0, .7, .7); NI[:, v * vw:(v + 1) * vw] = nn * 127 + 128
    return CI, NI, float(wd * scale), float(ht * scale)

if __name__ == '__main__':
    pk = Pack(); imp = []; meta = {}
    jobs = [
        ('pineA', 'pine_tree_01', 'pine_tree_01_a_LOD0', 288, 2048, 85, 900, 1500, ['pine_tree_01_twig'], ['pine_tree_01_trunk_a', 'pine_tree_01_bark'], [], 1.0),
        ('pineC', 'pine_tree_01', 'pine_tree_01_c_LOD0', 288, 2048, 85, 900, 1300, ['pine_tree_01_twig'], ['pine_tree_01_trunk_c', 'pine_tree_01_bark'], [], 1.0),
        ('oliveA', 'island_tree_01', 'island_tree_01_LOD0', 220, 2048, 97, 1800, 900, ['island_tree_01_leaves'], ['island_tree_01'], ['island_tree_01_branches'], 1.45),
        ('smallB', 'tree_small_02', 'tree_small_02_LOD0', 200, 2048, 102, 1200, 900, ['tree_small_02_leaves'], ['tree_small_02_trunk'], ['tree_small_02_branches'], 1.5),
        ('bushA', 'searsia_lucida', 'searsia_lucida_a_LOD0', 48, 1024, 102, 1, 1, ['searsia_lucida_leaves'], [], ['searsia_lucida', 'searsia_lucida_twigs'], .95),
        ('bushB', 'searsia_burchellii', 'searsia_burchellii_medium_LOD0', 48, 1024, 102, 1, 1, ['searsia_burchellii_leaves'], [], ['searsia_burchellii', 'searsia_burchellii_twigs'], .8),
        ('rooibos', 'wild_rooibos_bush', 'wild_rooibos_bush_a', 24, 1024, 146, 1, 1, ['wild_rooibos_bush_leaves'], [], ['wild_rooibos_bush', 'wild_rooibos_bush_twigs'], 1.3),
        ('fern', 'fern_02', 'fern_02_b', 18, 1024, 170, 1, 1, ['fern_02'], [], [], 1.1),
    ]
    only = sys.argv[1:]
    cache = {}
    for j in jobs:
        if only and j[0] not in only: continue
        if j[1] not in cache: cache = {j[1]: load_gltf(j[1])}
        ci, ni, w, h = process(pk, j[0], cache[j[1]][j[2]], j[1], *j[3:])
        meta[j[0]] = [w, h, len(imp)]; imp.append((ci, ni))
    C = np.concatenate([i[0] for i in imp]); N = np.concatenate([i[1] for i in imp])
    save_webp(C, 'impostor_c.webp', 82); save_webp(N, 'impostor_n.webp', 80)
    pk.d['_imp'] = dict(meta=meta, rows=len(imp)); pk.save('foliage.bin')
