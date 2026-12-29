import { DT } from '../../sim/sim.ts';
import { BEST, HOLD, SHEET_FINE } from '../../sim/wing.ts';
import { rng, type BotSkill } from '../pump/bot.ts';
import { wrap } from './lessons.ts';
import type { WingInput, WingRun } from './run.ts';

/** Seconds between decisions, like someone who looks, thinks and then moves. */
const THINK = 0.12;
/** Corrects the course from where the arrow on screen shows, radians. Any tighter, and a late rider weaves in a way people don't. */
const OFF = 0.2;

/** Rides like a person who follows the coach: a bit late, a bit uneven, keys on or off only. */
export class WingBot {
  private readonly rand: () => number;
  private readonly skill: BotSkill;
  private t = 0;
  private think = 0;
  /** The back hand works in taps: how long the current one lasts, and when to look again. */
  private tap = { dir: 0, until: 0, rest: 0 };
  /** Decisions already made but not yet carried out. */
  private queue: { at: number; c: WingInput }[] = [];
  private c: WingInput = { press: false, foot: 0, lean: 0, sheet: 0, lift: false };
  constructor(seed: number, skill: BotSkill) { this.rand = rng(seed); this.skill = skill; }

  act(run: WingRun): WingInput {
    this.t += DT;
    if (this.t >= this.think) {
      // People react in real time, so slow motion helps them.
      const slow = run.lesson.timeScale;
      this.think = this.t + THINK * slow;
      const late = Math.max(0, this.skill.delay + this.skill.jitter * (this.rand() * 2 - 0.4)) * slow;
      this.queue.push({ at: this.t + late, c: this.decide(run) });
    }
    while (this.queue.length && this.queue[0].at <= this.t) this.c = this.queue.shift()!.c;
    return this.c;
  }

  private decide(run: WingRun): WingInput {
    const { sim, wing, view, lesson } = run, s = sim.s, w = wing.s, want = view.want ?? {}, uses = lesson.keys;
    let lean = 0, sheet = 0;
    if (uses.includes('lean') && view.heading !== undefined) {
      const e = wrap(view.heading - s.heading) - s.rollRate * 0.12;
      lean = e > OFF ? 1 : e < -OFF ? -1 : 0;
    }
    if (uses.includes('sheet') && w.up < 0.2) {
      const band = view.pull, tap = this.tap;
      // Too open is below 0, too far in is above. With a set pull, or more than is easy to hold, less is right.
      let e = w.alpha - BEST;
      if (band) e = Math.min(BEST, Math.max(e, (w.share - (band[0] + band[1]) / 2) / 1.4));
      else e = Math.max(e, (w.lean - HOLD * 0.8) / 1.4);
      if (want.sheet !== undefined) e = 0.3;
      if (this.t > tap.rest && Math.abs(e) > 0.07) { tap.dir = -Math.sign(e); tap.until = this.t + Math.min(0.5, (Math.abs(e) / SHEET_FINE) * 0.8); tap.rest = tap.until + 0.3; }
      sheet = this.t < tap.until ? tap.dir : 0;
    }
    return { lean, sheet, lift: !!want.lift, foot: want.foot ?? 0, press: !!want.press };
  }
}
export const STEADY: BotSkill = { delay: 0.12, jitter: 0.08 };
