import type { Foil } from '../../sim/foils.ts';
import { stallSpeed } from '../../sim/foils.ts';
import { DT, FoilSim, type Controls, type ForceSource } from '../../sim/sim.ts';
import type { Lesson, LessonFall, Tracker, TrackerView } from './lessons.ts';
import { Rhythm } from './rhythm.ts';

/** Seconds between running steps, and the landing windows after them. */
export const STEP_TIME = 0.42;
export const STEPS = 4;
export const DOCK_LENGTH = 5.2;

/** The start as a fixed timeline: steps on Space, then A, then D. Seconds after the first step. */
export const DOCK_PLAN: { key: 'Space' | 'A' | 'D'; at: number }[] = [
  ...Array.from({ length: STEPS - 1 }, (_, i) => ({ key: 'Space' as const, at: (i + 1) * STEP_TIME })),
  { key: 'A', at: STEPS * STEP_TIME }, { key: 'D', at: STEPS * STEP_TIME + 0.22 },
];

export interface DockState {
  phase: 'ready' | 'run' | 'jump' | 'front' | 'done';
  /** Seconds since the first step. */
  t: number;
  /** Position in DOCK_PLAN. */
  next: number;
  backAt: number;
  quality: number;
  x: number;
}

export type Outcome = { kind: 'passed'; stars: 1 | 2 | 3 } | { kind: 'fell'; cause: LessonFall };

/** One attempt at a lesson: simulation, coach rhythm and goal, with no graphics. */
export class LessonRun {
  readonly lesson: Lesson;
  readonly foil: Foil;
  readonly mass: number;
  sim: FoilSim;
  rhythm: Rhythm;
  view: TrackerView;
  dock: DockState | null = null;
  outcome: Outcome | null = null;
  /** Tow rope: speed it holds in m/s, and how hard it is pulling in newtons. */
  readonly tow = { speed: 0, pull: 0 };
  /** Extra slow motion while the player is struggling, 0.6 to 1. */
  pace = 1;
  time = 0;
  private said: string | null = null;
  private readonly tracker: Tracker;
  private last: Controls = { press: false, foot: 0, lean: 0 };

  constructor(lesson: Lesson, foil: Foil, mass: number) {
    this.lesson = lesson;
    this.foil = foil;
    this.mass = mass;
    this.tracker = lesson.tracker(foil, mass);
    this.tow.speed = (lesson.tow ?? 0) * stallSpeed(foil, mass);
    this.sim = this.makeSim();
    this.rhythm = this.makeRhythm();
    this.view = { progress: 0, label: '', done: false };
    if (lesson.dockStart) this.dock = { phase: 'ready', t: 0, next: 0, backAt: 0, quality: 1, x: -DOCK_LENGTH };
  }

  private makeSim(speed?: number, pitch?: number): FoilSim {
    const { options, start } = this.lesson.setup(this.foil, this.mass);
    const rope: ForceSource = (s) => {
      this.tow.pull = Math.min(320, Math.max(0, (this.tow.speed - s.speed) * 900));
      return { surge: this.tow.pull, heave: 0 };
    };
    return new FoilSim({ foil: this.foil, riderMass: this.mass, forces: this.lesson.tow ? [rope] : [], ...options }, { ...start, speed: speed ?? start.speed, pitch });
  }

  private makeRhythm(): Rhythm {
    const { continuous, coached, gap } = this.lesson;
    return new Rhythm(this.sim, { continuous, coached, gap, lead: coached ? 1.5 : 0.5 });
  }

  step(c: Controls): void {
    if (this.outcome) return;
    this.time += DT;
    if (this.dock && this.dock.phase !== 'done') { this.stepDock(c); this.last = { ...c }; return; }
    // While the coach demonstrates, the coach's timing drives the legs.
    const show = this.rhythm.showing;
    this.sim.step(show ? { ...c, press: this.rhythm.cue === 'press' } : c);
    this.rhythm.update();
    const pace = this.lesson.coached ? 1 - 0.35 * this.rhythm.help : 1;
    this.pace += (pace - this.pace) * DT * 1.2;
    const v = this.tracker.update(this.sim, this.rhythm, DT);
    this.view = v;
    if (v.say) this.said = v.say;
    this.last = { ...c };
    if (v.safe !== undefined) this.sim.safe = v.safe;
    if (v.tow !== undefined) this.tow.speed = v.tow * stallSpeed(this.foil, this.mass);
    if (v.done) this.outcome = { kind: 'passed', stars: this.stars() };
    else if (this.sim.s.fallen) this.outcome = { kind: 'fell', cause: this.sim.s.fallen as LessonFall };
    else if (v.failed) this.outcome = { kind: 'fell', cause: v.failed };
  }

  /** The latest coach message not yet shown. Several steps can pass between two frames. */
  takeMessage(): string | null { const m = this.said; this.said = null; return m; }

  private stars(): 1 | 2 | 3 {
    const t = this.tracker as Tracker & { misses?: () => number; ratio?: () => number; rate?: () => 1 | 2 | 3 };
    if (t.rate) return t.rate();
    if (t.misses) return t.misses() === 0 ? 3 : t.misses() <= 2 ? 2 : 1;
    if (t.ratio) return t.ratio() >= 0.8 ? 3 : t.ratio() >= 0.6 ? 2 : 1;
    return this.lesson.rate(this.sim, this.rhythm);
  }

  private stepDock(c: Controls): void {
    const d = this.dock!;
    const tap = {
      Space: c.press && !this.last.press,
      A: c.foot < -0.5 && this.last.foot >= -0.5,
      D: c.foot > 0.5 && this.last.foot <= 0.5,
    };
    this.view = { progress: 0, label: 'On the dock', done: false };
    if (d.phase === 'ready') {
      if (tap.Space) d.phase = 'run';
      return;
    }
    d.t += DT;
    const step = DOCK_PLAN[d.next];
    d.x = Math.min(0, d.x + (d.phase === 'run' ? Math.min(1, (d.t + 0.42) / 1.4) : 1) * 3.6 * DT);
    if (step.key === 'A' && tap.D) { this.outcome = { kind: 'fell', cause: 'missed-timing' }; return; }
    if (tap[step.key]) {
      const err = Math.abs(d.t - step.at);
      if (step.key === 'D') { this.land(d, d.t - d.backAt); return; }
      // Uneven steps cost run-up speed.
      d.quality -= Math.max(0, err - 0.06) * 0.5;
      if (step.key === 'A') { d.phase = 'front'; d.backAt = d.t; }
      d.next++;
      if (DOCK_PLAN[d.next].key === 'A') d.phase = 'jump';
    } else if (step.key === 'D') {
      if (d.t - d.backAt > 0.62) this.outcome = { kind: 'fell', cause: 'late-front-foot' };
    } else if (d.t > step.at + 0.6) this.outcome = { kind: 'fell', cause: 'missed-timing' };
  }

  private land(d: DockState, gap: number): void {
    // The nose climbs until the front foot lands.
    const nose = Math.max(0, gap - 0.25) * 0.5;
    const speed = stallSpeed(this.foil, this.mass) * 1.5 * (0.7 + 0.3 * Math.max(0, d.quality));
    const flat = this.makeSim(speed);
    this.sim = nose > 0 ? this.makeSim(speed, flat.s.pitch + nose) : flat;
    this.rhythm = this.makeRhythm();
    d.phase = 'done';
  }
}
