import { Breeze } from '../../engine/breeze.ts';
import { RiderView } from '../../engine/rider.ts';
import type { Stage } from '../../engine/stage.ts';
import { Stepper } from '../../engine/stepper.ts';
import { WingView } from '../../engine/wing.ts';
import { foilById } from '../../sim/foils.ts';
import type { GameInstance } from '../registry.ts';
import { STEADY, WingBot } from './bot.ts';
import { cruise } from './free.ts';
import { WingRun } from './run.ts';

/** A rider who sails back and forth and jibes, for the home screen. */
export class WingShow implements GameInstance {
  private readonly stage: Stage;
  private readonly rider = new RiderView(foilById('1600'), undefined, true);
  private readonly breeze = new Breeze();
  private readonly stepper = new Stepper();
  private readonly wing: WingView;
  private run!: WingRun;
  private bot!: WingBot;
  /** Which way the rider faces, and how long the wing has been settled on its new side. */
  private turn = Math.PI;
  private settled = 0;

  constructor(stage: Stage) {
    this.stage = stage;
    this.begin();
    this.wing = new WingView(this.run.wing.area);
    stage.scene.add(this.rider.group, this.wing.group, this.breeze.mesh);
  }

  private begin(): void {
    this.run = new WingRun(cruise(), foilById('1600'), 75);
    this.bot = new WingBot(3, STEADY);
    this.turn = this.run.wing.s.side > 0 ? Math.PI : 0;
    this.settled = 0;
    this.stepper.reset();
    this.stage.resetCamera();
  }

  frame(dt: number, now: number): void {
    if (this.run.outcome) this.begin();
    const { run, stage } = this;
    this.stepper.advance(dt, 1, () => { if (!run.outcome) run.step(this.bot.act(run)); });
    const n = run.sim.s, w = run.wing.s, ahead = this.stepper.rest;
    const s = { ...n, t: n.t + ahead, x: n.x + Math.cos(n.heading) * n.speed * ahead, z: n.z + Math.sin(n.heading) * n.speed * ahead, y: n.y + n.vy * ahead };
    // The same change of feet as in the course: a moment after the wing has settled.
    const face = w.side > 0 ? Math.PI : 0;
    this.settled = Math.abs(this.turn - face) > 0.01 && w.up < 0.1 ? this.settled + dt : 0;
    if (this.settled > 0.8) this.turn += Math.sign(face - this.turn) * Math.min(Math.abs(face - this.turn), dt * 7);
    this.wing.update(w, now, dt);
    this.rider.update(s, dt, { fall: 0, wing: { turn: this.turn, kneel: 0, hold: (chest) => this.wing.hold(s, w, chest, 0) } });
    this.breeze.update(run.wind, s.x, s.z, s.t, dt, true);
    stage.wake(s, dt);
    stage.frame(s, run.sim.waves, 'side', dt, now, 0);
  }

  dispose(): void {
    this.rider.dispose();
    this.wing.dispose();
    this.breeze.dispose();
  }
}
