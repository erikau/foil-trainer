import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import type { Controls } from '../src/sim/sim.ts';
import { Bot, rng, skillFor } from '../src/games/pump/bot.ts';
import { LESSONS, nextFoil } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';
import { play } from './play.ts';

const attempt = (id: string, act: (t: number) => Controls, foil = '1600') => {
  const run = new LessonRun(LESSONS.find((l) => l.id === id)!, foilById(foil), 75);
  while (!run.outcome && run.time < 60) run.step(act(run.time));
  return run.outcome?.kind;
};
const idle: Controls = { press: false, foot: 0, lean: 0 };

describe('lessons', () => {
  it.each(LESSONS.map((l) => l.id))('%s cannot be passed by doing nothing', (id) => {
    expect(attempt(id, () => idle)).not.toBe('passed');
  });
  it('the rhythm lesson fails for mashing, holding and random presses', () => {
    expect(attempt('rhythm', (t) => ({ ...idle, press: t % 0.2 < 0.1 }))).toBe('fell');
    expect(attempt('rhythm', () => ({ ...idle, press: true }))).toBe('fell');
    for (let s = 1; s <= 6; s++) {
      const r = rng(s); let next = 0, on = false;
      expect(attempt('rhythm', (t) => { if (t >= next) { on = !on; next = t + 0.05 + r() * 1.6; } return { ...idle, press: on }; })).toBe('fell');
    }
  });
  it.each(LESSONS.filter((l) => !l.dockStart).flatMap((l) => l.foils.map((f) => [l.id, f])))('%s on the %s: holding Space stalls and touches down', (id, f) => {
    const run = new LessonRun(LESSONS.find((l) => l.id === id)!, foilById(f), 75);
    while (!run.outcome && run.time < 5) run.step({ ...idle, press: true });
    expect(run.sim.s.touchdowns).toBeGreaterThan(0);
    if (run.sim.safe) expect(run.outcome).toBeNull();
    else expect(run.outcome).toEqual({ kind: 'fell', cause: 'held-too-long' });
  });
  it('the feet lesson starts without pumping, and each foot moves the foil its own way', () => {
    const go = (foot: number) => {
      const run = new LessonRun(LESSONS.find((l) => l.id === 'feet')!, foilById('1600'), 75);
      const from = run.sim.s.depth;
      run.step({ ...idle, foot });
      expect(run.view.want).toBe(1);
      while (run.time < 0.8) run.step({ ...idle, foot });
      expect(run.view.noPump).toBe(true);
      expect(run.rhythm.beats).toHaveLength(0);
      return run.sim.s.depth - from;
    };
    expect(go(1)).toBeLessThan(-0.08);
    expect(go(-1)).toBeGreaterThan(0.08);
  });
  it('the feet lesson needs both feet and pumps', () => {
    // Feet only, never pumping: gets past the first step, then runs out of speed.
    const run = new LessonRun(LESSONS.find((l) => l.id === 'feet')!, foilById('1600'), 75);
    while (!run.outcome && run.time < 90) run.step({ ...idle, foot: run.view.want ?? 0 });
    expect(run.view.progress).toBeGreaterThan(0.4);
    expect(run.outcome?.kind).toBe('fell');
  });
  describe('staying on the swell', () => {
    const l = LESSONS.find((x) => x.id === 'swell')!;
    type Change = (run: LessonRun, c: Controls, caught: boolean) => Controls;
    const ride = (foil: string, seed: number, heading: number | null, change: Change = (_r, c) => c) => {
      const run = new LessonRun(l, foilById(foil), 75), bot = new Bot(seed, skillFor(foil));
      let caught = false;
      while (!run.outcome && run.time < 90) {
        caught ||= !!run.view.wave?.caught;
        if (heading !== null) run.view = { ...run.view, heading: caught ? heading : 0 };
        run.step(change(run, { ...bot.act(run) }, caught));
      }
      return run.outcome?.kind;
    };
    it.each(l.foils)('on the %s, lazy riding never works', (f) => {
      for (const seed of [1, 2, 3]) {
        expect(ride(f, seed, null, (_r, c, on) => (on ? idle : c)), 'hands off').not.toBe('passed');
        expect(ride(f, seed, 0), 'always straight').not.toBe('passed');
        expect(ride(f, seed, 0.6), 'one angle').not.toBe('passed');
        expect(ride(f, seed, 0, (r, c) => ({ ...c, press: r.time % 0.8 < 0.4 })), 'always pumping').not.toBe('passed');
      }
    });
    it.each(l.foils)('on the %s, someone who follows the coach late and roughly gets there', (f) => {
      let n = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const r = rng(seed), run = new LessonRun(l, foilById(f), 75), seen: { at: number; hint: string; heading: number; quick: number }[] = [];
        let target = 0, pump = true, next = 0;
        while (!run.outcome && run.time < 120) {
          const { s, stall } = run.sim;
          if (run.time >= next) { next = run.time + 0.4; seen.push({ at: run.time + 0.5, hint: run.view.hint ?? '', heading: run.view.heading ?? 0, quick: s.speed / stall }); }
          while (seen.length && seen[0].at <= run.time) {
            const v = seen.shift()!;
            if (Math.abs(v.heading - target) > 0.22) target = v.heading + (r() - 0.5) * 0.24;
            pump = /Dropping/.test(v.hint) || (/coming/.test(v.hint) && v.quick < 1.55);
          }
          const e = target - s.heading - s.roll * 0.5;
          run.step({ press: pump && run.time % 0.85 < 0.42, foot: 0, lean: e > 0.15 ? 1 : e < -0.15 ? -1 : 0 });
        }
        if (run.outcome?.kind === 'passed') n++;
      }
      expect(n).toBeGreaterThanOrEqual(6);
    });
  });
  describe('connecting the bumps', () => {
    const l = LESSONS.find((x) => x.id === 'connect')!;
    const ride = (foil: string, seed: number, change: (run: LessonRun, c: Controls) => Controls) => {
      const run = new LessonRun(l, foilById(foil), 75), bot = new Bot(seed, skillFor(foil));
      while (!run.outcome && run.time < 150) run.step(change(run, { ...bot.act(run) }));
      return run.outcome?.kind;
    };
    const straight = (run: LessonRun) => (Math.abs(run.sim.s.heading) > 0.05 ? -Math.sign(run.sim.s.heading) : 0);
    it.each(l.foils)('on the %s, going straight never works, with or without pumping', (f) => {
      for (const seed of [1, 2, 3]) {
        expect(ride(f, seed, (r, c) => ({ ...c, lean: straight(r) })), 'straight').not.toBe('passed');
        expect(ride(f, seed, (r, c) => ({ ...c, lean: straight(r), press: r.time % 0.8 < 0.4 })), 'straight, always pumping').not.toBe('passed');
      }
    });
    it('has the next bump on either side, and takes pumping to reach', () => {
      const run = new LessonRun(l, foilById('1600'), 75), bot = new Bot(1, skillFor('1600')), sides: number[] = [];
      let was = 'ride', presses = 0, down = false;
      while (!run.outcome && run.time < 150) {
        const c = { ...bot.act(run) };
        run.step(c);
        if (c.press && !down) presses++;
        down = c.press;
        const b = run.view.bump;
        if (b && b.state !== 'ride' && was === 'ride') sides.push(Math.sign(b.dz));
        if (b) was = b.state;
      }
      expect(sides.filter((x) => x > 0).length).toBeGreaterThanOrEqual(2);
      expect(sides.filter((x) => x < 0).length).toBeGreaterThanOrEqual(2);
      expect(presses).toBeGreaterThanOrEqual(8);
    });
    it.each(l.foils)('on the %s, someone who follows the arrow and ring late and roughly gets there', (f) => {
      let n = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const r = rng(seed), run = new LessonRun(l, foilById(f), 75), seen: { at: number; heading: number; pump: boolean }[] = [];
        let target = 0, pump = false, next = 0;
        while (!run.outcome && run.time < 150) {
          const { s } = run.sim;
          if (run.time >= next) { next = run.time + 0.4; seen.push({ at: run.time + 0.5, heading: run.view.heading ?? 0, pump: run.rhythm.cue !== 'glide' || run.rhythm.armed }); }
          while (seen.length && seen[0].at <= run.time) {
            const v = seen.shift()!;
            if (Math.abs(v.heading - target) > 0.2) target = v.heading + (r() - 0.5) * 0.24;
            pump = v.pump;
          }
          const e = target - s.heading - s.roll * 0.5;
          run.step({ press: pump && run.time % 0.85 < 0.42, foot: 0, lean: e > 0.15 ? 1 : e < -0.15 ? -1 : 0 });
        }
        if (run.outcome?.kind === 'passed') n++;
      }
      expect(n).toBeGreaterThanOrEqual(6);
    });
  });
  it('rough patches: following the path pays, staying high does not', () => {
    const l = LESSONS.find((x) => x.id === 'chop')!;
    const ride = (seed: number, high: boolean) => {
      const run = new LessonRun(l, foilById('1600'), 75), bot = new Bot(seed, skillFor('1600'));
      while (!run.outcome && run.time < 120) {
        // The height for calm water, all the way.
        if (high && run.view.band) run.view = { ...run.view, band: [-0.35, -0.09] };
        run.step({ ...bot.act(run) });
      }
      return run.outcome;
    };
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const good = seeds.map((s) => ride(s, false)), high = seeds.map((s) => ride(s, true));
    expect(good.filter((o) => o?.kind === 'passed' && o.stars === 3).length).toBeGreaterThanOrEqual(9);
    expect(high.filter((o) => o?.kind === 'fell' && o.cause === 'breached').length).toBeGreaterThanOrEqual(5);
    expect(high.some((o) => o?.kind === 'passed' && o.stars > 1)).toBe(false);
  });
  it('rough patches: blocks hide inside, and the coach names what your beat did', () => {
    const l = LESSONS.find((x) => x.id === 'chop')!;
    const said = (period: number) => {
      const run = new LessonRun(l, foilById('1600'), 75), bot = new Bot(1, skillFor('1600'));
      const out: string[] = [];
      let from = -1, hidden = false;
      while (!run.outcome && run.sim.s.x < 60) {
        const c = { ...bot.act(run) };
        if (run.view.hideCues) { hidden = true; if (from < 0) from = run.sim.s.tPress; c.press = (run.sim.s.t - from) % period < 0.4; }
        run.step(c);
        const m = run.takeMessage();
        if (m) out.push(m);
      }
      expect(hidden).toBe(true);
      return out.join(' ');
    };
    expect(said(0.8)).toMatch(/right on your beat/);
    expect(said(0.66)).toMatch(/sped up/);
    expect(said(0.95)).toMatch(/slowed down/);
  });
  it('a slightly long press costs speed but can be saved', () => {
    const after = (hold: number) => {
      const run = new LessonRun(LESSONS.find((l) => l.id === 'height')!, foilById('1600'), 75);
      while (run.time < 2) run.step({ ...idle, press: run.time < hold });
      expect(run.sim.s.touchdowns).toBe(0);
      return run.sim.s.speed;
    };
    expect(after(1)).toBeLessThan(after(0.5));
  });
  it.each(LESSONS.slice(0, 13).map((l) => l.id))('%s is passable on the 1600 by a sloppier player', (id) => {
    const n = [1, 2, 3, 4].filter((s) => play(id, '1600', s, { delay: 0.03, jitter: 0.075 }).outcome?.kind === 'passed').length;
    expect(n).toBeGreaterThanOrEqual(3);
  });
  it.each([55, 65, 95, 110])('works for a %i kg rider', (kg) => {
    for (const id of ['link', 'rhythm', 'dock', 'turn', 'swell', 'two-for-one', 'connect']) {
      const n = [1, 2, 3, 4].filter((s) => play(id, '1600', s, undefined, kg).outcome?.kind === 'passed').length;
      expect(n, `${id} at ${kg} kg`).toBeGreaterThanOrEqual(3);
    }
  });
  it('unlocks foils from large to small', () => {
    const l = LESSONS.find((x) => x.id === 'connect')!;
    expect(nextFoil(l, '1600')).toBe('1200');
    expect(nextFoil(l, '900')).toBe('600');
    expect(nextFoil(l, '600')).toBeNull();
    expect(nextFoil(LESSONS[0], '900')).toBeNull();
  });
});
