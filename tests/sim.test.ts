/** Headless checks: every route can be ridden to the bottom by the AI, and the physics behaves. Run: npm test */
import { Geo, ROUTES } from '../src/world/gen.ts';
import { RouteInfo, Rider, Driver, DT, noInput } from '../src/game/sim.ts';
let bad = 0; const ok = (c: boolean, m: string) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) bad++; };
for (const d of ROUTES) {
  const geo = new Geo(d), info = new RouteInfo(geo); console.log(`${d.name}: ${geo.length} m, ${(geo.y[0] - geo.y[geo.n - 1]).toFixed(0)} m drop`);
  let gm = 0, km = 0, sep = 1e9; for (let i = 0; i < geo.n; i++) { gm = Math.max(gm, geo.g[i]); km = Math.max(km, Math.abs(geo.k[i])); for (let j = i + 90; j < geo.n && i % 4 === 0; j += 4) sep = Math.min(sep, Math.hypot(geo.x[i] - geo.x[j], geo.z[i] - geo.z[j])); }
  ok(gm < .16, `max grade ${(gm * 100).toFixed(1)}%`); ok(1 / km > 10, `tightest radius ${(1 / km).toFixed(1)} m`); ok(sep > 14, `road legs never overlap (${sep.toFixed(1)} m)`);
  let err = 0; for (let i = 20; i < geo.n - 20; i += 7) for (const l of [-3, 0, 3]) { const x = geo.x[i] - Math.sin(geo.th[i]) * l, z = geo.z[i] + Math.cos(geo.th[i]) * l, q = geo.nearest(x, z)!; err = Math.max(err, geo.height(x, z) - q.y); } ok(err < .02, `terrain never pokes through asphalt (${err.toFixed(2)} m)`);
  for (const sk of [.95, .7]) { let c = 0, done = 0, t = 0, top = 0, sl = 0; for (let run = 0; run < 4; run++) { const r = new Rider(info), a = new Driver(sk, 5 + run * 31); r.assist = 0; r.reset(6, 0); let T = 0; while (T < 480 && !r.finished) { const inp = a.think(r, DT); r.step(inp); T += DT; if (r.crashed) { c++; r.reset(Math.max(6, r.s), 0, 0); } if (r.events.length) r.events.length = 0; } if (r.finished) done++; t += T; top = Math.max(top, r.topSpeed); sl += r.driftScore; }
    ok(done === 4, `AI skill ${sk}: ${done}/4 finish, ${(t / 4).toFixed(0)} s, top ${(top * 3.6).toFixed(0)} km/h, ${c} crashes, drift ${sl}`); }
}
{ // straight-line checks on a synthetic grade
  const geo = new Geo(ROUTES[0]), info = new RouteInfo(geo); geo.k.fill(0); geo.bank.fill(0); info.railL.fill(0); info.railR.fill(0);
  for (let i = 0; i < geo.n; i++) { geo.x[i] = i; geo.z[i] = 0; geo.th[i] = 0; geo.g[i] = .10; geo.y[i] = -i * .1; } geo.grid.clear();
  const term = (f: (i: any) => void) => { const r = new Rider(info); r.assist = 0; r.reset(6, 0, 15); const inp = noInput(); f(inp); for (let i = 0; i < 120 * 60 && r.s < 4000; i++) { r.step(inp); r.wobble = 0; } return r.v * 3.6; };
  const a = term(i => i.tuck = true), b = term(() => { }), c = term(i => i.brake = true); ok(a > 80 && a < 115 && b < a - 15 && c < b - 10, `terminal speed on 10%: tuck ${a.toFixed(0)}, neutral ${b.toFixed(0)}, upright ${c.toFixed(0)} km/h`);
  const turn = (v: number) => { const r = new Rider(info); r.assist = 0; r.reset(6, 0, v / 3.6); r.grace = 99; const inp = noInput(); inp.steer = 1; let t = 0; while (Math.abs(r.psi) < .15 && t < 5) { r.v = v / 3.6; r.step(inp); t += DT; } return t; };
  const t20 = turn(20), t100 = turn(100); ok(t100 > t20 * 1.6, `time to turn 8.6 deg: ${t20.toFixed(2)} s at 20 km/h, ${t100.toFixed(2)} s at 100 km/h`);
  const r = new Rider(info); r.assist = 0; r.reset(6, 0, 22); const inp = noInput(); inp.slide = true; let t = 0; while (r.v > 8 && t < 12) { inp.steer = -Math.sign(r.psi) * .8 * Math.min(1, Math.abs(r.psi) * 6); r.step(inp); r.lat = 0; t += DT; } ok(t > 1.5 && t < 8, `powerslide 80 -> 29 km/h in ${t.toFixed(1)} s`);
}
process.exit(bad ? 1 : 0);
