import { DT, type Controls } from '../../sim/sim.ts';
import { wrap } from './lessons.ts';
import { DOCK_PLAN, type LessonRun } from './run.ts';

/** Small seeded random generator, so test runs repeat exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BotSkill { /** Mean lateness and spread of key presses, seconds. */ delay: number; jitter: number }

/** Follows the cues like a person: a bit late, a bit uneven, keys on or off only. */
export class Bot {
  private c: Controls = { press: false, foot: 0, lean: 0 };
  private offset: number;
  private think = 0;
  private readonly rand: () => number;
  private readonly skill: BotSkill;
  private tapUntil = -1;
  private t = 0;

  constructor(seed: number, skill: BotSkill) {
    this.rand = rng(seed);
    this.skill = skill;
    this.offset = this.noise();
  }

  private noise(): number {
    const u = Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(2 * Math.PI * this.rand());
    return this.skill.delay + this.skill.jitter * u;
  }

  act(run: LessonRun): Controls {
    this.t += DT;
    const { sim, rhythm, view, lesson, dock } = run;
    const s = sim.s;
    if (dock && dock.phase !== 'done') return this.dock(run);

    if (lesson.id === 'glide') {
      const gliding = run.tow.speed === 0;
      this.c.press = s.pressed ? s.t - s.tPress < 0.3 : gliding && s.speed / sim.stall < 1.3 - this.offset * 0.5;
      return this.c;
    }
    // One timing error for each press and another for each release.
    const beat = rhythm.beats.find((b) => b.pressed === undefined && !b.verdict && !b.shown);
    if (s.pressed) {
      const mine = rhythm.beats.find((b) => b.pressed === s.tPress);
      if (s.t >= (mine ? mine.end : s.tPress + 0.4) + this.offset) { this.c.press = false; this.offset = this.noise(); }
    } else if (beat && s.t >= beat.start + this.offset) { this.c.press = true; this.offset = this.noise(); }

    // Decisions about feet and leaning come about five times a second.
    this.think -= DT;
    if (this.think <= 0) {
      this.think = 0.18;
      this.c.foot = 0;
      if (lesson.keys.includes('feet') && view.band) {
        const mid = (view.band[0] + view.band[1]) / 2;
        const e = (view.level ? s.y : s.depth) + s.vy * 0.1 - mid;
        this.c.foot = e > 0.06 ? 1 : e < -0.06 && s.speed > sim.stall * 1.3 ? -1 : 0;
      }
      this.c.lean = 0;
      if (lesson.keys.includes('lean') && view.heading !== undefined) {
        const aim = lesson.course || view.wave || view.bump || Math.cos(view.heading) < 0 ? view.heading : view.heading - s.z * 0.02;
        const e = wrap(aim - s.heading) - s.roll * 0.35;
        this.c.lean = e > 0.12 ? 1 : e < -0.12 ? -1 : 0;
      }
    }
    return this.c;
  }

  private dock(run: LessonRun): Controls {
    const d = run.dock!, c = this.c;
    if (this.t > this.tapUntil) { c.press = false; c.foot = 0; }
    const step = DOCK_PLAN[d.next];
    const due = d.phase === 'ready' ? this.t > 0.5 : d.t >= step.at + this.offset;
    const key = d.phase === 'ready' ? 'Space' : step.key;
    if (due && !c.press && c.foot === 0) {
      if (key === 'Space') c.press = true; else c.foot = key === 'A' ? -1 : 1;
      this.tapUntil = this.t + 0.09;
      this.offset = this.noise();
    }
    return c;
  }
}

export const STEADY: BotSkill = { delay: 0.02, jitter: 0.045 };
export const PRACTISED: BotSkill = { delay: 0.01, jitter: 0.025 };
/** The two smallest foils are for riders who already have the timing. */
export const skillFor = (foilId: string): BotSkill => (Number(foilId) <= 900 ? PRACTISED : STEADY);
