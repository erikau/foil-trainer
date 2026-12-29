import { RiderView } from '../../engine/rider.ts';
import type { Stage } from '../../engine/stage.ts';
import { Stepper } from '../../engine/stepper.ts';
import { foilById } from '../../sim/foils.ts';
import type { GameInstance } from '../registry.ts';
import { Bot, STEADY } from './bot.ts';
import { FREE_DEFAULTS, freeRide } from './free.ts';
import { LessonRun } from './run.ts';

/** A rider who pumps along on flat water, for the home screen. */
export class PumpShow implements GameInstance {
  private readonly stage: Stage;
  private readonly rider = new RiderView(foilById('1600'));
  private readonly stepper = new Stepper();
  private run!: LessonRun;
  private bot!: Bot;

  constructor(stage: Stage) {
    this.stage = stage;
    stage.scene.add(this.rider.group);
    this.begin();
  }

  private begin(): void {
    this.run = new LessonRun({ ...freeRide({ ...FREE_DEFAULTS, fresh: true }), keys: [] }, foilById('1600'), 75);
    this.bot = new Bot(3, STEADY);
    this.stepper.reset();
    this.stage.resetCamera();
  }

  frame(dt: number, now: number): void {
    if (this.run.outcome) this.begin();
    const { run, stage } = this;
    this.stepper.advance(dt, run.pace, () => { if (!run.outcome) run.step(this.bot.act(run)); });
    const n = run.sim.s, ahead = this.stepper.rest;
    const s = { ...n, t: n.t + ahead, x: n.x + Math.cos(n.heading) * n.speed * ahead, z: n.z + Math.sin(n.heading) * n.speed * ahead, y: n.y + n.vy * ahead };
    this.rider.update(s, dt, { fall: 0 });
    stage.wake(s, dt);
    stage.frame(s, run.sim.waves, 'side', dt, now, 0);
  }

  dispose(): void { this.rider.dispose(); }
}
