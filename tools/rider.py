"""MakeHuman CC0 base mesh -> skinned downhill rider (race suit, slide gloves, pads, shoes)
plus helmet / truck castings sculpted as signed-distance fields."""
from common import *
import re
from skimage import measure
from scipy.ndimage import map_coordinates
MH = '/tmp/x/mhr'; CL = '/tmp/x/mh/package/public/data/proxies/clothes'
rng = np.random.default_rng(5)
V = []; groups = {}; g = None
for l in open(f'{MH}/base.obj'):
    if l.startswith('v '): V.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g = l.split()[1]
    elif l.startswith('f '): groups.setdefault(g, []).append([int(x.split('/')[0]) - 1 for x in l.split()[1:]])
V = np.array(V)
def target(n, k):
    for l in open(f'{MH}/{n}.target'):
        if l[0] in '#\n': continue
        a = l.split(); V[int(a[0])] += k * np.array([float(x) for x in a[1:4]])
target('caucasian-male-young', 1.0); target('universal-male-young-maxmuscle-averageweight', .25)
sk = json.load(open(f'{MH}/skel.json')); W0 = json.loads(open(f'{MH}/w.mhw').read())['weights']
J = {k: V[v].mean(0) for k, v in sk['joints'].items()}
B = sk['bones']; hd = lambda b: J[B[b]['head']]; tl = lambda b: J[B[b]['tail']]
BN = ['pelvis', 'spine', 'chest', 'neck', 'head'] + [x + s for s in 'LR' for x in ('clav', 'uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'toe')]
def mp(b):
    s = b[-1] if b[-2:] in ('.L', '.R') else ''; n = b.split('.')[0]
    if n in ('root', 'pelvis', 'spine05'): return 'pelvis'
    if n in ('spine04', 'spine03'): return 'spine'
    if n in ('spine02', 'spine01', 'breast'): return 'chest'
    if n in ('neck01', 'neck02'): return 'neck'
    for k, v in (('clavicle', 'clav'), ('shoulder01', 'clav'), ('upperarm', 'uarm'), ('lowerarm', 'farm'), ('wrist', 'hand'), ('metacarpal', 'hand'), ('finger', 'hand'),
                 ('upperleg', 'thigh'), ('lowerleg', 'shin'), ('foot', 'foot'), ('toe', 'toe')):
        if n.startswith(k): return v + s
    return 'head'
# pre-curl fingers into a relaxed grip
WF = {b: np.array(W0[b]) if b in W0 else np.zeros((0, 2)) for b in B}
def rotm(ax, a):
    ax = ax / np.linalg.norm(ax); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
for s, sg in (('L', 1), ('R', -1)):
    across = hd(f'finger5-1.{s}') - hd(f'finger2-1.{s}')
    for f in range(2, 6):
        M = {}; Mt = np.eye(4)
        for j in range(1, 4):
            b = f'finger{f}-{j}.{s}'; h = hd(b); R = np.eye(4); R[:3, :3] = rotm(across * sg, [.38, .5, .4][j - 1]); T = np.eye(4); T[:3, 3] = h; Ti = np.eye(4); Ti[:3, 3] = -h
            Mt = Mt @ T @ R @ Ti; M[b] = Mt.copy()
        D = np.zeros_like(V)
        for b, m in M.items():
            i = WF[b][:, 0].astype(int); w = WF[b][:, 1:2]
            D[i] += w * ((np.c_[V[i], np.ones(len(i))] @ m.T)[:, :3] - V[i])
        V += D
WT = np.zeros((len(V), len(BN)))
for b, a in WF.items():
    if len(a): np.add.at(WT, (a[:, 0].astype(int), BN.index(mp(b))), a[:, 1])
WT[WT.sum(1) == 0, 0] = 1; WT /= WT.sum(1, keepdims=True)

def cc(P, A, Q):
    """One Catmull-Clark step on quads; A = attribute block interpolated the same way."""
    X = np.hstack([P, A]); n = len(P); Q = np.array(Q); fp = X[Q].mean(1); E = {}; ef = []
    for fi, q in enumerate(Q):
        for k in range(4):
            e = (min(q[k], q[(k + 1) % 4]), max(q[k], q[(k + 1) % 4])); E.setdefault(e, []).append(fi)
    ek = list(E); eid = {e: i for i, e in enumerate(ek)}; ea = np.array(ek); ep = X[ea].mean(1); mid = ep.copy(); bnd = np.array([len(E[e]) < 2 for e in ek])
    for i, e in enumerate(ek):
        if not bnd[i]: ep[i] = (X[e[0]] + X[e[1]] + fp[E[e][0]] + fp[E[e][1]]) / 4
    cnt = np.zeros(n); F = np.zeros_like(X); np.add.at(F, Q.reshape(-1), np.repeat(fp, 4, 0)); np.add.at(cnt, Q.reshape(-1), 1)
    R = np.zeros_like(X); ec = np.zeros(n)
    for k in (0, 1): np.add.at(R, ea[:, k], mid); np.add.at(ec, ea[:, k], 1)
    k = np.maximum(cnt, 1)[:, None]; NV = (F / k + 2 * R / np.maximum(ec, 1)[:, None] + (k - 3) * X) / k
    isb = np.zeros(n, bool); BR = np.zeros_like(X); bc = np.zeros(n)
    for a in (0, 1): isb[ea[bnd, a]] = True; np.add.at(BR, ea[bnd, a], mid[bnd]); np.add.at(bc, ea[bnd, a], 1)
    NV[isb] = X[isb] * .5 + .5 * BR[isb] / np.maximum(bc[isb], 1)[:, None]
    NV[cnt == 0] = X[cnt == 0]; Y = np.vstack([NV, fp, ep]); NQ = []
    for fi, q in enumerate(Q):
        for k in range(4):
            e1 = eid[(min(q[k], q[(k + 1) % 4]), max(q[k], q[(k + 1) % 4]))]; e0 = eid[(min(q[k], q[k - 1]), max(q[k], q[k - 1]))]
            NQ.append([q[k], n + len(Q) + e1, n + fi, n + len(Q) + e0])
    return Y[:, :3], Y[:, 3:], NQ
def tri(Q): return np.array([t for q in Q for t in (((q[0], q[1], q[2]), (q[0], q[2], q[3])) if len(q) == 4 and q[2] != q[3] else ((q[0], q[1], q[2]),))])
def vnorm(P, T):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, T[:, k], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
def compact(P, A, Q):
    u, inv = np.unique(np.array(Q), return_inverse=True); return P[u], A[u], inv.reshape(-1, 4)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
jt = lambda n: J[n]
kneeP = {s: hd(f'lowerleg01.{s}') for s in 'LR'}; elbP = {s: hd(f'lowerarm01.{s}') for s in 'LR'}; wrP = {s: hd(f'wrist.{s}') for s in 'LR'}; ankP = {s: hd(f'foot.{s}') for s in 'LR'}
bi = BN.index; parts = []
def noise(P, f, seed):
    r = np.random.default_rng(seed); s = 0
    for i in range(6): d = r.normal(size=3); d /= np.linalg.norm(d); s = s + np.sin(P @ d * f * r.uniform(.7, 1.6) + r.uniform(0, 6.28))
    return s / 6
# --- suit
Q = [q for q in groups['helper-tights'] if len(q) == 4]
P, A, Q = compact(V, WT, Q); P, A, Q = cc(P, A, Q)
T = tri(Q); mat = np.zeros(len(P))
# heavy cloth bridges over anatomy: relax the torso strongly, limbs a little
import scipy.sparse as sp
ed = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); G = sp.coo_matrix((np.ones(len(ed)), (ed[:, 0], ed[:, 1])), shape=(len(P),) * 2).tocsr(); G = ((G + G.T) > 0).astype(float); G = sp.diags(1 / np.maximum(np.asarray(G.sum(1)).ravel(), 1)) @ G
tor = np.clip(A[:, [bi('pelvis'), bi('spine'), bi('chest')]].sum(1) * 1.3 + .7 * (A[:, bi('thighL')] + A[:, bi('thighR')]) * smooth(5., 8.5, P[:, 1] + 8.3), .08, 1)[:, None]
N = vnorm(P, T); P0 = P.copy()
for _ in range(70): P = P + (G @ P - P) * .6 * tor
P = P + N * np.clip(((P0 - P) * N).sum(1, keepdims=True), 0, .6) * 1.0  # never sink below the body
for _ in range(10): P = P + (G @ P - P) * .5 * tor
N = vnorm(P, T); off = np.full(len(P), .15)
off += .045 * smooth(0, 1, A[:, bi('chest')]) + .05 * (A[:, bi('thighL')] + A[:, bi('thighR')]) * .7
for s in 'LR':
    for C, r in ((kneeP[s], 1.0), (elbP[s], .8)):
        d = np.linalg.norm(P - C, axis=1); back = np.clip(-N[:, 2], 0, 1)
        off += np.sin(P[:, 1] * 9 + 2 * np.sin(P[:, 0] * 5)) * .05 * np.exp(-(d / (r * 1.1)) ** 2) * (.4 + back)
    off += .16 * np.exp(-(np.linalg.norm(P - wrP[s], axis=1) / .55) ** 2) * 0
    k = kneeP[s] + np.array([0, .12, .35]); d = (P - k) / np.array([.72, 1.05, .9]); m = smooth(1.05, .8, np.linalg.norm(d, axis=1)) * smooth(.05, .45, N[:, 2])
    off += .26 * m; mat = np.maximum(mat, m)
    eb = elbP[s]; outw = np.array([.0, -.1, -.35]); d = (P - eb - outw) / np.array([.62, .7, .7]); m = smooth(1.05, .8, np.linalg.norm(d, axis=1)) * smooth(.0, .4, -N[:, 2]); off += .14 * m; mat = np.maximum(mat, m)
off += .035 * noise(P, 3.2, 1) * (1 - mat) + .018 * noise(P * np.array([1, 2.2, 1]), 7, 2) * (1 - mat)
ch = (hd('spine02') + hd('spine01')) / 2; d = (P - ch - np.array([0, .9, -1.1])) / np.array([.75, 1.5, 1.3]); hump = smooth(1, .2, np.linalg.norm(d, axis=1)) * smooth(0, .6, -N[:, 2]); off += .32 * hump
keep = (A[:, bi('head')] < .3) & (A[:, [bi('footL'), bi('footR'), bi('toeL'), bi('toeR')]].sum(1) < .72)
P = P + N * off[:, None]; T = T[keep[T].all(1)]; parts.append(('suit', P, A, T, mat))
print('suit', P.min(0), P.max(0), len(T))
# --- gloves + neck from the body surface
body = [q for q in groups['body'] if len(q) == 4]; bq = np.array(body)
hw = WT[:, bi('handL')] + WT[:, bi('handR')]; nk = WT[:, bi('neck')] + WT[:, bi('head')]
Q = bq[(hw[bq] > .12).any(1)]; P, A, Q = compact(V, WT, Q); T = tri(Q); N = vnorm(P, T)
hh = A[:, bi('handL')] + A[:, bi('handR')]; P = P + N * (.05 + .10 * smooth(.8, .1, hh))[:, None]; parts.append(('glove', P, A, T, smooth(.65, .3, hh))); print('glove', len(T))
hy = hd('neck01')[1]; Q = bq[(nk[bq] > .3).all(1)]; Q = Q[(V[Q][:, :, 1] < hd('head')[1] + .1).all(1)]
P, A, Q = compact(V, WT, Q); T = tri(Q); N = vnorm(P, T); P = P + N * .07; parts.append(('neck', P, A, T, np.zeros(len(P)))); print('neck', len(T))
# --- shoes
j = json.load(open(f'{CL}/shoes05/shoes05.json')); ref = np.array(j['ref_vIdxs']); w = np.array(j['weights']); of = np.array(j['offsets'])
P = (V[ref] * w[..., None]).sum(1) + of; f = np.array(j['faces']).reshape(-1, 10); uv = np.array(j['uvs'][0]).reshape(-1, 2)
A = (WT[ref] * w[..., None]).sum(1); A = np.clip(A, 0, None)
for s in 'LR':
    sel = (P[:, 0] > 0) == (V[hd and ref[:, 0]][:, 0] > 0) 
key = {}; vp = []; vt = []; F = []
for r in f:
    ids = []
    for a, b in zip(r[1:5], r[6:10]):
        if (a, b) not in key: key[(a, b)] = len(vp); vp.append(a); vt.append(b)
        ids.append(key[(a, b)])
    F += [[ids[0], ids[1], ids[2]], [ids[0], ids[2], ids[3]]]
T0 = np.concatenate([f[:, [1, 2, 3]], f[:, [1, 3, 4]]]); N0 = vnorm(P, T0)
sh = dict(P=P[vp] + N0[vp] * .03, N=N0[vp], A=A[vp], T=np.array(F), uv=uv[vt])
im = np.asarray(Image.open(f'{CL}/shoes05/textures/shoes05_diffuse.png').convert('RGB').resize((512, 512), Image.LANCZOS))
save_webp(im, 'shoe.webp', 84)
# --- write
S = .1; y0 = sh['P'][:, 1].min(); ORG = np.array([0, y0, 0]); X = lambda P: (P - ORG) * S
pk = Pack()
def top4(A):
    i = np.argsort(-A, 1)[:, :4]; w = np.take_along_axis(A, i, 1); w = w / w.sum(1, keepdims=True); w8 = np.round(w * 255).astype(np.int32); w8[:, 0] += 255 - w8.sum(1); return i.astype(np.uint8), w8.astype(np.uint8)
def emit(name, P, N, A, T, uv, col):
    i, w = top4(A); u = np.unique(T); rm = np.full(len(P), -1); rm[u] = np.arange(len(u))
    pk.mesh(name, X(P[u]), N[u], uv[u], rm[T].astype(np.uint32), col[u], dict(si=i[u], sw=w[u]))
Ps, Ns, As, Ts, Cs = [], [], [], [], []; b = 0
for k, (n, P, A, T, m) in enumerate(parts):
    N = vnorm(P, T); Ps.append(P); Ns.append(N); As.append(A); Ts.append(T + b); b += len(P)
    Cs.append(np.stack([m, np.full(len(P), k / 4.), np.zeros(len(P)), np.ones(len(P))], 1))
P, N, A, T, C = map(np.concatenate, (Ps, Ns, As, Ts, Cs)); emit('body', P, N, A, T, np.zeros((len(P), 2)), C)
emit('shoes', sh['P'], sh['N'], sh['A'], sh['T'], np.c_[sh['uv'][:, 0], 1 - sh['uv'][:, 1]], np.ones((len(sh['P']), 4)))
hc = V[[i for i in range(13380) if WT[i, bi('head')] > .9]]; hlo, hhi = hc.min(0), hc.max(0); print('head', hlo, hhi)
HC = X(np.array([0, (hhi[1] + hlo[1]) / 2 + .12, (hhi[2] + hlo[2]) / 2 - .05]))
JT = dict(pelvis=X((hd('upperleg01.L') + hd('upperleg01.R')) / 2 + [0, .55, 0]), spine=X(hd('spine04')), chest=X(hd('spine02')), neck=X(hd('neck01')), head=X(hd('head')), headC=HC)
for s in 'LR':
    JT.update({'clav' + s: X(hd('clavicle.' + s)), 'uarm' + s: X(hd('upperarm01.' + s)), 'farm' + s: X(elbP[s]), 'hand' + s: X(wrP[s]), 'handEnd' + s: X(hd('finger3-1.' + s)), 'palmN' + s: None,
               'thigh' + s: X(hd('upperleg01.' + s)), 'shin' + s: X(kneeP[s]), 'foot' + s: X(ankP[s]), 'toe' + s: X(hd('toe2-1.' + s)), 'toeEnd' + s: X(tl('toe2-3.' + s))})
    a, b_, c_ = hd('finger2-1.' + s), hd('finger5-1.' + s), wrP[s]; n = np.cross(a - c_, b_ - c_); n /= np.linalg.norm(n); JT['palmN' + s] = n * (1 if s == 'L' else -1)
pk.d['_sk'] = dict(bones=BN, joints={k: [float(x) for x in v] for k, v in JT.items()})
print({k: np.round(v, 3).tolist() for k, v in JT.items()})
# ================= SDF castings
def sdf_mesh(name, fn, lo, hi, h, tris, colfn=None):
    ax = [np.arange(l, u + h, h) for l, u in zip(lo, hi)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).astype(np.float32); D = fn(G[..., 0], G[..., 1], G[..., 2]).astype(np.float32)
    v, t, n, _ = measure.marching_cubes(D, 0, gradient_direction='ascent'); gr = np.stack(np.gradient(D), -1); nn = np.stack([map_coordinates(gr[..., k], v.T, order=1) for k in range(3)], 1)
    P = v * h + np.array(lo); T = t.astype(np.uint32)
    fnm = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); 
    if (fnm * nn[T[:, 0]]).sum() < 0: T = T[:, ::-1]
    s = simplify(dict(pos=P.astype(np.float32), nor=nn.astype(np.float32), uv=np.c_[P[:, 0], P[:, 1]].astype(np.float32), idx=T), tris, .02)
    c = colfn(s['pos']) if colfn else np.ones((len(s['pos']), 4)); pk.mesh(name, s['pos'], s['nor'], s['uv'], s['idx'], c); print(name, len(t), '->', len(s['idx']))
