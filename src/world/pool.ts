import W from './worker?worker&inline';
/** Priority job queue over a couple of workers; stale jobs are dropped before they start. */
export class Pool {
  w: Worker[]; busy: number[]; q: { msg: any; cb: (o: any) => void; pri: () => number }[] = []; cbs = new Map<number, (o: any) => void>(); id = 1; gen = 0; inflight = 0;
  constructor(n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 3))) { this.w = Array.from({ length: n }, (_, i) => { const w = new W(); w.onmessage = e => { this.busy[i]--; this.inflight--; const c = this.cbs.get(e.data.id); this.cbs.delete(e.data.id); if (c && e.data.gen === this.gen) c(e.data.o); this.pump(); }; return w; }); this.busy = this.w.map(() => 0); }
  route(id: string) { this.gen++; this.q.length = 0; for (const w of this.w) w.postMessage({ t: 'init', id }); }
  job(msg: any, pri: () => number, cb: (o: any) => void) { this.q.push({ msg, cb, pri }); }
  get pending() { return this.q.length + this.inflight; }
  pump() { for (let i = 0; i < this.w.length; i++) while (this.busy[i] < 2 && this.q.length) { let b = 0, bp = 1e18; for (let k = 0; k < this.q.length; k++) { const p = this.q[k].pri(); if (p < bp) { bp = p; b = k; } } const j = this.q.splice(b, 1)[0], id = this.id++; this.cbs.set(id, j.cb); this.busy[i]++; this.inflight++; this.w[i].postMessage({ ...j.msg, id, gen: this.gen }); } }
}
