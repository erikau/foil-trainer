import { describe, expect, it } from 'vitest';
import { foilById, stallSpeed } from '../src/sim/foils.ts';
import type { Controls } from '../src/sim/sim.ts';
import { Bot, skillFor } from '../src/games/pump/bot.ts';
import { FREE_DEFAULTS, freeRide, type FreeOptions } from '../src/games/pump/free.ts';
import { LessonRun } from '../src/games/pump/run.ts';

const start = (foil: string, o: Partial<FreeOptions>) => new LessonRun(freeRide({ ...FREE_DEFAULTS, ...o }), foilById(foil), 75);
function ride(foil: string, o: Partial<FreeOptions>, seconds: number, change: (run: LessonRun, c: Controls) => Controls = (_r, c) => c, watch?: (run: LessonRun) => void): LessonRun {
  const run = start(foil, o), bot = new Bot(1, skillFor(foil));
  while (!run.outcome && run.time < seconds) { run.step(change(run, { ...bot.act(run) })); watch?.(run); }
  return run;
}
const straight = (run: LessonRun) => { const h = run.sim.s.heading; return Math.abs(h) > 0.05 ? -Math.sign(h) : 0; };
const WAVES = ['swell', 'beach', 'downwind'] as const, SIZES = [10, 50, 100];

describe('free ride', () => {
  it.each(WAVES)('%s: standing still on the board never lasts', (sea) => {
    for (const foil of ['1600', '900']) for (const size of SIZES) {
      expect(ride(foil, { sea, size }, 60, (r, c) => ({ ...c, press: false, lean: straight(r) })).outcome?.kind, `${foil}, size ${size}`).toBe('fell');
    }
  });
  it.each(['swell', 'downwind'] as const)('%s: following the guide keeps you riding on every foil', (sea) => {
    for (const foil of ['2000', '1600', '1200', '900', '600']) for (const size of SIZES) {
      let zone = 0, n = 0;
      const run = ride(foil, { sea, size }, 90, undefined, (r) => { n++; if (r.view.zone) zone++; });
      expect(run.outcome, `${foil}, size ${size}`).toBeNull();
      expect(zone / n).toBeGreaterThan(0.7);
    }
  });
  it('beach: you can go out again and catch more waves', () => {
    for (const size of SIZES) expect(parseInt(ride('1600', { sea: 'beach', size }, 240).view.label), `size ${size}`).toBeGreaterThanOrEqual(3);
  });
  it('the mark on the water is where a bump will carry you', () => {
    let marks = 0;
    ride('1600', { sea: 'downwind' }, 60, undefined, ({ sim, view }) => {
      const b = view.bump!;
      if (!view.meet || b.dt < 1.5) return;
      marks++;
      expect(sim.waves.sample(view.meet.x, 0, view.meet.z, sim.s.t + b.dt).w).toBeGreaterThan(0.2);
    });
    expect(marks).toBeGreaterThan(240);
  });
  it('says you are in the zone only while the water is rising', () => {
    for (const sea of WAVES) ride('1600', { sea }, 40, undefined, ({ sim, view }) => {
      if (view.zone) expect(sim.s.water.w).toBeGreaterThan(0);
      if (view.chart!.word === 'In the zone') expect(view.zone).toBe(true);
    });
  });
  it('without the guide, nothing tells you where to go', () => {
    for (const sea of WAVES) {
      const run = start('1600', { sea, guide: false });
      for (let i = 0; i < 240 * 8 && !run.outcome; i++) {
        run.step({ press: run.time % 0.8 < 0.4, foot: 0, lean: 0 });
        expect(run.view).toMatchObject({ hideMap: true, hideArrow: true });
        expect([run.view.hint, run.view.say, run.view.meet, run.view.zone]).toEqual([undefined, undefined, undefined, undefined]);
      }
    }
  });
  it('flat water is still flat, with no map', () => {
    const run = ride('1600', { sea: 'flat' }, 10);
    expect(run.sim.waves.trains).toHaveLength(0);
    expect(run.view.chart).toBeUndefined();
    expect(run.sim.s.speed).toBeGreaterThan(stallSpeed(foilById('1600'), 75));
  });
});
