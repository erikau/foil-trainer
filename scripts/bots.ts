import { foilById } from '../src/sim/foils.ts';
import { Bot, skillFor } from '../src/games/pump/bot.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';
import { DT } from '../src/sim/sim.ts';
const [part, parts, skill] = [+(process.argv[2] ?? 0), +(process.argv[3] ?? 1), +(process.argv[4] ?? 0)];

LESSONS.forEach((l, i) => { if (i % parts !== part) return;
  for (const id of l.foils) { let ok = 0; const cs: Record<string, number> = {}; let T = 0, st = 0, sta = 0, pw = 0, v = 0; const N = 8;
    for (let k = 0; k < N; k++) { const r = new LessonRun(l, foilById(id), 75), b = new Bot(k + 1, skill ? { delay: .03, jitter: skill } : skillFor(id));
      while (!r.outcome && r.time < 700) r.step({ ...b.act(r) });
      if (r.outcome?.kind === 'passed') { ok++; st += r.outcome.stars; } else { const c = r.outcome?.kind === 'fell' ? r.outcome.cause : 'timeout'; cs[c] = (cs[c] ?? 0) + 1; }
      T += r.time; sta += r.sim.s.stamina; pw += r.sim.s.legWork / r.sim.s.distance; v += r.sim.s.distance / (r.sim.s.t || DT); }
    console.log(`${String(i + 1).padStart(2)} ${l.id.padEnd(12)} ${id.padEnd(5)} ${ok}/${N} stars ${(st / (ok || 1)).toFixed(1)} t ${(T / N).toFixed(0)} v ${(v / N).toFixed(1)} stam ${(sta / N).toFixed(2)} J/m ${(pw / N).toFixed(0)} ${JSON.stringify(cs)}`); } });
