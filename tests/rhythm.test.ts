import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import { DT } from '../src/sim/sim.ts';
import { rng } from '../src/games/pump/bot.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { SLIDE_RATE } from '../src/games/pump/rhythm.ts';
import { LessonRun } from '../src/games/pump/run.ts';

type Player = (run: LessonRun, t: number) => boolean;

/** Plays a lesson and checks at every step that nothing restarts, falls or jumps. */
function learn(id: string, player: Player, limit = 180) {
  const run = new LessonRun(LESSONS.find((l) => l.id === id)!, foilById('1600'), 75);
  const { sim, rhythm } = run;
  const before = new Map<number, number>();
  let x = sim.s.x, jump = 0;
  while (!run.outcome && run.time < limit) {
    run.step({ press: player(run, sim.s.t), foot: 0, lean: 0 });
    expect(run.sim).toBe(sim);
    expect(run.rhythm).toBe(rhythm);
    if (sim.s.x < x) throw new Error('the rider moved backwards');
    x = sim.s.x;
    for (const b of rhythm.beats) {
      if (before.has(b.id)) jump = Math.max(jump, Math.abs(b.start - before.get(b.id)!));
      before.set(b.id, b.start);
    }
  }
  expect(jump).toBeLessThanOrEqual(SLIDE_RATE * DT + 1e-9);
  return run;
}

/** Follows the blocks, but with a timing error that may shrink as pumps go by. */
const following = (error: (n: number) => number, seed = 1): Player => {
  const r = rng(seed);
  let n = 0, e = error(0);
  return (run, t) => {
    const s = run.sim.s, b = run.rhythm;
    if (s.pressed) {
      const mine = b.beats.find((q) => q.pressed === s.tPress);
      const up = t >= (mine ? mine.end : s.tPress + 0.4) + e * 0.5;
      if (up) { n++; e = error(n) + (r() - 0.5) * 0.06; }
      return !up;
    }
    const next = b.beats.find((q) => q.pressed === undefined && !q.verdict && !q.shown);
    return !!next && t >= next.start + e;
  };
};
/** Ignores the blocks and keeps their own beat. */
const own = (period: number, hold: number, phase: number): Player => (_r, t) => t > phase && (t - phase) % period < hold;

describe('finding the rhythm', () => {
  it.each(['one-pump', 'link'])('%s: late, early and wild players still get there without a restart', (id) => {
    const players: Record<string, Player> = {
      late: following(() => 0.2),
      early: following(() => -0.15),
      'half a beat out at first': following((n) => (n < 6 ? 0.45 : 0.05)),
      'wild, then settling': following((n) => 0.5 * Math.exp(-n / 5) * (n % 2 ? -1 : 1)),
    };
    for (const [name, p] of Object.entries(players)) expect(learn(id, p).outcome?.kind, name).toBe('passed');
  });
  it('the beat comes to a player who keeps a good beat of their own', () => {
    const { period } = { period: 0.4 + (LESSONS.find((l) => l.id === 'link')!.gap ?? 0.4) };
    for (const phase of [0.9, 1.1, 1.3, 1.5, 1.7]) expect(learn('link', own(period, 0.4, phase)).outcome?.kind, `phase ${phase}`).toBe('passed');
  });
  it('keeps a coach message until it has been shown', () => {
    const run = new LessonRun(LESSONS.find((l) => l.id === 'glide')!, foilById('1600'), 75);
    run.step({ press: true, foot: 0, lean: 0 });
    for (let i = 0; i < 20; i++) run.step({ press: i < 10, foot: 0, lean: 0 });
    expect(run.takeMessage()).toMatch(/Too early/);
    expect(run.takeMessage()).toBeNull();
  });
  it('hopeless pressing never drops the rider or restarts, and the coach steps in', () => {
    for (const p of [own(0.25, 0.1, 0), own(3, 2.5, 0), () => false] as Player[]) {
      const run = learn('one-pump', p, 40);
      expect(run.outcome?.kind).not.toBe('fell');
      expect(run.rhythm.shownCount).toBeGreaterThan(0);
      expect(run.sim.s.speed).toBeGreaterThan(run.sim.stall);
    }
  });
});
