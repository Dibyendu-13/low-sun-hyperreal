/**
 * Downhill longboard dynamics at a fixed 120 Hz. SI units throughout.
 * Heading convention: angles in the XZ plane, + = turning right; lat>0 = right of centreline.
 */
import { Geo, SHOULDER } from '../world/gen.ts';
import type { Leg } from '../world/gen.ts';
import { Noise, clamp, lerp, sat, smooth, wrapPi, rng } from '../world/noise.ts';
export const DT = 1 / 120, G = 9.81, MASS = 84, RHO = 1.2;
export interface Input { tuck: boolean; brake: boolean; steer: number; slide: boolean }
export const noInput = (): Input => ({ tuck: false, brake: false, steer: 0, slide: false });
export type Ev = 'land' | 'scrape' | 'crash' | 'push' | 'slideStart' | 'slideEnd' | 'gravel' | 'finish' | 'wobble';

/** Static per-route tables: guardrails, damp asphalt, racing line, corner speeds. */
export class RouteInfo {
  geo: Geo; railL: Uint8Array; railR: Uint8Array; wet: Float32Array; line: Float32Array; vmax: Float32Array; N: Noise; lineK: Float32Array;
  constructor(geo: Geo) {
    this.geo = geo; const n = geo.n; this.N = new Noise(geo.def.seed + 991); this.railL = new Uint8Array(n); this.railR = new Uint8Array(n); this.wet = new Float32Array(n);
    for (let i = 0; i < n; i += 4) for (const sd of [-1, 1]) {
      const th = geo.th[i], nx = -Math.sin(th) * sd, nz = Math.cos(th) * sd, e = geo.hw[i], drop = geo.y[i] - Math.min(geo.height(geo.x[i] + nx * (e + 7), geo.z[i] + nz * (e + 7), 0), geo.height(geo.x[i] + nx * (e + 13), geo.z[i] + nz * (e + 13), 0));
      const bend = Math.abs(geo.k[i]) > .012 ? 1 : 0; if (drop > 3.6 - bend * 1.6 && this.N.n(i / 85, sd * 9) > -.42 - bend * .5) (sd < 0 ? this.railL : this.railR).fill(1, i, i + 4);
    }
    for (const a of [this.railL, this.railR]) { let st = 0; for (let i = 1; i <= n; i++) if (i === n || a[i] !== a[i - 1]) { const len = i - st; if (a[st] ? len < 20 : len < 14 && st > 0) a.fill(a[st] ? 0 : 1, st, i); st = i; } a.fill(0, 0, 24); }
    for (let i = 0; i < n; i++) { let w = smooth(.42, .7, this.N.n(i / 46, 77)) * .75; for (const f of geo.falls) w = Math.max(w, .62 * smooth(34, 10, Math.abs(i - f.s))); this.wet[i] = w; }
    // racing line: elastic band relaxed inside the asphalt
    const st = 6, m = Math.floor((n - 1) / st) + 1, la = new Float32Array(m), px = (i: number, l: number) => geo.x[i] - Math.sin(geo.th[i]) * l, pz = (i: number, l: number) => geo.z[i] + Math.cos(geo.th[i]) * l;
    for (let it = 0; it < 700; it++) for (let a = 1; a < m - 1; a++) {
      const i = a * st, mx = (px(i - st, la[a - 1]) + px(i + st, la[a + 1])) / 2, mz = (pz(i - st, la[a - 1]) + pz(i + st, la[a + 1])) / 2, L = geo.hw[i] - 1.0;
      const t = (mx - geo.x[i]) * -Math.sin(geo.th[i]) + (mz - geo.z[i]) * Math.cos(geo.th[i]); la[a] = clamp(la[a] + (t - la[a]) * .9, -L, L);
    }
    this.line = new Float32Array(n); this.lineK = new Float32Array(n); this.vmax = new Float32Array(n);
    for (let i = 0; i < n; i++) { const f = i / st, a = Math.min(m - 2, f | 0); this.line[i] = lerp(la[a], la[a + 1], Math.min(1, f - a)); }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 6), c = Math.min(n - 1, i + 6), b = (a + c) >> 1; const x1 = px(a, this.line[a]), z1 = pz(a, this.line[a]), x2 = px(b, this.line[b]), z2 = pz(b, this.line[b]), x3 = px(c, this.line[c]), z3 = pz(c, this.line[c]);
      const cr = (x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1), l = Math.hypot(x2 - x1, z2 - z1) * Math.hypot(x3 - x2, z3 - z2) * Math.hypot(x3 - x1, z3 - z1); this.lineK[i] = l > 0 ? 2 * cr / l : 0; }
    for (let i = 0; i < n; i++) { const mu = .62 - this.wet[i] * .12; this.vmax[i] = Math.min(34, Math.sqrt(G * (mu + Math.sign(-this.lineK[i]) * -0 + Math.abs(geo.bank[i]) * .6) / Math.max(1e-4, Math.abs(this.lineK[i])))); }
    for (let i = n - 2; i >= 0; i--) { const dec = 3.1 - G * geo.g[i]; this.vmax[i] = Math.min(this.vmax[i], Math.sqrt(this.vmax[i + 1] ** 2 + 2 * dec)); }
  }
  rough(s: number, lat: number, hw: number) { const N = this.N, a = .16 + .12 * N.n(s / 23, lat / 3) + .3 * smooth(.35, .6, N.n(s / 38, 5)); return Math.abs(lat) > hw ? 1 : sat(a); }
}

