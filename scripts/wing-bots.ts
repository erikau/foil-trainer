// The scripted rider on every wing lesson and foil: pass rate, stars, time and why it fell.
// node scripts/wing-bots.ts [lesson id] [timing jitter in seconds] [rider in kg]
import { foilById } from '../src/sim/foils.ts';
import { STEADY, WingBot } from '../src/games/wing/bot.ts';
import { LESSONS } from '../src/games/wing/lessons.ts';
import { WingRun } from '../src/games/wing/run.ts';
const [only, jitter, kg] = [process.argv[2], +(process.argv[3] ?? 0), +(process.argv[4] ?? 75)], N = 8;
LESSONS.forEach((l, i) => { if (only && only !== 'all' && only !== l.id) return;
  for (const f of l.foils) {
    let ok = 0, stars = 0, time = 0; const falls: Record<string, number> = {};
    for (let k = 1; k <= N; k++) {
      const r = new WingRun(l, foilById(f), kg), b = new WingBot(k, jitter ? { delay: STEADY.delay + jitter / 2, jitter } : STEADY);
      while (!r.outcome && r.time < 400) r.step({ ...b.act(r) });
      time += r.time;
      if (r.outcome?.kind === 'passed') { ok++; stars += r.outcome.stars; } else { const c = r.outcome?.cause ?? 'timeout'; falls[c] = (falls[c] ?? 0) + 1; }
    }
    console.log(`${String(i + 1).padStart(2)} ${l.id.padEnd(8)} ${f.padEnd(5)} ${ok}/${N} stars ${(stars / (ok || 1)).toFixed(1)} t ${(time / N).toFixed(0).padStart(3)} ${JSON.stringify(falls)}`);
  } });
