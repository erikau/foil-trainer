import type { Foil } from '../../sim/foils.ts';
import { DT, FoilSim, type Controls } from '../../sim/sim.ts';
import type { WindField } from '../../sim/wind.ts';
import { Wing, type WingControls } from '../../sim/wing.ts';
import type { Tracker, WingFall, WingLesson, WingView } from './lessons.ts';

export type WingInput = Controls & WingControls;
export type WingOutcome = { kind: 'passed'; stars: 1 | 2 | 3 } | { kind: 'fell'; cause: WingFall };

/** How long you can stand against a backed wing, or one that pulls harder than you can hold, seconds. */
const BACKED = 1, OVERPOWERED = 0.9;

/** One attempt at a wing lesson: water, wind, wing and goal, with no graphics. */
export class WingRun {
  readonly lesson: WingLesson;
  readonly foil: Foil;
  readonly mass: number;
  readonly sim: FoilSim;
  readonly wing: Wing;
  readonly wind: WindField;
  view: WingView = { progress: 0, label: '', done: false };
  outcome: WingOutcome | null = null;
  time = 0;
  private said: string | null = null;
  private readonly tracker: Tracker;

  constructor(lesson: WingLesson, foil: Foil, mass: number) {
    this.lesson = lesson;
    this.foil = foil;
    this.mass = mass;
    const { wind, wing, options, start } = lesson.setup(foil, mass);
    this.wind = wind;
    this.wing = new Wing({ riderMass: mass, ...wing });
    this.sim = new FoilSim({ foil, riderMass: mass, floats: true, feetSetHeight: true, freshLegs: true, ...options, wind, forces: [this.wing.source] }, start);
    this.tracker = lesson.tracker(foil, mass);
  }

  step(c: WingInput): void {
    if (this.outcome) return;
    this.time += DT;
    const { sim, wing } = this, s = sim.s;
    wing.controls = { sheet: c.sheet, lift: c.lift };
    if (this.lesson.land) {
      // On the beach only the wing moves.
      s.t += DT;
      wing.step(s, this.wind.at(s.x, s.z, s.t));
    } else sim.step(this.view.kneel ? { ...c, foot: 0, press: false } : c);
    const v = this.tracker.update(this, c, DT);
    this.view = v;
    if (v.say) this.said = v.say;
    if (v.done) this.outcome = { kind: 'passed', stars: this.tracker.rate() };
    else if (s.fallen) this.fell(s.fallen);
    else if (v.failed) this.fell(v.failed);
    else if (!this.lesson.land && !sim.safe) {
      if (wing.s.backed > BACKED) this.fell('backwinded');
      else if (wing.s.over > OVERPOWERED && !s.air) this.fell('overpowered');
    }
  }
  private fell(cause: WingFall): void { this.outcome = { kind: 'fell', cause }; }

  /** The latest coach message not yet shown. Several steps can pass between two frames. */
  takeMessage(): string | null { const m = this.said; this.said = null; return m; }
}