L = lambda *a: np.sqrt(sum(x * x for x in a))
def ell(x, y, z, c, r):
    a, b, d = (x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]; k0 = L(a, b, d); k1 = L(a / r[0], b / r[1], d / r[2]); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
smin = lambda a, b, k: np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k); smax = lambda a, b, k: -smin(-a, -b, k)
def rbox(x, y, z, c, b, r):
    q = [np.abs(p - c[i]) - b[i] + r for i, p in enumerate((x, y, z))]; return L(*[np.maximum(p, 0) for p in q]) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
def outer(x, y, z):
    d = ell(x, y, z, (0, .012, -.004), (.121, .136, .146)); d = smin(d, ell(x, y, z, (0, .0, -.075), (.098, .105, .125)), .05)
    d = smin(d, ell(x, y, z, (0, -.078, .062), (.092, .062, .104)), .045); d = smin(d, ell(x, y, z, (0, -.06, -.03), (.108, .085, .112)), .03)
    return smax(d, -(y + .128 + .10 * np.abs(z + .02) * (z < 0) * .4), .02)
def port(x, y, z): return smax(rbox(x, y, z, (0, .008 + 0, .14), (.115, .046, .125), .035), -(z - .012 - .0 * y), .02)
def inner(x, y, z): return smin(ell(x, y, z, (0, .008, -.005), (.098, .114, .122)), np.maximum(L(x / 1.0, (z + .012) / 1.12) - .083, y - .0), .02)
def shell(x, y, z):
    o = outer(x, y, z); d = smax(o, -inner(x, y, z), .006); d = smax(d, -port(x, y, z), .007)
    groove = np.abs(np.abs(x) - .050 - .10 * (.12 - y) * .3) - .0022; d = smax(d, -np.maximum(np.maximum(groove, -(o + .0035)), -(y - .05)), .002)
    for sx in (-1, 1):
        d = smax(d, -rbox(x, y, z, (sx * .034, -.092, .165), (.021, .0055, .03), .005), .004); d = smax(d, -rbox(x, y, z, (sx * .030, -.073, .165), (.017, .0045, .03), .004), .004)
        d = smin(d, np.maximum(L(y - .012, z - .004) - .0165, np.abs(np.abs(x) - .1195) - .006), .003)
    lip = np.maximum(np.abs(o) - .0035, np.abs(port(x, y, z)) - .006); return smin(d, lip, .004)
