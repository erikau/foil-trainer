import { FOILS, stallSpeed } from '../src/sim/foils.ts';
import { DT, FoilSim } from '../src/sim/sim.ts';
export function run(foil: any, tp: number, tl: number, o: any = {}) {
  const v0 = o.v0 ?? stallSpeed(foil, 75) * 1.4;
  const s = new FoilSim({ foil, riderMass: 75, strength: o.k ?? .65, freshLegs: o.fresh ?? true }, { speed: v0 });
  let hs = 0, n = 0, lo = 9, hi = -9, work0 = 0; const T = o.T ?? 40;
  while (s.s.t < T && !s.s.fallen) {
    const ph = s.s.t % (tp + tl);
    s.step({ press: tp > 0 && ph < tp, foot: 0, lean: 0 });
    if (s.s.t > T / 2) { if (!n) { work0 = s.s.legWork; } n++; hs += s.s.speed; lo = Math.min(lo, s.s.depth); hi = Math.max(hi, s.s.depth); }
  }
  return { t: s.s.t, d: s.s.distance, fall: s.s.fallen, v: n ? hs / n : s.s.speed, lo, hi, P: n ? (s.s.legWork - work0) / (n * DT) : 0 };
}
if (process.argv[1].endsWith('/tune.ts')) for (const f of FOILS) {
  const g = run(f, 0, 1);
  console.log(`\n${f.id} stall ${stallSpeed(f, 75).toFixed(2)} glide t=${g.t.toFixed(1)} d=${g.d.toFixed(0)} ${g.fall}`);
  for (const k of [.3,.45,.6,.75]) for (const T of [.4, .5, .6, .7, .8, .9, 1, 1.15, 1.3]) {
    const r = run(f, T / 2, T / 2, {k});
    if (r.t > 12) console.log(`  k=${k} T=${T} t=${r.t.toFixed(1)} v=${r.v.toFixed(2)} h=${r.lo.toFixed(2)}..${r.hi.toFixed(2)} P=${r.P.toFixed(0)} ${r.fall ?? 'ok'}`);
  }
}
