import { DT, type Force, type ForceSource, type SimState } from './sim.ts';

export const AIR = 1.22;
const deg = Math.PI / 180;
/** Angle between chord and wind where the canopy stops fluttering, pulls best, and stalls. */
export const FILLS = 7 * deg, BEST = 15 * deg, STALLS = 23 * deg;
/** Back hand all the way in, and all the way out, as the angle between wing and board. */
export const SHEET_IN = 4 * deg, SHEET_OUT = 115 * deg;
/** How fast the back hand moves the wing: slowly in the first moment, for small corrections, then faster. */
export const SHEET_FINE = 28 * deg;
const SHEET_RATE = 85 * deg, SHEET_RAMP = 0.6;
/** Seconds to swing it overhead or down again. */
const LIFT_TIME = 0.4;
/** Wings are short, wide and soft, with a thick round leading edge, so they lift less and drag more than a sail. */
const ASPECT = 2.7, SLOPE = (0.7 * 2 * Math.PI) / (1 + 2 / ASPECT), CL_TOP = 0.8, CD_EDGE = 0.065;
/** Held in front, the wing leans over you by this much, so a part of the pull carries your weight. */
const TILT = 22 * deg;
/** The most sideways pull a rider can lean against, as a share of body weight. */
export const HOLD = 0.6;
/** Drag area of the rider, m². */
const BODY = 0.3;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Lift and drag of the wing at an angle to the wind. Soft canopies flutter first, then fill, then stall. */
export function wingLift(alpha: number): { cl: number; cd: number; flutter: number; stall: number } {
  const fill = smooth(1 * deg, FILLS, alpha), stall = smooth(STALLS - 4 * deg, STALLS + 14 * deg, alpha);
  const attached = Math.min(CL_TOP, SLOPE * Math.max(0, alpha + 2 * deg)) * fill;
  // Stalled, it is a plate across the wind: still pushing, but mostly downwind.
  const plate = 1.15 * Math.sin(clamp(alpha, 0, Math.PI));
  const cl = attached * (1 - stall) + plate * Math.cos(alpha) * stall;
  const cd = CD_EDGE + (attached * attached) / (Math.PI * ASPECT * 0.8) * (1 - stall) + plate * Math.sin(clamp(alpha, 0, Math.PI)) * stall;
  return { cl, cd, flutter: 1 - fill, stall };
}

export interface WingControls {
  /** +1 pulls the back hand in, -1 lets it out. */
  sheet: number;
  /** True while the wing is held overhead. */
  lift: boolean;
}

export interface WingState {
  /** The side the wind fills it from: +1 right, -1 left. It can only change overhead. */
  side: 1 | -1;
  /** Angle between wing and board, radians. Small is pulled in. */
  sheet: number;
  /** 0 in front of you, 1 overhead. */
  up: number;
  /** How much it lifts while overhead, 0 to 1. */
  carry: number;
  /** Angle to the wind. */
  alpha: number;
  flutter: number;
  stall: number;
  /** Apparent wind: speed, and the angle it comes from relative to the board, + is from the right. */
  aws: number; awa: number;
  /** Total pull of the wing, newtons, and its share of the rider's weight. */
  pull: number; share: number;
  /** The sideways part you have to lean against, as a share of weight. More than HOLD is too much. */
  lean: number;
  /** Seconds the wind has been filling it from the wrong side, and pulling harder than you can hold. */
  backed: number; over: number;
}

/** A hand-held wing. Pass `source` to FoilSim, and set `controls` before every step. */
export class Wing {
  readonly area: number;
  controls: WingControls = { sheet: 0, lift: false };
  /** The back hand finds the best angle by itself. */
  auto: boolean;
  s: WingState;
  private readonly weight: number;
  private held = false;
  /** Seconds the back hand has been moving the same way. */
  private moving = 0;
  private way = 0;

  constructor(o: { area: number; riderMass: number; side?: 1 | -1; sheet?: number; auto?: boolean; up?: boolean }) {
    this.area = o.area;
    this.weight = o.riderMass * 9.81;
    this.auto = o.auto ?? false;
    this.held = !!o.up;
    this.s = { side: o.side ?? 1, sheet: o.sheet ?? SHEET_OUT, up: o.up ? 1 : 0, carry: 0, alpha: 0, flutter: 1, stall: 0, aws: 0, awa: 0, pull: 0, share: 0, lean: 0, backed: 0, over: 0 };
  }