def shellcol(P):
    x, y, z = P.T; o = port(x, y, z); trim = smooth(.0105, .008, np.abs(o)) * smooth(-.012, -.004, outer(x, y, z)); ins = smooth(-.008, -.013, outer(x, y, z)); bot = smooth(-.112, -.119, y); vent = smooth(-.004, -.007, outer(x, y, z))
    return np.stack([np.clip(np.maximum.reduce([trim, bot]), 0, 1), np.maximum(ins, vent * .8), np.zeros_like(x), np.ones_like(x)], 1)
sdf_mesh('helmet', shell, (-.14, -.15, -.235), (.14, .165, .19), .0022, 9000, shellcol)
sdf_mesh('visor', lambda x, y, z: smax(np.abs(outer(x, y, z) + .0052) - .0016, port(x, y, z) - .006, .002), (-.14, -.06, -.02), (.14, .08, .175), .0021, 1600)
# truck, axle along x, deck side +y, kingpin side +z
def cap(x, y, z, a, b, r0, r1):
    a, b = np.array(a), np.array(b); d = b - a; t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d @ d), 0, 1); return L(x - a[0] - t * d[0], y - a[1] - t * d[1], z - a[2] - t * d[2]) - (r0 + (r1 - r0) * t)
def hanger(x, y, z):
    ax = np.abs(x); d = cap(ax, y, z, (0, 0, 0), (.080, 0, 0), .0125, .0098); d = smin(d, cap(ax, y, z, (0, .012, -.020), (.046, 0, 0), .0115, .008), .012)
    d = smin(d, cap(x, y, z, (0, .006, -.01), (0, .031, -.034), .012, .0062), .012); r = cap(x, y, z, (0, .004, .018), (0, .013, .027), .0205, .0205); d = smin(d, np.maximum(r, np.abs(((y - .0085) * .707 + (z - .0225) * .707)) - .0065), .012)
    d = smax(d, -cap(x, y, z, (0, -.02, -.006), (0, .05, .064), .0085, .0085), .003); d = smax(d, -rbox(ax, y, z, (.040, .0, -.018), (.017, .02, .0045), .003), .003); return np.maximum(d, ax - .0825)
