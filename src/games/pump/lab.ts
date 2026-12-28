import type { RiderView } from '../../engine/rider.ts';
import { foilById, stallSpeed } from '../../sim/foils.ts';
import { FoilSim } from '../../sim/sim.ts';
import { Rhythm } from './rhythm.ts';

export type LabTest = 'glide' | 'pumps' | 'rhythm';
export const LAB_TESTS: { id: LabTest; name: string; what: string }[] = [
  { id: 'glide', name: 'Glide only', what: 'Both start at 22 km/h and nobody pumps. Which one carries further?' },
  { id: 'pumps', name: 'Same pumps', what: 'Identical pumps at an identical rhythm, from the same speed, for 20 seconds.' },
  { id: 'rhythm', name: 'Each at its best', what: 'Each rider starts at a comfortable speed for the foil and pumps only when needed, for 20 seconds.' },
];
export const LAB_TIME = 20;

export interface LabSide { foil: string; sim: FoilSim; rhythm: Rhythm; view?: RiderView; ended: number | null; top: number }

/** Two foils, one rider weight, one test. */
export class LabRun {
  readonly sides: LabSide[];
  private readonly test: LabTest;
  constructor(a: string, b: string, mass: number, test: LabTest) {
    this.test = test;
    const same = Math.max(stallSpeed(foilById(a), mass), stallSpeed(foilById(b), mass)) * 1.45;
    this.sides = [a, b].map((id, i) => {
      const foil = foilById(id);
      const speed = test === 'glide' ? 22 / 3.6 : test === 'pumps' ? same : stallSpeed(foil, mass) * 1.6;
      const sim = new FoilSim({ foil, riderMass: mass }, { speed, z: i ? 1.3 : -1.3 });
      return { foil: id, sim, rhythm: new Rhythm(sim), ended: null, top: speed };
    });
  }
  get done(): boolean { return this.sides.every((s) => s.ended !== null); }
  step(): void {
    for (const s of this.sides) {
      if (s.ended !== null) continue;
      const st = s.sim.s;
      s.rhythm.update();
      const press = this.test === 'pumps' ? st.t % 0.8 < 0.4
        : this.test === 'rhythm' && s.rhythm.cue === 'press';
      s.sim.step({ press, foot: 0, lean: 0 });
      s.top = Math.max(s.top, st.speed);
      if (st.fallen || (this.test !== 'glide' && st.t >= LAB_TIME)) s.ended = st.t;
    }
  }
  summary(): string {
    const [a, b] = this.sides, big = Number(a.foil) >= Number(b.foil) ? a : b, small = big === a ? b : a;
    if (a.foil === b.foil) return 'Same foil on both sides, so the result is the same.';
    const d = (s: LabSide) => s.sim.s.distance, up = (s: LabSide) => !s.sim.s.fallen;
    if (this.test === 'glide') {
      const far = d(big) > d(small) ? big : small;
      return `The ${far.foil} went further. The ${small.foil} has less drag at speed, but needs ${(small.sim.stall * 3.6).toFixed(0)} km/h to stay up. The ${big.foil} still flies at ${(big.sim.stall * 3.6).toFixed(0)} km/h, so it gives you more time to react.`;
    }
    if (up(big) && !up(small)) return `The ${big.foil} kept flying and the ${small.foil} didn’t. On flat water the small foil asks for more power than these pumps give. Save it for swell and downwind.`;
    if (up(big) && up(small)) return `Both kept flying. The ${small.foil} covered ${Math.abs(d(small) - d(big)).toFixed(0)} m ${d(small) > d(big) ? 'more' : 'less'} in the same time, with less margin for a missed pump. Choose the ${big.foil} to learn or in weak conditions, the ${small.foil} when waves supply the power.`;
    return `The ${big.foil} came down${up(small) ? ` and the ${small.foil} didn’t` : ', and so did the other'}. Try the other tests to see where each one works.`;
  }
}
