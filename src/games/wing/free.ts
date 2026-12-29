import { WaveField } from '../../sim/waves.ts';
import { swell } from '../pump/lessons.ts';
import { WIND_FROM, areaFor, flying, goodSize, setup, sheetCue, turns, windAngle, type Tracker, type WingLesson } from './lessons.ts';

export interface FreeOptions { knots: number; area: number; sea: 'flat' | 'chop' | 'swell'; gusts: boolean; auto: boolean; slow: boolean }
export const FREE_DEFAULTS: FreeOptions = { knots: 16, area: 4.5, sea: 'flat', gusts: true, auto: false, slow: false };
export const WINDS = [10, 13, 16, 19, 22, 25];
export const SIZES = [3, 3.5, 4, 4.5, 5, 6, 7];
export const SEAS: Record<FreeOptions['sea'], string> = { flat: 'Flat water', chop: 'Wind chop', swell: 'Swell' };

/** What this much wing will feel like in this much wind. */
export function sizeNote(knots: number, area: number, mass: number): string {
  const k = area / goodSize(knots, mass);
  return k < 0.72 ? 'Small for this wind. You may not get off the water.' : k < 0.88 ? 'On the small side. Easy to hold, slow to get going.'
    : k <= 1.15 ? 'A good size for you in this wind.' : k <= 1.4 ? 'On the big side. Early to fly, and a handful in the gusts.' : 'Too big. Expect to be pulled over.';
}

/** The course relative to the wind, in the words riders use. */
export function courseName(angle: number): string {
  const a = Math.abs(angle) * (180 / Math.PI);
  return a < 42 ? 'Too close to the wind' : a < 72 ? 'Upwind' : a < 108 ? 'Across the wind' : a < 155 ? 'Downwind' : 'Straight downwind';
}

/** Counts what you do, for as long as you like. */
function anything(): Tracker {
  let tacks = 0, jibes = 0, side = 0, touch = 0, top = 0, jumped = 0, best = 0, was = false;
  return {
    rate: () => 1,
    update(run) {
      const { sim, wind } = run, s = sim.s, w = run.wing.s, angle = windAngle(sim, wind), now = angle >= 0 ? 1 : -1;
      let say: string | undefined;
      if (!side) side = now;
      // Settled on the other side without touching down since the turn began.
      if (Math.abs(angle) < 0.7 || Math.abs(angle) > 2.4) { if (!was) touch = s.touchdowns; was = true; }
      else {
        if (now !== side && w.side === now) {
          const dry = s.touchdowns === touch && flying(sim), tack = Math.abs(angle) < Math.PI / 2;
          if (dry) { if (tack) tacks++; else jibes++; say = `Dry ${tack ? 'tack' : 'jibe'}.`; }
          side = now;
        }
        if (now === side) was = false;
      }
      top = Math.max(top, s.speed);
      if (s.landing && s.jumps > jumped && !s.air) { jumped = s.jumps; if (s.landing.time > 0.25) { best = Math.max(best, s.landing.time); say = `${s.landing.time.toFixed(1)} seconds in the air.`; } }
      const cue = sheetCue(run.wing), counts = [`${tacks} tacks`, `${jibes} jibes`, best ? `best jump ${best.toFixed(1)} s` : ''].filter(Boolean).join(', ');
      return {
        progress: 0, label: counts, done: false, say,
        hint: s.air ? `Wing overhead (E)${run.wing.auto ? '' : ' and pulled in (W)'}, and level the board (D).` : `${courseName(angle)}. ${w.up > 0.5 ? 'Wing overhead.' : cue > 0 ? 'Pull in (W).' : cue < 0 ? 'Let out (S).' : flying(sim) ? 'Pulling well.' : 'Build speed, then back foot (A) to fly.'}`,
      };
    },
  };
}

export function freeRide(o: FreeOptions, mass: number): WingLesson {
  const waves = o.sea === 'flat' ? undefined : new WaveField(o.sea === 'chop'
    // Both run with the wind.
    ? [swell(1.7, 0.045, -WIND_FROM, 0), swell(2.1, 0.035, -WIND_FROM + 0.6, 2), swell(1.4, 0.03, -WIND_FROM - 0.7, 4)]
    : [swell(4.6, 0.03, -WIND_FROM, 0), swell(1.6, 0.03, -WIND_FROM + 0.4, 2)]);
  return {
    id: 'free', title: 'Free ride', goal: `${o.knots} knots, ${o.area} m². Ride where you like.`, steps: [], briefing: [],
    tip: 'Fill the wing, build speed, then the back foot (A) to fly.', keys: ['sheet', 'lift', 'lean', 'feet', 'space'], foils: [],
    timeScale: o.slow ? 0.6 : 1, view: 'chase', gear: { knots: o.knots, area: o.area }, stars: ['', ''],
    // Sized for this rider already, so undo the scaling by weight.
    setup: setup({ knots: o.knots, area: o.area / (areaFor(100, mass) / 100), gusts: o.gusts ? 0.25 : 0, course: 90, auto: o.auto, afloat: true, options: { waves, jumps: true, depthRange: [-0.86, -0.18] } }),
    tracker: anything,
  };
}

/** The rider behind the menu: back and forth across the wind, for ever. */
export const cruise = (): WingLesson => ({ ...freeRide({ ...FREE_DEFAULTS, gusts: false, auto: true }, 75), id: 'cruise', keys: ['lift', 'lean'], setup: setup({ knots: 16, area: 5, course: 100, auto: true }), tracker: () => turns('jibe', Infinity) });