def base(x, y, z):
    d = rbox(x, y, z, (0, .0585, -.002), (.0285, .0035, .044), .003); d = smin(d, cap(x, y, z, (0, .054, -.046 + .012), (0, .033, -.037), .015, .0105), .012)
    k = cap(x, y, z, (0, .052, .014), (0, .030, .044 - .002), .017, .0125); d = smin(d, np.maximum(k, -(y - .034)), .012); d = smax(d, -cap(x, y, z, (0, .031, -.034), (0, .024, -.03), .0075, .0075), .002); return smax(d, y - .062, .001)
sdf_mesh('hanger', hanger, (-.09, -.03, -.06), (.09, .06, .06), .0011, 3200); sdf_mesh('base', base, (-.035, .015, -.06), (.035, .068, .06), .0009, 1600)
pk.save('rider.bin')
# --- rocks and stones
rk = Pack()
for src, node, nm, t in (('namaqualand_boulder_02', 'boulder_02', 'rockA', 1500), ('namaqualand_boulder_04', 'boulder_04', 'rockB', 1300), ('coast_rocks_05', 'coast_rocks_05', 'rockC', 2200)):
    p = load_gltf(src)[node][0]
    for l, k in ((0, t), (1, t // 7)):
        s = simplify(p, k, .2); rk.mesh(f'{nm}{l}', s['pos'], s['nor'], s['uv'], s['idx']); print(nm, l, len(s['idx']))
    save_webp(img(p['tex']['diff'], 1024), nm + '_d.webp', 80); save_webp(img(p['tex']['nor'], 1024), nm + '_n.webp', 84)
g = load_gltf('namaqualand_stones_01')
for q in 'abcde':
    p = g['namaqualand_stones_01_' + q][0]; s = simplify(p, 60, 1.); s['pos'] = s['pos'] - (s['pos'].min(0) + s['pos'].max(0)) / 2; r = np.abs(s['pos']).max(); rk.mesh('stone_' + q, s['pos'] / r, s['nor'], s['uv'], s['idx']); print(q, len(s['idx']))
save_webp(img(p['tex']['diff'], 512), 'stone_d.webp', 80); rk.save('rocks.bin')
