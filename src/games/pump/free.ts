import { cruiseRatio, stallSpeed } from '../../sim/foils.ts';
import { WaveField } from '../../sim/waves.ts';
import { bumps, periodFor, beachWaves, type Lesson } from './lessons.ts';

export interface FreeOptions { sea: 'flat' | 'swell' | 'beach' | 'downwind'; size: number; trim: boolean; cues: boolean; tint: boolean; fresh: boolean; slow: boolean }
export const FREE_DEFAULTS: FreeOptions = { sea: 'flat', size: 50, trim: true, cues: true, tint: false, fresh: false, slow: false };
export const SEAS: Record<FreeOptions['sea'], string> = { flat: 'Flat water', swell: 'Clean swell', beach: 'Beach waves', downwind: 'Downwind bumps' };

export function freeRide(o: FreeOptions): Lesson {
  return {
    id: 'free', title: 'Free ride', skill: '', goal: 'No goal. Ride as long as you like.', steps: [], briefing: [],
    tip: 'Esc to change the settings.', keys: ['space', 'feet', 'lean'], foils: [],
    timeScale: o.slow ? 0.6 : 1, cues: o.cues ? 'full' : 'off', view: o.sea === 'flat' ? 'side' : 'chase', showLift: o.tint, footGuide: !o.trim,
    stars: ['', ''], rate: () => 1,
    setup: (foil, mass) => {
      const k = o.size / 50;
      const waves = o.sea === 'flat' ? new WaveField()
        : o.sea === 'swell' ? (() => { const T = periodFor(foil, mass, cruiseRatio(foil)); return new WaveField([{ period: T, dir: 0, phase: 1.2, height: 0.035 * 1.56 * T * T * (0.6 + 0.4 * k) }]); })()
        : o.sea === 'beach' ? beachWaves(foil, mass, 6, 0.75 * (0.5 + 0.5 * k))
        : bumps(foil, mass, 0.043 * (0.75 + 0.25 * k), 0.26);
      return {
        options: { waves, freshLegs: o.fresh, assists: { trim: o.trim ? 1 : 0.3 }, trimDepth: o.sea === 'flat' ? -0.3 : -0.4 },
        start: { speed: stallSpeed(foil, mass) * 1.6 },
      };
    },
    tracker: () => ({ update: (sim) => ({ progress: 0, label: `${sim.s.distance.toFixed(0)} m, ${sim.s.t.toFixed(0)} s`, done: false }) }),
  };
}
