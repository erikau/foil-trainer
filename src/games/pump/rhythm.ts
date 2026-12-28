import { cruiseRatio } from '../../sim/foils.ts';
import type { FoilSim } from '../../sim/sim.ts';

/** Press and light durations that the simulation rewards (see tests/physics.test.ts). */
export const PRESS_TIME = 0.4;
export const LIGHT_TIME = 0.4;
/** Speed, as a multiple of stall speed, above which gliding beats pumping. */
export const GLIDE_SPEED = 1.66;
export const PUMP_SPEED = 1.52;
/** A press or release this close to the beat counts as on time. */
export const ON_TIME = 0.11;
/** Within this, a pump still counts as linked. */
export const LINKED = 0.17;
/** How far from a beat a press may be and still belong to it. */
const MATCH = 0.34;
/** How far ahead beats are planned, so they slide into view instead of popping up. */
const AHEAD = 3;
/** Fastest a beat may slide, in seconds per second, so the ring closes evenly and never jumps. */
export const SLIDE_RATE = 0.5;
/** The usual warning before the first beat after a glide. */
const NOTICE = 0.55;

export type Cue = 'press' | 'light' | 'glide';
export type Verdict = 'good' | 'early' | 'late' | 'short' | 'long' | 'missed';

export interface Beat {
  id: number;
  start: number;
  end: number;
  /** When it was planned. */
  born: number;
  verdict?: Verdict;
  pressed?: number;
  /** The coach does this one for you. */
  shown?: boolean;
}
export interface PumpRecord { error: number; hold: number; good: boolean; verdict: Verdict }

/**
 * A steady beat. It never jumps: when the player is off, it slides gently
 * towards them while they adjust to it, until the two meet.
 */
export class Rhythm {
  beats: Beat[] = [];
  pumps: PumpRecord[] = [];
  /** Your own presses, for drawing. An open press has no end. */
  presses: { start: number; end: number | null }[] = [];
  /** Set when speed is needed soon, such as when leaving a wave: pump sooner. */
  push = false;
  /** No pumping for now: no beats, and presses aren't judged. */
  rest = false;
  /** Warning before the first beat after a rest, seconds. */
  wake = 1.6;
  /** Warning before the first beat after a glide, seconds. */
  notice = NOTICE;
  /** Consecutive pumps that didn't work. */
  struggle = 0;
  /** How much help the coach gives, 0 to 1. Builds with misses and fades slowly with good pumps. */
  help = 0;
  /** Beats the coach has demonstrated. */
  shownCount = 0;
  private rested = false;
  private gliding = false;
  private slide = 0;
  private nextId = 1;
  private current: Beat | null = null;
  private wasPressed = false;
  private last = 0;
  private readonly sim: FoilSim;
  private readonly continuous: boolean;
  private readonly coached: boolean;
  private readonly gap: number;

  constructor(sim: FoilSim, o: { continuous?: boolean; coached?: boolean; gap?: number; lead?: number } = {}) {
    this.sim = sim;
    this.continuous = !!o.continuous;
    this.coached = !!o.coached;
    this.gap = o.gap ?? LIGHT_TIME;
    if (this.continuous) this.add(o.lead ?? 0.5);
    else this.gliding = true;
  }

  private add(start: number): void { this.beats.push({ id: this.nextId++, start, end: start + PRESS_TIME, born: this.sim.s.t }); }

  /** Allowed error. A coached player who is struggling gets a wider target. */
  get tolerance(): number { return ON_TIME + (this.coached ? 0.13 * this.help : 0); }

  /** True while there is enough speed and height, or a wave is doing the work. */
  private canGlide(gliding: boolean): boolean {
    if (this.continuous) return false;
    const { s, stall } = this.sim, ratio = s.speed / stall;
    if (s.depth < -0.6 || (s.depth < -0.48 && ratio < 1.8)) return false;
    if (this.push) return ratio > 2;
    // Heading into the waves there is a climb and a drop coming, so keep some in hand.
    const m = this.sim.waves.trains[0];
    if (m && m.a > 0.15 && Math.cos(s.heading - m.dir) < 0.3) return ratio > 1.85;
    const lifted = s.water.w > 0.16 && ratio > cruiseRatio(this.sim.foil) - (this.sim.foil.area < 0.08 ? 0.07 : 0.13);
    return lifted || ratio > (gliding ? PUMP_SPEED : GLIDE_SPEED);
  }

  private judge(b: Beat | null, error: number, hold: number, verdict: Verdict): void {
    const good = verdict === 'good';
    if (b) b.verdict = verdict;
    this.pumps.push({ error, hold, good, verdict });
    this.struggle = good ? 0 : this.struggle + 1;
    this.help = Math.max(0, Math.min(1, this.help + (good ? -0.07 : 0.2)));
    if (this.coached && this.struggle >= 3) {
      const next = this.beats.find((x) => x.start > this.sim.s.t + 0.3);
      if (next) { next.shown = true; this.shownCount++; this.struggle = 1; }
    }
  }

