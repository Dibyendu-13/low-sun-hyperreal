/** Off-thread world builder: terrain tiles, grass cells and vegetation/rock scatter. */
import { Geo, ROUTES, SHOULDER } from './gen';
import { hash2, lerp, sat, smooth, clamp } from './noise';
let G: Geo; const N = 32;
function tile(x0: number, z0: number, size: number) {
  const st = size / N, W = N + 3, H = new Float32Array(W * W), A = new Uint8Array(W * W * 4), det = st < 12 ? 1 : 0; let lo = 1e9, hi = -1e9;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = x0 + (i - 1) * st, z = z0 + (j - 1) * st; let h = G.height(x, z, det); const a = G.aux, k = (j * W + i) * 4;
    if (st >= 2 && a[0] < 5 + st) h -= st * .42; H[j * W + i] = h; lo = Math.min(lo, h); hi = Math.max(hi, h);
    A[k] = clamp(a[0] / 32, 0, 1) * 255; A[k + 1] = a[1] * 255; A[k + 2] = G.forest(x, z, h) * 255; A[k + 3] = a[2] * 255; }
  const V = (N + 1) * (N + 1) + 4 * (N + 1), P = new Float32Array(V * 3), Q = new Int8Array(V * 4), C = new Uint8Array(V * 4); let v = 0;
  const put = (i: number, j: number, dy: number) => { const k = (j + 1) * W + i + 1; P[v * 3] = i * st; P[v * 3 + 1] = H[k] - dy; P[v * 3 + 2] = j * st; let nx = H[k - 1] - H[k + 1], nz = H[k - W] - H[k + W], ny = 2 * st; const l = 127 / Math.hypot(nx, ny, nz); Q[v * 4] = nx * l; Q[v * 4 + 1] = ny * l; Q[v * 4 + 2] = nz * l; C.set(A.subarray(k * 4, k * 4 + 4), v * 4); v++; };
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(i, j, 0); const sk = st * 1.6 + .3;
  for (let i = 0; i <= N; i++) put(i, 0, sk); for (let i = 0; i <= N; i++) put(i, N, sk); for (let i = 0; i <= N; i++) put(0, i, sk); for (let i = 0; i <= N; i++) put(N, i, sk);
  return { P, Q, C, lo: lo - sk, hi };
}
const nrm = (x: number, z: number, h: number) => { const e = .7; return Math.hypot(G.height(x + e, z) - h, G.height(x, z + e) - h) / e; };
/** grass: x,y,z,scale | rot,dry,type,rand */
function grass(x0: number, z0: number, S: number) {
  const out: number[] = [], n = Math.round(S / .37), n2 = G.N2; let lo = 1e9, hi = -1e9;
  // bilinear height lattice keeps this cheap
  const m = 9, ht = new Float32Array(m * m), dr = new Float32Array(m * m), cu = new Float32Array(m * m); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { ht[j * m + i] = G.height(x0 + i / (m - 1) * S, z0 + j / (m - 1) * S); dr[j * m + i] = G.aux[0]; cu[j * m + i] = G.aux[1]; }
  const bl = (a: Float32Array, u: number, v: number) => { const x = Math.min(u * (m - 1), m - 1.001), y = Math.min(v * (m - 1), m - 1.001), i = x | 0, j = y | 0, f = x - i, g = y - j, k = j * m + i; return lerp(lerp(a[k], a[k + 1], f), lerp(a[k + m], a[k + m + 1], f), g); };
  for (let q = 0; q < n * n; q++) { const i = q % n, j = (q / n) | 0, r1 = hash2(x0 * 7 + i, z0 * 7 + j, 1), r2 = hash2(x0 * 7 + i, z0 * 7 + j, 2), r3 = hash2(x0 * 7 + i, z0 * 7 + j, 3), u = (i + r1) / n, v = (j + r2) / n, x = x0 + u * S, z = z0 + v * S;
    const d = bl(dr, u, v); if (d < 4.95) continue; let h = bl(ht, u, v); if (h < 5) continue; const cut = bl(cu, u, v), f = G.forest(x, z, h);
    const patchy = n2.n(x / 7, z / 7) * .5 + n2.n(x / 2.3, z / 2.3) * .45; let p = .74 + patchy - cut * 1.1 - f * .25; if (d < 6.4) p *= .3 + .5 * smooth(4.9, 6.4, d); if (r3 > p) continue;
    if (d < 9) { h = G.height(x, z); if (G.aux[0] < 5) continue; }
    const tall = .62 + .6 * sat(n2.n(x / 11, z / 11 + 9) + .4) + (hash2(i, j, x0) - .5) * .3, pam = n2.n(x / 19, z / 19 + 40) > .52 && r3 < .012 ? 1 : 0;
    out.push(x - x0, h, z - z0, pam ? 1.5 + r1 : tall * lerp(.6, 1, smooth(4.9, 8, d)), r1 * 6.283, sat(.80 + n2.n(x / 27, z / 27) * .9 - f * .55), pam, r2); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  // shuffle so distant cells can draw just the first part
  const c = out.length / 8, F = new Float32Array(out); for (let i = c - 1; i > 0; i--) { const j = (hash2(i, x0, z0) * (i + 1)) | 0; for (let k = 0; k < 8; k++) { const t = F[i * 8 + k]; F[i * 8 + k] = F[j * 8 + k]; F[j * 8 + k] = t; } }
  return { F, lo, hi };
}
/** plants: x,y,z,scale | rot,type,tint,rand ; rocks same layout */
function plants(x0: number, z0: number, S: number) {
  const out: number[] = [], rk: number[] = [], n = Math.round(S / 3.05), n2 = G.N2; let lo = 1e9, hi = -1e9;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = (k: number) => hash2(x0 + i * 3, z0 + j * 3, k), x = x0 + (i + r(1)) / n * S, z = z0 + (j + r(2)) / n * S, cd = G.coast(z) - x; if (cd < -130) continue;
    const h = G.height(x, z), d = G.aux[0], cut = G.aux[1]; if (h < -9) continue; if (d < 5.7) continue; const u = r(3), sl = nrm(x, z, h);
    // rocks: talus under cuts, outcrops on steep ground, wave-worn boulders at the waterline
    const shore = h < 6 && cd < 60, pr = shore ? .34 : cut > .3 ? (d < 9 ? .10 : .02) : .012 + .05 * smooth(.9, 1.6, sl);
    if (r(7) < pr) { const s = shore ? 1.2 + 4.5 * r(8) ** 3 : .25 + 1.3 * r(8) ** 4 + (sl > 1 ? .6 * r(9) : 0); if (d > 5.9 + s * 1.3) { rk.push(x, h - s * .18, z, s, r(9) * 6.283, (r(10) * 3) | 0, .8 + .35 * r(11), r(12)); lo = Math.min(lo, h - 3); hi = Math.max(hi, h + 6); } continue; }
    if (h < 7) continue; const f = G.forest(x, z, h), pine = n2.n(x / 170, z / 170 + 30) + .2 * n2.n(x / 40, z / 40), veg = sat(.92 + .75 * n2.n(x / 34, z / 34 + 70) + .35 * n2.n(x / 11, z / 11)); let type = -1, s = 1;
    if (u < .155 * f * smooth(1.7, 1.0, sl) && d > 8.8 && cut < .4) { type = pine > .02 ? (r(4) < .5 ? 0 : 1) : r(4) < .72 ? 2 : 3; s = type < 2 ? .62 + .5 * r(5) : .85 + .6 * r(5); if (d < 11) s *= .8; }
    else if (u > .24 && u < .24 + .74 * veg * (cut > .45 ? .34 : 1) * smooth(4.2, 2.6, sl)) { const q = r(4); type = f > .7 && q < .3 ? 7 : q < .42 ? 4 : q < .78 ? 5 : 6; s = type === 7 ? .9 + .8 * r(5) : (type === 6 ? 1.2 : .62) + .85 * r(5); if (d < 7.4) s *= .55; }
    if (type < 0) continue; out.push(x, h - (type < 4 ? .12 : .06), z, s, r(6) * 6.283, type, .78 + .4 * r(11), r(12)); lo = Math.min(lo, h); hi = Math.max(hi, h + (type < 4 ? 20 : 3) * s);
  }
  // order: trees first inside a random shuffle, so thinning in the distance keeps silhouettes
  const c = out.length / 8, id = Array.from({ length: c }, (_, i) => i).sort((a, b) => ((out[a * 8 + 5] < 4 ? 0 : 1) - (out[b * 8 + 5] < 4 ? 0 : 1)) || out[a * 8 + 7] - out[b * 8 + 7]), F = new Float32Array(c * 8); id.forEach((o, i) => { for (let k = 0; k < 8; k++) F[i * 8 + k] = out[o * 8 + k]; });
  let trees = 0; while (trees < c && F[trees * 8 + 5] < 4) trees++;
  return { F, R: new Float32Array(rk), lo, hi, trees };
}
self.onmessage = (e: MessageEvent) => {
  const m = e.data; if (m.t === 'init') { G = new Geo(ROUTES.find(r => r.id === m.id)!); return; }
  const o: any = m.t === 'tile' ? tile(m.x, m.z, m.s) : m.t === 'grass' ? grass(m.x, m.z, m.s) : plants(m.x, m.z, m.s);
  const tr = Object.values(o).filter((v: any) => ArrayBuffer.isView(v)).map((v: any) => v.buffer); (self as any).postMessage({ id: m.id, gen: m.gen, o }, tr);
};
