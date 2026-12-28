import { DT } from '../sim/sim.ts';

/** Turns uneven frames into fixed simulation steps, so results don't depend on frame rate. */
export class Stepper {
  private acc = 0;
  advance(frame: number, scale: number, step: () => void): void {
    this.acc += Math.min(frame, 0.1) * scale;
    while (this.acc >= DT - 1e-9) { this.acc -= DT; step(); }
  }
  /** Time not yet simulated, for drawing smoothly between steps. */
  get rest(): number { return Math.max(0, this.acc); }
  reset(): void { this.acc = 0; }
}
