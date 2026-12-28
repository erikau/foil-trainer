import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import { DT } from '../src/sim/sim.ts';
import { Bot, STEADY } from '../src/games/pump/bot.ts';
import { PumpMode, pumpRing, pumpWord } from '../src/games/pump/cue.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';

const start = (id: string) => new LessonRun(LESSONS.find((l) => l.id === id)!, foilById('1600'), 75);
const word = (run: LessonRun) => pumpWord(run.rhythm, run.sim.s.t, run.sim.s.pressed).text;

describe('the ring on the press button', () => {
  it.each(['one-pump', 'link', 'rhythm', 'height'])('%s: closes from wide, lands exactly on the beat, then fills while you hold', (id) => {
    const run = start(id), bot = new Bot(2, STEADY);
    let last = pumpRing(run.rhythm, 0), landed = 0, full = 0;
    while (!run.outcome && run.time < 60) {
      run.step(bot.act(run));
      const { t } = run.sim.s, ring = pumpRing(run.rhythm, t);
      expect(ring.k).toBeGreaterThanOrEqual(0);
      expect(ring.k).toBeLessThanOrEqual(1);
      if (ring.phase === 'close') {
        // It appears wide, never half closed, and then moves without a visible jump.
        if (last.phase === 'close') expect(Math.abs(ring.k - last.k)).toBeLessThan(0.05);
        else expect(ring.k).toBeLessThan(0.1);
      }
      if (ring.phase === 'hold' && last.phase === 'close') { landed++; expect(last.k).toBeGreaterThan(0.97); expect(ring.k).toBeLessThan(0.05); }
      if (ring.phase !== 'hold' && last.phase === 'hold') { full++; expect(last.k).toBeGreaterThan(0.95); }
      last = ring;
    }
    expect(run.outcome?.kind).toBe('passed');
    expect(landed).toBeGreaterThan(2);
    expect(full).toBeGreaterThan(2);
  });

  // The words alone, read with a normal reaction time, must be enough to get through.
  it.each(['one-pump', 'link'])('%s: doing what the word says, a sixth of a second late, passes', (id) => {
    const run = start(id), seen: string[] = [], wait = Math.round((0.16 * run.lesson.timeScale) / DT);
    let press = false;
    while (!run.outcome && run.time < 120) {
      seen.push(word(run));
      const w = seen[seen.length - 1 - wait];
      if (w === 'Hold') press = true; else if (w) press = false;
      run.step({ press, foot: 0, lean: 0 });
    }
    expect(run.outcome?.kind).toBe('passed');
    expect(seen).toContain('Good');
  });

  it.each(['connect', 'downwind', 'rhythm'])('%s: pump or glide holds long enough to read, and glide never hides a beat', (id) => {
    const run = start(id), bot = new Bot(2, STEADY), mode = new PumpMode();
    let last = 'glide', since = 0;
    while (!run.outcome && run.time < 90) {
      run.step(bot.act(run));
      const { t } = run.sim.s, now = mode.update(run.rhythm, t);
      if (run.rhythm.next) expect(now).toBe('pump');
      if (now !== last) { if (last === 'pump') expect(t - since).toBeGreaterThan(0.29); last = now; since = t; }
    }
  });

  it('connect: the coach line never contradicts pump or glide, and gives fair warning', () => {
    const run = start('connect'), bot = new Bot(2, STEADY);
    let was = true, calls = 0;
    while (!run.outcome && run.time < 150) {
      run.step(bot.act(run));
      const { next } = run.rhythm, hint = run.view.hint ?? '';
      if (!was && next) { calls++; expect(next.start - run.sim.s.t).toBeGreaterThan(0.8); }
      // The line is written one step after the beat is planned.
      if (!!next === was) expect(hint).not.toMatch(next ? /carrying|Fading|Rest/ : /pump/i);
      was = !!next;
      // Arriving at a bump that is still growing is not the time to be sent away.
      const b = run.view.bump!;
      if (/Fading/.test(hint)) expect(Math.abs(b.dz)).toBeGreaterThan(3);
    }
    expect(calls).toBeGreaterThanOrEqual(6);
  });

  it('says let go when you hold on, and what went wrong after a short press', () => {
    const run = start('one-pump');
    const until = (t: number, press: boolean) => { while (run.sim.s.t < t) run.step({ press, foot: 0, lean: 0 }); };
    const first = run.rhythm.beats[0].start;
    until(first - 0.3, false);
    expect(word(run)).toBe('Get ready');
    until(first, false);
    until(first + 0.1, true);
    expect(word(run)).toBe('Hold');
    until(first + 0.15, false);
    expect(word(run)).toBe('Too short');
    const next = run.rhythm.beats.find((b) => b.start > run.sim.s.t)!;
    while (run.sim.s.t < next.start) run.step({ press: false, foot: 0, lean: 0 });
    while (run.sim.s.t < next.end + 0.05) run.step({ press: true, foot: 0, lean: 0 });
    expect(word(run)).toBe('Let go');
  });
});