export class Rider {
  info: RouteInfo; geo: Geo; rand = Math.random;
  x = 0; y = 0; z = 0; v = 0; psi = 0; beta = 0; betaV = 0; lean = 0; leanV = 0; s = 0; lat = 0; pitch = 0; surfBank = 0; th = 0; hw = 3.6;
  tuck = 0; stand = 0; slideAmt = 0; slideDir = 1; sliding = false; pushPhase = 0; pushing = 0; wobble = 0; wobPh = 0; shimmy = 0; wheelRot = 0; traction = 1; aLat = 0; aLong = 0; rough = 0; wet = 0; offroad = 0; steer = 0;
  dist = 0; time = 0; topSpeed = 0; driftScore = 0; driftRun = 0; bestDrift = 0; slipT = 0; crashed = false; crashT = 0; crashes = 0; finished = false; cvx = 0; cvy = 0; cvz = 0; grace = 0; compress = 0; scrape = 0; invulnerable = false;
  events: { t: Ev; v: number }[] = []; assist = .72; steerSense = 1; cs = 0;
  constructor(info: RouteInfo) { this.info = info; this.geo = info.geo; }
  reset(s = 6, lat = 0, v = 0) {
    const f = this.geo.at(s); Object.assign(this, { x: f.x - Math.sin(f.th) * lat, z: f.z + Math.cos(f.th) * lat, psi: f.th, v, beta: 0, betaV: 0, lean: 0, leanV: 0, s, lat, sliding: false, slideAmt: 0, wobble: 0, crashed: false, crashT: 0, slipT: 0, tuck: 0, stand: 0, grace: 1.5, aLat: 0, offroad: 0, scrape: 0, driftRun: 0, pushing: 0, finished: false, steer: 0 });
    this.surface();
  }
  private leg: Leg | null = null;
  private surface() {
    const g = this.geo, l = this.leg = g.nearest(this.x, this.z, this.s)!; this.s = l.s; this.lat = l.lat; const j = l.s | 0; this.hw = g.hw[j]; this.th = g.th[j];
    const edge = this.hw + SHOULDER, al = Math.abs(l.lat); this.offroad = al > this.hw ? smooth(this.hw, this.hw + .4, al) : 0;
    const e = this.info.rough(l.s, l.lat, this.hw); this.rough = e; this.wet = al < this.hw ? this.info.wet[j] : 0;
    this.y = al < edge ? l.y : lerp(l.y, g.height(this.x, this.z), smooth(edge, edge + .6, al));
    const d = wrapPi(this.psi - this.th), b = g.bank[j]; this.surfBank = b * Math.cos(d); this.pitch = -(g.g[j] * Math.cos(d) + b * Math.sin(d));
  }
  ev(t: Ev, v = 1) { if (this.events.length < 24) this.events.push({ t, v }); }
  crash(vn = 0) {
    if (this.crashed || this.invulnerable) return; this.crashed = true; this.crashT = 0; this.crashes++; this.endDrift(false); const c = Math.cos(this.psi), s = Math.sin(this.psi);
    this.cvx = c * this.v; this.cvz = s * this.v; this.cvy = Math.min(3.2, .6 + this.v * .05) + this.pitch * this.v; this.sliding = false; this.ev('crash', this.v + vn);
  }
  private endDrift(ok: boolean) { if (this.driftRun > 25 && ok) { this.driftScore += Math.round(this.driftRun); this.bestDrift = Math.max(this.bestDrift, Math.round(this.driftRun)); this.ev('slideEnd', Math.round(this.driftRun)); } this.driftRun = 0; }

