import { foilById } from '../src/sim/foils.ts';
import { run } from './tune.ts';
const f = foilById(process.argv[2]);
const Ts = []; for (let T = .56; T <= 1.2; T += .04) Ts.push(T);
const out: string[] = [`== ${f.id}`];
for (const k of [.45, .6, .7, .8, .9, 1.1, 1.4]) {
  const r = Ts.map((T) => ({ T, ...run(f, T / 2, T / 2, { k, T: 30 }) }));
  const ok = r.filter((x) => !x.fall);
  if (!ok.length) { out.push(`k=${k} none; best t=${Math.max(...r.map((x) => x.t)).toFixed(1)} falls=${[...new Set(r.map((x) => x.fall))]}`); continue; }
  const bv = ok.reduce((a, b) => (b.v > a.v ? b : a)), be = ok.reduce((a, b) => (b.P / b.v < a.P / a.v ? b : a));
  out.push(`k=${k} T ${ok[0].T.toFixed(2)}..${ok.at(-1)!.T.toFixed(2)} fastest T=${bv.T.toFixed(2)} v=${bv.v.toFixed(2)} h=${bv.lo.toFixed(2)}..${bv.hi.toFixed(2)} P=${bv.P.toFixed(0)} | cheapest/m T=${be.T.toFixed(2)} v=${be.v.toFixed(2)} P=${be.P.toFixed(0)}`);
}
console.log(out.join('\n'));
