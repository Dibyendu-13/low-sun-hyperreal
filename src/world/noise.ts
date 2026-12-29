/** Deterministic noise + helpers shared by the main thread and the terrain workers. */
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const wrapPi = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash2 = (x: number, y: number, s = 0) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class Noise {
  p = new Uint8Array(512); gx = new Float32Array(256); gy = new Float32Array(256);
  constructor(seed: number) {
    const r = rng(seed), a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
    for (let i = 0; i < 512; i++) this.p[i] = a[i & 255];
    for (let i = 0; i < 256; i++) { const t = r() * 6.28318; this.gx[i] = Math.cos(t); this.gy[i] = Math.sin(t); }
  }
  /** 2D gradient noise, roughly -1..1 */
  n(x: number, y: number) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, X = xi & 255, Y = yi & 255, p = this.p;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[p[X] + Y], b = p[p[X + 1] + Y], c = p[p[X] + Y + 1], d = p[p[X + 1] + Y + 1], gx = this.gx, gy = this.gy;
    const n0 = gx[a] * fx + gy[a] * fy, n1 = gx[b] * (fx - 1) + gy[b] * fy, n2 = gx[c] * fx + gy[c] * (fy - 1), n3 = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    const l = n0 + (n1 - n0) * u; return (l + (n2 + (n3 - n2) * u - l) * v) * 1.5;
  }
  fbm(x: number, y: number, o: number) { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * this.n(x, y); const t = x * 1.6 + y * 1.2; y = y * 1.6 - x * 1.2 + 17.3; x = t + 5.1; a *= .5; } return s; }
  /** eroded ridges, 0..1 */
  ridge(x: number, y: number, o: number) { let s = 0, a = .5, w = 1; for (let i = 0; i < o; i++) { let r = 1 - Math.abs(this.n(x, y)); r *= r; s += a * r * w; w = sat(r * 1.6); const t = x * 1.6 + y * 1.2; y = y * 1.6 - x * 1.2 + 9.7; x = t + 3.3; a *= .5; } return s; }
}