  step(inp: Input, dt = DT) {
    if (this.crashed) { this.crashT += dt; this.v = Math.max(0, this.v - 5.5 * dt); return; }
    const g = this.geo, j = this.s | 0, v = this.v; this.grace = Math.max(0, this.grace - dt); this.scrape = Math.max(0, this.scrape - dt * 3);
    const canPush = inp.tuck && v < 4.6 && !inp.slide, wantTuck = inp.tuck && !canPush && !inp.slide ? 1 : 0;
    this.tuck += (wantTuck - this.tuck) * (1 - Math.exp(-dt * (wantTuck ? 2.6 : 3.6))); this.stand += ((inp.brake ? 1 : 0) - this.stand) * (1 - Math.exp(-dt * 4));
    // --- lateral demand -> roll angle -> path curvature
    this.steer += clamp(inp.steer - this.steer, -dt * 5.5, dt * 5.5);
    const mu = lerp(.84 - .2 * this.wet, .42, this.offroad), aCap = Math.min(.74 * G * lerp(1, .92, this.tuck), v * v / 5.2), kRoad = g.k[Math.min(g.n - 1, j + Math.round(v * .22))];
    const follow = this.assist * clamp(kRoad * v * v, -.5 * G, .5 * G) + this.assist * (-wrapPi(this.psi - this.th) * v * .55) * (1 - Math.abs(this.steer));
    const same = Math.sign(follow) === Math.sign(this.steer) ? 1 : 1 - Math.abs(this.steer);
    const aCmd = clamp(this.steer * aCap * this.steerSense + follow * same * (1 - .55 * Math.abs(this.steer)), -aCap, aCap), lt = Math.atan(aCmd / G);
    const w = lerp(8.2, 4.6, sat(v / 28)) * lerp(1, .86, this.tuck); this.leanV += ((lt - this.lean) * w * w - 1.75 * w * this.leanV) * dt; this.lean += this.leanV * dt;
    // --- slide
    const wasSliding = this.sliding; if (inp.slide && v > 3.6 && !this.sliding) { this.sliding = true; const pick = Math.abs(inp.steer) > .15 ? inp.steer : Math.abs(kRoad) > .004 ? kRoad : this.lean || 1; this.slideDir = Math.sign(pick) || 1; this.ev('slideStart', v); }
    if (this.sliding && (!inp.slide || v < 2.2)) this.sliding = false;
    const into = inp.steer * this.slideDir, bt = this.sliding ? this.slideDir * lerp(1.02, 1.36, sat(.5 + into * .1 + (inp.brake ? .4 : 0))) * (into < -.2 ? .8 : 1) : 0, bw = this.sliding ? 7.5 : 8.5;
    this.betaV += ((bt - this.beta) * bw * bw - 1.7 * bw * this.betaV) * dt; this.beta += this.betaV * dt; const sb = Math.sin(this.beta), slip = sat((Math.abs(this.beta) - .1) / .35); this.slideAmt = slip;
    // --- forces
    const cda = lerp(lerp(.44, .185, this.tuck), .86, this.stand) + .25 * slip, drag = .5 * RHO * cda * v * v / MASS, roll = (lerp(.0085, .055, this.offroad) + this.rough * .004) * G;
    const muK = lerp(.60, .46, sat(v / 30)) * (1 - .22 * this.wet) * (1 - .25 * this.offroad);
    let aL = this.pitch * -G - drag - roll * Math.min(1, v * 3) - .035 * Math.abs(this.aLat) * Math.min(1, v / 4); aL -= slip * muK * G * Math.abs(sb);
    if (inp.brake && v < 11 && v > 0) aL -= 1.9 * sat(v); // foot brake
    this.pushing += ((canPush ? 1 : 0) - this.pushing) * (1 - Math.exp(-dt * 7)); if (canPush) { const p0 = this.pushPhase; this.pushPhase += dt / .92; const p = this.pushPhase % 1; if (p > .32 && p < .62) aL += 3.1; if ((p0 % 1) < .32 && p >= .32) this.ev('push'); } else if (this.pushing < .05) this.pushPhase = 0;
    this.aLong = aL; this.v = Math.max(0, v + aL * dt); if (this.v < .02 && this.pitch > -.01) this.v = 0;
    // --- lateral grip budget (a banked bend carries part of the load)
    const need = this.lean ? G * Math.tan(this.lean) : 0; let a = lerp(need, Math.sign(this.beta) * muK * G * (.42 + Math.abs(Math.cos(this.beta)) * .9) + inp.steer * .26 * G, slip);
    const fr = Math.abs(a - this.surfBank * G), cap = mu * G; this.traction = clamp(1 - (fr - cap * .82) / (cap * .5), 0, 1);
    if (fr > cap && slip < .5) { const over = (fr - cap) / cap; a *= cap / fr; this.slipT += dt * (.8 + over * 5); this.beta += Math.sign(a) * over * dt * 1.5; if (this.slipT > .85 && this.grace <= 0) this.crash(); } else this.slipT = Math.max(0, this.slipT - dt * 1.6);
    this.aLat = a; const kap = v > .4 ? clamp(a / (v * v), -.24, .24) : this.steer * .2 * sat(v * 2); this.psi += kap * v * dt;
    // --- speed wobble: truck shimmy grows past a critical speed unless weight is low and forward
    const vc = lerp(21.5, 29.5, this.tuck) - 3 * this.stand - 2.5 * this.rough, grow = (v - vc) / vc * 2.6 - (slip > .3 ? 4 : .35);
    this.wobble = clamp(this.wobble + (this.wobble * grow + Math.max(0, v - 15) * .0009 * (this.rough + Math.abs(this.leanV) * .8)) * dt, 0, 1.25); if (this.wobble > .35 && this.wobble - this.wobble * grow * dt <= .35) this.ev('wobble', this.wobble);
    this.wobPh += dt * 6.28 * 5.6; this.shimmy = Math.sin(this.wobPh) * this.wobble * .16; if (this.wobble > 1.2 && this.grace <= 0) this.crash();
    // --- integrate
    const h = this.psi + this.shimmy * .12, vx = Math.cos(h) * this.v, vz = Math.sin(h) * this.v; this.x += vx * dt; this.z += vz * dt; this.dist += this.v * dt; this.time += dt; this.topSpeed = Math.max(this.topSpeed, this.v); this.wheelRot += this.v * Math.cos(this.beta) * dt / .036;
    const oldOff = this.offroad; this.surface(); if (this.offroad > .5 && oldOff <= .5) this.ev('gravel', v);
    // --- roadside
    const side = Math.sign(this.lat), al = Math.abs(this.lat), rail = (side < 0 ? this.info.railL : this.info.railR)[this.s | 0], limit = this.hw + SHOULDER - .62, rel = wrapPi(this.psi - this.th), vn = Math.sin(rel) * side * this.v;
    if (rail && al > limit) {
      const over = al - limit, nx = -Math.sin(this.th) * -side, nz = Math.cos(this.th) * -side; this.x += nx * over; this.z += nz * over;
      if (vn > 0) { if (vn > 3.3 && this.grace <= 0) { this.crash(vn); } else { this.psi = this.th + clamp(rel, -.02, .02) - side * .02; this.v *= Math.exp(-vn * .11); if (this.scrape < .2) this.ev('scrape', vn); this.scrape = 1; this.wobble = Math.min(1, this.wobble + vn * .05); } }
    } else if (al > this.hw + SHOULDER + .35) { if (this.v > 5.5 && this.grace <= 0) this.crash(); else { this.v *= Math.exp(-dt * 2.2); const nx = -Math.sin(this.th) * -side, nz = Math.cos(this.th) * -side; this.x += nx * dt * .8; this.z += nz * dt * .8; this.psi += -side * dt * .6 * Math.max(0, Math.sin(rel) * side + .2); } }
    // --- drift scoring
    if (slip > .5 && v > 5) this.driftRun += v * Math.abs(sb) * dt * 6; else if (wasSliding !== this.sliding || slip < .2) this.endDrift(true);
    if (!this.finished && this.s >= g.length - 45) { this.finished = true; this.ev('finish'); }
    this.compress += ((Math.abs(this.aLat) / G * .5 + this.slideAmt * .5) - this.compress) * (1 - Math.exp(-dt * 6));
  }
}