  private onPress(t: number): void {
    this.presses.push({ start: t, end: null });
    let best: Beat | null = null;
    for (const b of this.beats) {
      const d = Math.abs(t - b.start);
      if (b.pressed === undefined && !b.verdict && d < MATCH && (!best || d < Math.abs(t - best.start))) best = b;
    }
    this.current = best;
    if (best) {
      best.pressed = t;
      if (!best.shown) this.slide += Math.max(-0.12, Math.min(0.15, (t - best.start) * 0.7));
      return;
    }
    // Pressing between beats. The first time may be a slip; after that, let the beat come to them.
    const next = this.beats.find((b) => b.start > t);
    if (next && this.struggle > 0) {
      const period = PRESS_TIME + this.gap, want = t + period - next.start;
      this.slide = want - Math.round(want / period) * period;
    }
  }

  private onRelease(t: number): void {
    const p = this.presses[this.presses.length - 1];
    if (p) p.end = t;
    const b = this.current;
    this.current = null;
    const hold = p ? t - p.start : 0;
    if (b?.shown) { b.verdict = 'good'; return; }
    if (!b) {
      const near = this.beats.reduce<Beat | null>((a, x) => (!a || Math.abs(x.start - t) < Math.abs(a.start - t) ? x : a), null);
      const e = near ? (p?.start ?? t) - near.start : MATCH;
      this.judge(null, e, hold, e > 0 ? 'late' : 'early');
      return;
    }
    // A late release also carries the next beat along, so there is time to go light.
    if (!b.shown) this.slide += Math.max(-0.06, Math.min(0.08, (t - b.end) * 0.5));
    const at = b.pressed! - b.start, len = hold - PRESS_TIME, tol = this.tolerance;
    const verdict: Verdict = Math.abs(at) > tol && Math.abs(at) >= Math.abs(len) ? (at > 0 ? 'late' : 'early')
      : Math.abs(len) > tol ? (len > 0 ? 'long' : 'short') : 'good';
    this.judge(b, Math.abs(len) > Math.abs(at) ? len : at, hold, verdict);
  }

  update(): void {
    const s = this.sim.s, t = s.t, dt = t - this.last;
    this.last = t;
    if (s.pressed !== this.wasPressed) {
      this.wasPressed = s.pressed;
      if (this.rest) this.current = null;
      else if (s.pressed) this.onPress(t); else if (this.presses.length) this.onRelease(t);
    }
    if (this.rest) { this.rested = this.gliding = true; this.beats = []; this.presses = []; this.slide = 0; return; }
    // Slide coming beats smoothly, never faster than the eye can follow.
    if (this.slide) {
      const d = Math.sign(this.slide) * Math.min(Math.abs(this.slide), SLIDE_RATE * dt);
      this.slide -= d;
      for (const b of this.beats) {
        if (b.start > t) { b.start += d; b.end += d; }
        // Pressed late? The beat stretches, so there is still time for a full push.
        else if (b.end > t + 0.02 && !b.shown) b.end += d;
      }
    }
    for (const b of this.beats) {
      if (b.pressed === undefined && !b.verdict && !b.shown && t > b.start + MATCH) {
        b.verdict = 'missed';
        // Skipping a pump is only a mistake where every pump is asked for.
        if (this.coached) this.judge(b, MATCH, 0, 'missed');
      }
    }
    this.beats = this.beats.filter((b) => b.end > t - 4);
    this.presses = this.presses.filter((p) => p.end === null || p.end > t - 4);

    // Between beats, call a glide if there is speed or lift to spare. A beat about to arrive stays.
    const next = this.next;
    if (!this.gliding && !s.pressed && next && next.start - t > 0.12 && this.beats[0].end <= t && this.canGlide(false)) {
      this.gliding = true;
      this.beats = this.beats.filter((b) => b.start <= t);
    }
    if (this.gliding && !this.canGlide(true)) { this.gliding = false; this.add(t + (this.rested ? this.wake : this.notice)); this.rested = false; }
    if (!this.gliding) {
      let end = this.beats[this.beats.length - 1]?.end ?? t;
      while (end + this.gap < t + AHEAD) { this.add(end + this.gap); end += this.gap + PRESS_TIME; }
    }
  }

  /** The beat to press on now, or the next one. */
  get next(): Beat | undefined { return this.beats.find((b) => b.end > this.sim.s.t); }
  get cue(): Cue {
    const n = this.next, t = this.sim.s.t;
    if (n && n.start <= t) return 'press';
    const before = this.beats.filter((b) => b.end <= t).pop();
    return before && t - before.end < 0.5 && !this.gliding ? 'light' : 'glide';
  }
  /** True while a glide is about to end and a press is on its way. */
  get armed(): boolean { return this.cue === 'glide' && !!this.next; }
  /** True while the coach is doing the pump. */
  get showing(): boolean { const n = this.next; return !!n?.shown && n.start - this.sim.s.t < 0.35; }
  get accuracy(): number {
    const p = this.pumps.filter((x) => x.verdict !== 'missed');
    return p.length ? p.filter((x) => x.good).length / p.length : 0;
  }
}
