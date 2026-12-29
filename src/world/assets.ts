import * as THREE from 'three';
const urls = import.meta.glob(['../assets/*.webp', '../assets/*.bin'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const url = (n: string) => { const u = urls['../assets/' + n]; if (!u) throw new Error('missing asset ' + n); return u; };
export let maxAniso = 8; export const setAniso = (n: number) => { maxAniso = n; };
async function bytes(u: string): Promise<ArrayBuffer> { // data: URLs decode without fetch so the single-file build runs from disk
  if (u.startsWith('data:')) { const b = atob(u.slice(u.indexOf(',') + 1)), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; } return (await fetch(u)).arrayBuffer(); }
export const image = (n: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('image ' + n)); i.src = url(n); });
export async function tex(n: string, srgb = true, repeat = true) { const t = new THREE.Texture(await image(n)); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; t.needsUpdate = true; return t; }
export async function texArray(names: string[], srgb: boolean, size = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!, d = new Uint8Array(size * size * 4 * names.length); const im = await Promise.all(names.map(image));
  im.forEach((m, i) => { g.drawImage(m, 0, 0, size, size); d.set(g.getImageData(0, 0, size, size).data, i * size * size * 4); });
  const t = new THREE.DataArrayTexture(d, size, size, names.length); t.format = THREE.RGBAFormat; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = maxAniso; t.needsUpdate = true; return t;
}
/** Unpacks the quantised mesh container written by tools/common.py */
export async function pack(n: string) {
  const b = await bytes(url(n)), l = new Uint32Array(b, 0, 1)[0], dir = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, l))), o = 4 + l;
  const geo = (k: string) => { const e = dir[k]; if (!e) throw new Error('mesh ' + k); const g = new THREE.BufferGeometry(), P = new Uint16Array(b.slice(o + e.p[0], o + e.p[0] + e.p[1] * 2)), c = P.length / 3, F = new Float32Array(P.length), U = new Uint16Array(b.slice(o + e.u[0], o + e.u[0] + e.u[1] * 2)), V = new Float32Array(U.length), n8 = new Int8Array(b.slice(o + e.n[0], o + e.n[0] + e.n[1])), NN = new Int8Array(c * 4);
    for (let i = 0; i < c; i++) { for (let a = 0; a < 3; a++) { F[i * 3 + a] = P[i * 3 + a] / 65535 * e.sz[a] + e.lo[a]; NN[i * 4 + a] = n8[i * 3 + a]; } for (let a = 0; a < 2; a++) V[i * 2 + a] = U[i * 2 + a] / 65535 * e.us[a] + e.ulo[a]; }
    g.setAttribute('position', new THREE.BufferAttribute(F, 3)); g.setAttribute('normal', new THREE.BufferAttribute(NN, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(V, 2)); const ib = b.slice(o + e.i[0], o + e.i[0] + e.i[1] * (e.big ? 4 : 2)); g.setIndex(new THREE.BufferAttribute(e.big ? new Uint32Array(ib) : new Uint16Array(ib), 1));
    if (e.c) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(b.slice(o + e.c[0], o + e.c[0] + e.c[1])), 4, true)); if (e.si) { g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(b.slice(o + e.si[0], o + e.si[0] + e.si[1])), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(b.slice(o + e.sw[0], o + e.sw[0] + e.sw[1])), 4, true)); } return g; };
  return { dir, geo };
}