  readonly source: ForceSource = (s, wind) => this.step(s, wind);

  /** The angle between wing and board that pulls best right now. */
  get ideal(): number { return clamp(Math.abs(this.s.awa) - BEST, SHEET_IN, SHEET_OUT); }

  step(rider: SimState, wind: { x: number; z: number }): Force {
    const w = this.s, c = this.controls;
    const ch = Math.cos(rider.heading), sh = Math.sin(rider.heading);
    // The wind you feel is the wind minus your own speed.
    const ax = wind.x - rider.speed * ch, az = wind.z - rider.speed * sh;
    w.aws = Math.hypot(ax, az);
    w.awa = wrap(Math.atan2(-az, -ax) - rider.heading);

    if (this.held && !c.lift) {
      // It comes down on the side the wind is on now, with the back hand still open.
      w.side = w.awa >= 0 ? 1 : -1;
      w.sheet = clamp(Math.abs(w.awa) - 5 * deg, SHEET_IN, SHEET_OUT);
    }
    this.held = c.lift;
    w.up = clamp(w.up + ((c.lift ? 1 : -1) * DT) / LIFT_TIME, 0, 1);
    // Going up, the back hand lets go. Pulling it in up there turns the wing into an umbrella.
    const carry = c.lift && (c.sheet > 0 || (this.auto && rider.air)) ? 1 : 0;
    w.carry += (carry - w.carry) * Math.min(1, DT / 0.2);
    if (!c.lift) {
      // By itself it also opens up when the pull gets hard to hold.
      const want = this.auto && !c.sheet ? clamp((w.sheet - this.ideal) / (4 * deg) - Math.max(0, w.lean - HOLD * 0.75) * 40, -1, 1) : c.sheet;
      this.moving = want && Math.sign(want) === this.way ? this.moving + DT : 0;
      this.way = Math.sign(want);
      const rate = SHEET_FINE + (SHEET_RATE - SHEET_FINE) * smooth(0.12, SHEET_RAMP, this.moving);
      w.sheet = clamp(w.sheet - want * rate * DT, SHEET_IN, SHEET_OUT);
    }

    const q = 0.5 * AIR * w.aws * w.aws, dx = ax / Math.max(0.1, w.aws), dz = az / Math.max(0.1, w.aws);
    // In front: across the wind, away from the side it comes from.
    // Just past the bow it flutters, and a little past the stern it still fills. Beyond that it is backed.
    const on = w.awa * w.side, right = on > -10 * deg || on < -160 * deg;
    w.alpha = (on < -160 * deg ? on + 2 * Math.PI : on) - w.sheet;
    const f = right ? wingLift(w.alpha) : { cl: 0, cd: 0.1 + 0.9 * Math.sin(Math.min(Math.PI / 2, Math.abs(w.alpha))) ** 2, flutter: 0, stall: 1 };
    const front = 1 - smooth(0, 1, w.up), lift = q * this.area * f.cl * front;
    // Lift points across the wind, towards the bow.
    const lx = -dz * w.side, lz = dx * w.side;
    let drag = q * (this.area * f.cd * front + BODY);
    // Overhead it lines up with the wind. Flat it flies like a flag, tilted it lifts.
    const above = wingLift(w.carry * (BEST + 1 * deg)), top = 1 - front;
    drag += q * this.area * (0.045 * (1 - w.carry) + above.cd * 0.8 * w.carry) * top;
    const heave = lift * Math.sin(TILT) + q * this.area * above.cl * top * w.carry;
    const fx = lift * Math.cos(TILT) * lx + drag * dx, fz = lift * Math.cos(TILT) * lz + drag * dz;

    w.flutter = front * f.flutter + top * (1 - w.carry) * 0.5;
    w.stall = front * f.stall;
    w.pull = Math.hypot(fx, fz, heave);
    w.share = w.pull / this.weight;
    const side = -fx * sh + fz * ch;
    w.backed = !right && front > 0.5 && w.aws > 2.5 ? w.backed + DT : Math.max(0, w.backed - DT * 2);
    w.lean = Math.abs(side) / this.weight;
    w.over = w.lean > HOLD ? w.over + DT : Math.max(0, w.over - DT);
    return { surge: fx * ch + fz * sh, heave, side };
  }
}
