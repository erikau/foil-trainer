import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import type { Controls } from '../src/sim/sim.ts';
import { Bot, rng, skillFor } from '../src/games/pump/bot.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';

const l = LESSONS.find((x) => x.id === 'downwind')!;
const start = (foil: string) => new LessonRun(l, foilById(foil), 75);

/** Someone who reacts half a second late and steers roughly, by what is on the screen. `read` steers when there is no arrow. */
function person(foil: string, seed: number, read: (run: LessonRun) => number | null): LessonRun {
  const r = rng(seed), run = start(foil), seen: { at: number; heading: number | null; pump: boolean }[] = [];
  let target = 0, pump = false, next = 0;
  while (!run.outcome && run.time < 600) {
    const { s } = run.sim;
    if (run.time >= next) {
      next = run.time + 0.4;
      seen.push({ at: run.time + 0.5, heading: run.view.hideArrow ? read(run) : run.view.heading ?? 0, pump: run.rhythm.cue !== 'glide' || run.rhythm.armed });
    }
    while (seen.length && seen[0].at <= run.time) {
      const v = seen.shift()!;
      if (v.heading !== null && Math.abs(v.heading - target) > 0.2) target = v.heading + (r() - 0.5) * 0.24;
      pump = v.pump;
    }
    const e = target - s.heading - s.roll * 0.5;
    run.step({ press: pump && run.time % 0.85 < 0.42, foot: 0, lean: e > 0.15 ? 1 : e < -0.15 ? -1 : 0 });
  }
  return run;
}
/** Turns to the side with more green, once the coach says the bump is fading. */
function greener(run: LessonRun): number {
  const { s, waves } = run.sim, L = (2 * Math.PI) / waves.trains[0].k;
  if (run.view.bump!.state === 'ride') return 0;
  const look = (side: number) => {
    let green = 0;
    for (const z of [0.2, 0.35, 0.5, 0.65]) for (const x of [-0.05, 0.05, 0.15]) green += Math.max(0, waves.sample(s.x + x * L, 0, s.z + side * z * L, s.t).w - 0.08);
    return green;
  };
  const left = look(-1), right = look(1);
  if (Math.abs(s.heading) > 0.3 && Math.max(left, right) < Math.min(left, right) * 1.5) return Math.sign(s.heading) * 0.5;
  return right > left ? 0.5 : -0.5;
}
const passes = (foil: string, seeds: number[], read: (run: LessonRun) => number | null) => seeds.filter((s) => person(foil, s, read).outcome?.kind === 'passed').length;

describe('the downwind run', () => {
  it.each(l.foils)('on the %s, going straight never works, with or without pumping', (f) => {
    const straight = (seed: number, change: (run: LessonRun, c: Controls) => Controls) => {
      const run = start(f), bot = new Bot(seed, skillFor(f));
      while (!run.outcome && run.time < 600) {
        const h = run.sim.s.heading;
        run.step(change(run, { ...bot.act(run), lean: Math.abs(h) > 0.05 ? -Math.sign(h) : 0 }));
      }
      return run.outcome?.kind;
    };
    for (const seed of [1, 2, 3]) {
      expect(straight(seed, (_r, c) => c), 'on the beat').not.toBe('passed');
      expect(straight(seed, (r, c) => ({ ...c, press: r.time % 0.8 < 0.4 })), 'always pumping').not.toBe('passed');
    }
  });
  it.each(l.foils)('on the %s, someone late and rough gets there by turning to the greener side when the arrow is gone', (f) => {
    expect(passes(f, [1, 2, 3, 4], greener)).toBeGreaterThanOrEqual(3);
  });
  it('needs the water to be read on the last stretch', () => {
    expect(passes('1600', [1, 2, 3, 4], () => null)).toBeLessThanOrEqual(1);
  });
  it('takes away the map, then the arrow, with flat water in between', () => {
    const run = start('1600'), bot = new Bot(1, skillFor('1600')), parts: string[] = [];
    let flat = 0, pumped = 0;
    while (!run.outcome && run.time < 600) {
      run.step({ ...bot.act(run) });
      const { size } = run.sim.waves, v = run.view;
      if (size === 0) { flat++; if (run.rhythm.next) pumped++; expect(v.hideMap).toBe(true); }
      else if (size >= 1) {
        const now = !v.hideMap ? 'map' : !v.hideArrow ? 'arrow' : 'alone';
        if (!parts.includes(now)) parts.push(now);
      }
      if (v.hideArrow) expect(v.hint).not.toMatch(/left|right/);
    }
    expect(run.outcome).toEqual({ kind: 'passed', stars: 3 });
    expect(parts).toEqual(['map', 'arrow', 'alone']);
    // Both lulls together: long enough to need real pumping.
    expect(flat / 240).toBeGreaterThan(10);
    expect(pumped / flat).toBeGreaterThan(0.8);
  });
  it('the coach never tells you to rest while pumping is due', () => {
    const run = start('1600'), bot = new Bot(2, skillFor('1600'));
    let was = false;
    while (!run.outcome && run.time < 600) {
      run.step({ ...bot.act(run) });
      const on = !!run.rhythm.next, hint = run.view.hint ?? '';
      if (on === was) expect(hint).not.toMatch(on ? /carrying|Let it lift|Rest/ : /Keep it up|steady beat/);
      was = on;
    }
  });
});
