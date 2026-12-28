import type { Rhythm, Verdict } from './rhythm.ts';

/** Longest time the ring takes to close, seconds. In a steady beat it closes over the light half. */
export const CLOSE_TIME = 0.9;
/** How long the word for the last pump stays up. */
const VERDICT_TIME = 0.45;

/**
 * What the ring shows. `rest`: nothing coming. `close`: it closes in and lands when it is time to press.
 * `hold`: a line runs round the button and is full when it is time to let go. `k` runs from 0 to 1.
 * `open`: nobody has pressed on this beat yet.
 */
export interface Ring { phase: 'rest' | 'close' | 'hold'; k: number; shown: boolean; open: boolean }
export interface Word { text: string; tone: 'press' | 'light' | 'good' }

export const REST: Ring = { phase: 'rest', k: 0, shown: false, open: true };
const VERDICTS: Record<Verdict, string> = { good: 'Good', early: 'Too early', late: 'Too late', short: 'Too short', long: 'Too long', missed: 'Missed' };

export type Mode = 'glide' | 'pump';
/** How long there must be nothing to press before it counts as a glide, seconds. Hides gaps too short to rest in. */
const SETTLE = 0.3;
/** Whether to pump or rest, held steady so it never flickers. Pumping shows at once, since it can't wait. */
export class PumpMode {
  private until = -Infinity;
  update(r: Rhythm, t: number): Mode {
    if (r.next) this.until = t + SETTLE;
    return t < this.until ? 'pump' : 'glide';
  }
}

/** The beat at time `t` as a ring. */
export function pumpRing(r: Rhythm, t: number): Ring {
  const on = r.beats.find((b) => b.start <= t && b.end > t);
  if (on) return { phase: 'hold', k: (t - on.start) / (on.end - on.start), shown: !!on.shown, open: on.pressed === undefined };
  const next = r.beats.find((b) => b.start > t);
  if (!next) return REST;
  // Start wide after the last press, or when the beat was called, so the ring never pops up half closed.
  const before = r.beats.filter((b) => b.end <= t).pop();
  const time = Math.max(0.2, Math.min(CLOSE_TIME, next.start - Math.max(before?.end ?? -Infinity, next.born)));
  const left = next.start - t;
  return left < time ? { phase: 'close', k: 1 - left / time, shown: !!next.shown, open: next.pressed === undefined } : REST;
}

/** The one word above the button: what to do now, or how the last pump went. */
export function pumpWord(r: Rhythm, t: number, pressed: boolean): Word {
  const ring = pumpRing(r, t), last = r.presses[r.presses.length - 1];
  if (ring.shown) return { text: 'Watch', tone: 'light' };
  if (pressed) {
    // Holding is right until the end of the beat this press belongs to.
    const mine = last && r.beats.find((b) => b.pressed === last.start);
    return mine && t < mine.end ? { text: 'Hold', tone: 'press' } : { text: 'Let go', tone: 'light' };
  }
  const pump = r.pumps[r.pumps.length - 1];
  if (ring.phase === 'hold' && ring.open) return { text: 'Hold', tone: 'press' };
  if (pump && last && last.end !== null && t - last.end < VERDICT_TIME) return { text: VERDICTS[pump.verdict], tone: pump.good ? 'good' : 'press' };
  return r.next ? { text: 'Get ready', tone: 'light' } : { text: 'Glide', tone: 'light' };
}
