/**
 * Geography. The mountain comes first (a drained coastal range); the highway is then *surveyed* across it:
 * an agent walks downhill holding a target grade along the contours, so bends happen because a spur or a gully
 * is in the way. Finally the terrain is cut and filled around the finished road.
 * Pure functions of the route seed: runs identically on the main thread, in workers and in Node tests.
 */
import { Noise, clamp, sat, smooth, lerp, wrapPi, rng } from './noise.ts';

export interface RouteDef { id: string; name: string; blurb: string; seed: number; length: number; startH: number; grade: number; gradeVar: number; dir: 1 | -1; flips: number[]; wander: number; sunAz: number; sunEl: number; forest: number; minR: number }
export const ROUTES: RouteDef[] = [
  { id: 'corniche', name: 'The Corniche', blurb: 'Fast sweepers above the sea, two hairpins', seed: 31, length: 4300, startH: 392, grade: .08, gradeVar: .026, dir: -1, flips: [1650, 2350], wander: .22, sunAz: -40, sunEl: 5.6, forest: .52, minR: 58 },
  { id: 'serpentine', name: 'Serpentine', blurb: 'Seven stacked hairpins. Slide or crash', seed: 201, length: 3900, startH: 462, grade: .095, gradeVar: .022, dir: 1, flips: [480, 900, 1330, 1800, 2270, 2720, 3200], wander: .16, sunAz: 36, sunEl: 8, forest: .62, minR: 36 },
  { id: 'headland', name: 'Headland Run', blurb: 'Steep, open and very quick', seed: 142, length: 4700, startH: 545, grade: .1, gradeVar: .034, dir: -1, flips: [2900, 3500], wander: .13, sunAz: -30, sunEl: 4.2, forest: .36, minR: 78 }
];
export const HALF_W = 3.65;       // asphalt half width
export const SHOULDER = 1.35;     // gravel shoulder
export interface RoadHit { s: number; lat: number; d: number; y: number; i: number }
export interface Leg { s: number; lat: number; d: number; y: number }

export class Geo {
  def: RouteDef; N: Noise; N2: Noise; n = 0;
  x!: Float32Array; y!: Float32Array; z!: Float32Array; th!: Float32Array; k!: Float32Array; g!: Float32Array; bank!: Float32Array; hw!: Float32Array;
  grid = new Map<number, number[]>(); falls: { s: number; side: number }[] = [];
  length = 0;
  constructor(def: RouteDef) { this.def = def; this.N = new Noise(def.seed); this.N2 = new Noise(def.seed * 7 + 3); this.survey(); }

  coast(z: number) { const N = this.N; return 330 * N.n(z / 1250, 3.1) + 95 * N.n(z / 390, 8.7) + 30 * N.n(z / 110, 1.9) + 9 * N.n(z / 37, 5.5); }

  /** Low-frequency mountain: what the surveyor sees. */
  macro(x: number, z: number) {
    const N = this.N, d = this.coast(z) - x;
    if (d < 0) return Math.max(-55, d * .16 - 1.5);
    const cl = Math.max(4, 30 + 30 * N.n(z / 240, 4.4)), cliff = cl * smooth(0, 16 + 10 * N.n(z / 90, 1), d - 9 * sat(1.2 - cl / 22));   // sea cliffs, dropping to pocket beaches
    let h = cliff + 640 * (1 - Math.exp(-d / 690)) + d * .11;
    const wx = z / 430 + .55 * N.n(d / 700, z / 800), spur = N.ridge(wx, d / 2300, 2);           // spurs and gullies running to the sea
    h += (spur - .42) * 150 * smooth(20, 480, d);
    h += N.fbm(x / 230, z / 230, 2) * 26 * smooth(30, 300, d);
    if (d > 900) h += (N.ridge(x / 1500 + 4, z / 1500, 4) - .35) * 620 * smooth(900, 3200, d);
    return h;
  }
  /** Natural ground with erosion detail, before any road exists. */
  natural(x: number, z: number, detail = 1) {
    const N = this.N2, d = this.coast(z) - x; let h = this.macro(x, z);
    if (d < 0) { // reefs and sea stacks
      const r = N.n(x / 46, z / 46) * .6 + N.n(x / 17, z / 17) * .4, near = smooth(-150, -12, d);
      return h + Math.max(0, r - .22) * 62 * near * near + N.n(x / 9, z / 9) * 1.6 * near;
    }
    const e = smooth(0, 60, d);
    h += (N.ridge(x / 95, z / 95, detail > .5 ? 4 : 2) - .4) * 17 * lerp(.35, 1, e);
    if (detail > .5) { h += N.fbm(x / 19, z / 19, 3) * 3.1; const b = N.n(x / 6.5, z / 6.5); h += b * b * b * 1.2; }
    return h;
  }