/** Rival brain: same physics and inputs as the player, driven down the racing line with human errors. */
export class Driver {
  skill: number; r: () => number; off = 0; offT = 0; late = 0; errT = 3; slideHold = 0; bias: number;
  constructor(skill: number, seed: number) { this.skill = skill; this.r = rng(seed); this.bias = (this.r() - .5) * 1.1; }
  think(R: Rider, dt: number, others: Rider[] = []): Input {
    const I = R.info, g = R.geo, v = Math.max(R.v, 2), inp = noInput(); this.errT -= dt;
    if (this.errT < 0) { this.errT = 5 + this.r() * 12; const bad = this.r() > this.skill; this.offT = bad ? (this.r() - .5) * 2.6 : (this.r() - .5) * .7; this.late = bad ? .06 + this.r() * .1 : 0; }
    this.off += (this.offT + this.bias - this.off) * dt * .8;
    let avoid = 0; for (const o of others) if (o !== R && !o.crashed) { const ds = o.s - R.s, dl = o.lat - R.lat; if (ds > -1.5 && ds < 9 && Math.abs(dl) < 1.3) avoid -= Math.sign(dl || .1) * (1.4 - Math.abs(dl)) * (1 - Math.max(0, ds) / 9) * 1.4; }
    const La = 4.5 + v * .52, ts = Math.min(g.length - 1, R.s + La), i = ts | 0, tl = clamp(I.line[i] + this.off * smooth(.02, .004, Math.abs(I.lineK[i])) + avoid, -g.hw[i] + .55, g.hw[i] - .55), tx = g.x[i] - Math.sin(g.th[i]) * tl, tz = g.z[i] + Math.cos(g.th[i]) * tl;
    const al = wrapPi(Math.atan2(tz - R.z, tx - R.x) - R.psi), kap = 2 * Math.sin(al) / Math.hypot(tx - R.x, tz - R.z), aCap = Math.min(.74 * G, v * v / 5.2); inp.steer = clamp(kap * v * v / aCap, -1, 1);
    const pace = lerp(.87, .965, this.skill) + this.late; const vt = Math.min(I.vmax[Math.min(g.n - 1, (R.s + v * .25) | 0)], I.vmax[Math.min(g.n - 1, (R.s + v * .7) | 0)] * 1.04) * pace, over = v - vt;
    inp.tuck = over < -1.2 || v < 4.5; inp.brake = over > .2;
    if (over > 1.6 && v > 7) this.slideHold = .35; this.slideHold -= dt; inp.slide = this.slideHold > 0 && over > .1; if (R.wobble > .4) { inp.tuck = false; inp.slide = v > 14 && R.wobble > .75; }
    if (inp.slide) { inp.brake = false; }
    return inp;
  }
}