  private survey() {
    const D = this.def, r = rng(D.seed), N = this.N, ds = 1, n = Math.round(D.length / ds) + 1;
    const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), TH = new Float32Array(n), K = new Float32Array(n), G = new Float32Array(n);
    let z = 0, x = this.coast(0) - 300; for (let i = 0; i < 400; i++) { x += (this.macro(x, z) - D.startH) * .8; x = Math.min(x, this.coast(0) - 60); }
    let y = this.macro(x, z), side: number = D.dir, k = 0, hair = 0, hairR = 13, off = 0;
    const grad = (px: number, pz: number) => { const e = 16; return [(this.macro(px + e, pz) - this.macro(px - e, pz)) / (2 * e), (this.macro(px, pz + e) - this.macro(px, pz - e)) / (2 * e)]; };
    let th = side > 0 ? Math.PI / 2 : -Math.PI / 2; const flips = D.flips.slice();
    for (let i = 0; i < n; i++) {
      const s = i * ds; let grade = D.grade + D.gradeVar * (N.n(s / 260, 11.3) + .5 * N.n(s / 90, 2.2)); grade = clamp(grade, .035, .15);
      grade *= lerp(.55, 1, smooth(0, 90, s)) * lerp(.06, 1, smooth(0, 190, D.length - s)); { const over = y - this.macro(x, z); grade = clamp(grade + clamp((over - 2) * .0035, -.02, .04) * smooth(0, 120, s) * smooth(0, 200, D.length - s), .004, .142); } if (hair) grade = Math.min(grade, .075);
      X[i] = x; Y[i] = y; Z[i] = z; TH[i] = th; K[i] = k; G[i] = grade;
      const [gx, gz] = grad(x + Math.cos(th) * 22, z + Math.sin(th) * 22), m = Math.hypot(gx, gz) + 1e-4;
      if (flips.length && s >= flips[0] && !hair) { flips.shift(); side = -side; hairR = 11.5 + r() * 4.5; const c = Math.cos(th) * -gz - Math.sin(th) * -gx; hair = c > 0 ? 1 : -1; }
      // after a hairpin the road sits on its own embankment; it rejoins the hillside gradually instead of climbing back across itself
      const pre = flips.length ? smooth(170, 20, flips[0] - s) * 5 : 0, raw = this.macro(x, z) - y - pre; if (hair) off = Math.min(0, raw); else off *= .993;
      const err = raw - off, sa = clamp(grade / m + clamp(err / 42, -.55, .6), s < 60 ? -.3 : .035, .82), ca = Math.sqrt(1 - sa * sa);
      let tx = gz / m, tz = -gx / m; if (tz * side < 0) { tx = -tx; tz = -tz; }     // contour direction that runs up/down the coast
      let rx = 0, rz = 0; // keep clear of the leg above
      if (!hair) { let bd = 44; for (let j = Math.max(0, i - 900); j < i - 95; j += 6) { const dx = x - X[j], dz = z - Z[j], d = Math.hypot(dx, dz); if (d < bd) { bd = d; const w = (44 - d) / 44 * 1.5 / d; rx = dx * w; rz = dz * w; } } }
      rx -= smooth(85, 30, this.coast(z) - x) * 1.3; // never walk off the cliff
      const td = Math.atan2(tz * ca - gz / m * sa + rz, tx * ca - gx / m * sa + rx) + D.wander * (N.n(s / 74, 21.7) + .5 * N.n(s / 37, 4.1)) * (hair ? 0 : 1);
      let e = wrapPi(td - th), kd: number, jerk: number;
      if (hair) { if (e * hair < 0 && Math.abs(e) > 1.6) e += hair * 2 * Math.PI; kd = hair / hairR; jerk = .0065; if (e * hair < k * k / (2 * jerk) + .04) { hair = 0; kd = 0; } }
      else { kd = clamp(e / (18 + D.minR * .3), -1 / D.minR, 1 / D.minR); jerk = Math.abs(k) > 1.05 / D.minR ? .0065 : .0021; }
      k += clamp(kd - k, -jerk * ds, jerk * ds); th += k * ds; x += Math.cos(th) * ds; z += Math.sin(th) * ds; y -= grade * ds;
      if (y < 9) y = 9;
    }
    this.n = n; this.length = (n - 1) * ds; this.x = X; this.y = Y; this.z = Z; this.th = TH; this.k = K; this.g = G;
    const B = this.bank = new Float32Array(n), W = this.hw = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0, w = 0; for (let j = -14; j <= 14; j += 2) { const q = K[clamp(i + j, 0, n - 1)]; a += q; w += Math.abs(q); } B[i] = clamp(a / 15 * 2.4, -.1, .1); W[i] = HALF_W + clamp((w / 15 - .03) * 24, 0, 1.15); }
    for (let i = 0; i < n; i += 2) { const c = this.key(X[i], Z[i]); let l = this.grid.get(c); if (!l) this.grid.set(c, l = []); l.push(i); }
    // waterfalls belong where the road swings into a gully (mountain-side concave bends)
    const cand: { s: number; side: number; v: number }[] = [];
    for (let i = 260; i < n - 260; i += 10) { const up = this.uphill(i), kk = K[i] * up; if (kk < -.008 && Math.abs(K[i]) < .035) cand.push({ s: i, side: up, v: -kk + (this.N2.n(i / 50, 3) * .004) }); }
    cand.sort((a, b) => b.v - a.v); for (const c of cand) if (this.falls.length < 3 && this.falls.every(f => Math.abs(f.s - c.s) > 700)) this.falls.push({ s: c.s, side: c.side });
  }
  /** +1 if the mountain is on the right-hand (+lat) side of the road, else -1 */
  uphill(i: number) { const nx = -Math.sin(this.th[i]), nz = Math.cos(this.th[i]); return this.macro(this.x[i] + nx * 25, this.z[i] + nz * 25) > this.macro(this.x[i] - nx * 25, this.z[i] - nz * 25) ? 1 : -1; }
  private key(x: number, z: number) { return (Math.floor(x / 20) + 4096) * 8192 + Math.floor(z / 20) + 4096; }

  /** Sampled road frame at arclength s. lat>0 is toward (-sin th, cos th). */
  at(s: number, o: any = {}) {
    const f = clamp(s, 0, this.length - .001), i = f | 0, t = f - i, a = this;
    o.x = lerp(a.x[i], a.x[i + 1], t); o.y = lerp(a.y[i], a.y[i + 1], t); o.z = lerp(a.z[i], a.z[i + 1], t); o.th = lerp(a.th[i], a.th[i + 1], t);
    o.k = lerp(a.k[i], a.k[i + 1], t); o.g = lerp(a.g[i], a.g[i + 1], t); o.bank = lerp(a.bank[i], a.bank[i + 1], t); o.hw = lerp(a.hw[i], a.hw[i + 1], t);
    if (s < 0) { o.x += Math.cos(o.th) * s; o.z += Math.sin(o.th) * s; } else if (s > this.length) { const e = s - this.length; o.x += Math.cos(o.th) * e; o.z += Math.sin(o.th) * e; }
    return o;
  }
  /** Every distinct stretch of road passing within R of the point (stacked hairpins give several). */
  legs(x: number, z: number, R: number, out: Leg[]) {
    out.length = 0; const c = Math.ceil(R / 20), cx = Math.floor(x / 20), cz = Math.floor(z / 20), best: number[] = [], bd: number[] = [];
    for (let a = -c; a <= c; a++) for (let b = -c; b <= c; b++) {
      const l = this.grid.get((cx + a + 4096) * 8192 + cz + b + 4096); if (!l) continue;
      for (const i of l) { const dx = this.x[i] - x, dz = this.z[i] - z, d = dx * dx + dz * dz; if (d > R * R) continue;
        let g = -1; for (let q = 0; q < best.length; q++) if (Math.abs(best[q] - i) < 34) { g = q; break; }
        if (g < 0) { best.push(i); bd.push(d); } else if (d < bd[g]) { best[g] = i; bd[g] = d; } }
    }
    for (const i of best) out.push(this.project(x, z, i));
    return out;
  }
  private project(x: number, z: number, i: number): Leg {
    const th = this.th[i], c = Math.cos(th), s = Math.sin(th), dx = x - this.x[i], dz = z - this.z[i]; let lat = -dx * s + dz * c, al = dx * c + dz * s;
    al /= Math.max(.35, 1 - lat * this.k[i]); const S = clamp(i + clamp(al, -3, 3), 0, this.length - .001), j = S | 0, t = S - j;
    const px = lerp(this.x[j], this.x[j + 1], t), pz = lerp(this.z[j], this.z[j + 1], t), t2 = lerp(this.th[j], this.th[j + 1], t);
    const l2 = -(x - px) * Math.sin(t2) + (z - pz) * Math.cos(t2), d = Math.hypot(x - px, z - pz); lat = l2;
    return { s: S, lat, d: Math.max(d, Math.abs(l2)), y: lerp(this.y[j], this.y[j + 1], t) + this.camber(j, l2) };
  }
  camber(j: number, lat: number) { const e = this.hw[j] + SHOULDER, l = clamp(lat, -e, e), b = this.bank[j]; return -l * b - (1 - sat(Math.abs(b) * 14)) * Math.abs(l) * .018; }
  /** Nearest road frame; hint keeps the solver on the leg we are riding. */
  nearest(x: number, z: number, hint = -1): Leg | null {
    if (hint >= 0) { let i = clamp(Math.round(hint), 0, this.n - 2), bi = i, b = 1e9; for (let j = Math.max(0, i - 30); j <= Math.min(this.n - 2, i + 30); j++) { const d = (this.x[j] - x) ** 2 + (this.z[j] - z) ** 2; if (d < b) { b = d; bi = j; } } return this.project(x, z, bi); }
    const l = this.legs(x, z, 60, this.tmp2); let r: Leg | null = null; for (const q of l) if (!r || q.d < r.d) r = q; return r;
  }
  private tmp: Leg[] = []; private tmp2: Leg[] = [];
  /** out: [roadDist, cutMask, fallMask] */
  aux = new Float32Array(3);
  height(x: number, z: number, detail = 1): number {
    const L = this.legs(x, z, 46, this.tmp), A = this.aux; A[0] = 99; A[1] = 0; A[2] = 0;
    const h0 = this.natural(x, z, detail); if (!L.length) return h0;
    let sw = 1 / 46 ** 3 * 0, sh = 0; const N = this.N2, rough = N.n(x / 13, z / 13) * .5 + N.n(x / 5, z / 5) * .3;
    for (const l of L) {
      const j = l.s | 0, bed = this.hw[j] + SHOULDER, d = l.d, o = Math.max(0, d - bed - .3);
      if (d < A[0]) A[0] = d;
      let cs = 1.5 + 1.7 * sat(N.n(l.s / 60, 7) + .5) + rough * 1.1, fall = 0;
      for (const f of this.falls) { const q = Math.abs(l.s - f.s); if (q < 26 && Math.sign(l.lat) === f.side) { fall = smooth(26, 8, q); cs = lerp(cs, 4.6, fall); } }
      const cr = N.ridge(x / 9, z / 9 + l.y * .05, 3), od = Math.max(0, o - .9 - Math.min(2.6, o * .55) * (cr - .25) * 1.5), U = l.y + (o > 0 ? -.32 * sat(o / .5) * sat(1.9 - o * .7) : 0) + cs * od + od * od * .02, Lo = l.y - 1.15 * o - .02 * o * o + rough * Math.min(1, o * .2);
      let h = h0; const sk = Math.max(3 - Math.abs(h0 - U), 0), su = Math.min(h0, U) - sk * sk / 12 * smooth(0, 3, o); if (h0 > U - 3 && o > 0) h = lerp(su, h0, smooth(16, 46, d)); if (h0 > U) { A[1] = Math.max(A[1], smooth(.6, 3, h0 - U) * smooth(46, 26, d)); } else if (h < Lo) h = Lo + (h0 - Lo) * smooth(16, 46, d);
      if (fall) { h -= 1.1 * fall * smooth(5, 1, Math.abs(l.s - this.falls.reduce((a, b) => Math.abs(b.s - l.s) < Math.abs(a.s - l.s) ? b : a).s)) * smooth(.5, 3, o); A[2] = Math.max(A[2], fall); }
      if (o <= 0) h = l.y - .2 - .22 * smooth(bed, bed - 1.2, d); else h = lerp(l.y - .2, h, sat(o / .7));
      const w = 1 / (o * o * o + .02) * smooth(46, 34, d) + 1e-9; sw += w; sh += w * h;
    }
    const near = smooth(46, 40, A[0]); return lerp(h0, sh / sw, near);
  }
  /** Rideable surface: asphalt/shoulder if on a leg, otherwise ground. */
  forest(x: number, z: number, h: number) {
    const d = this.coast(z) - x, N = this.N2; if (h < 6 || d < 8) return 0;
    return sat(this.def.forest + .75 * N.n(x / 210, z / 210) + .5 * N.n(x / 62, z / 62) - smooth(560, 800, h) * .9 - smooth(70, 10, d) * .45);
  }
}
