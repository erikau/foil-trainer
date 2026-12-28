import { CL_MAX, G, GEAR_MASS, RHO, chord, liftSlope, span, stallSpeed, type Foil } from './foils.ts';
import { WaveField, type WaterSample } from './waves.ts';

export const DT = 1 / 240;
export const MAST = 0.8;
/** Leg travel around the neutral riding stance, metres. */
export const LEG_MAX = 0.2;
export const LEG_MIN = -0.26;
const LEG_MID = -0.04;
/** How long the rider stays light after a release before settling into a glide stance. */
export const LIGHT_TIME = 0.55;

/** A press this long has used up the legs. Held further, the wing is only being pushed down. */
export const HOLD_LIMIT = 0.65;
/** Seconds past the limit until the wing has fully let go. */
const HOLD_FADE = 0.7;
/** At that point: how fast it sinks (m/s) and how much of the flow has separated. */
const HOLD_SINK = 0.5;
const HOLD_STALL = 0.35;

/** Effort (in g) at which the legs start braking for the end of their travel. */
const BRAKE = 0.5;
const MAST_CHORD = 0.12;
const ALPHA_LIMIT = 0.92;

export type FallCause =
  | 'stalled' | 'breached' | 'touchdown' | 'too-fast' | 'held-too-long' | 'overlean' | 'late-front-foot';

export interface Controls {
  /** Space: true while pressing down. */
  press: boolean;
  /** -1 back foot (nose up) … +1 front foot (nose down). */
  foot: number;
  /** -1 left … +1 right. */
  lean: number;
}

export interface Assists {
  /** 0…1: how much of the height holding and nose trimming is done for you. */
  trim: number;
}

export interface Force { surge: number; heave: number }
/** Extension point: anything that pulls on the rider, such as a wing. */
export type ForceSource = (s: SimState, wind: { x: number; z: number }) => Force;

export interface SimOptions {
  foil: Foil;
  riderMass: number;
  waves?: WaveField;
  assists?: Partial<Assists>;
  /** Peak pump force as a share of rider weight. */
  strength?: number;
  /** Wing depth the automatic trim aims for, metres (negative = under water). */
  trimDepth?: number;
  wind?: { x: number; z: number };
  forces?: ForceSource[];
  /** Never falls. For early lessons, where a tow rope keeps the rider going. */
  safe?: boolean;
  /** The feet choose the height that the automatic trim then holds. */
  feetSetHeight?: boolean;
  /** Endless energy, for the early lessons. */
  freshLegs?: boolean;
}

export interface SimState {
  t: number;
  x: number; z: number;
  heading: number;
  /** Speed over ground along the heading. */
  speed: number;
  /** Front wing height relative to still water, and its vertical speed. */
  y: number; vy: number;
  pitch: number; pitchRate: number;
  roll: number; rollRate: number;
  /** Leg extension from neutral, and its rate. */
  leg: number; legRate: number;
  /** Muscle activation, -1 light … +1 pressing. */
  drive: number;
  /** Force through the feet divided by rider weight. */
  load: number;
  trimPitch: number;
  foot: number;
  pressed: boolean;
  tPress: number; tRelease: number;
  stamina: number;
  legWork: number;
  distance: number;
  /** Wing height relative to the local surface. */
  depth: number;
  water: WaterSample;
  alpha: number;
  stall: number;
  /** 0 to 1: how far a press has been held past its useful length. */
  over: number;
  wet: boolean;
  wetTime: number; airTime: number; slowTime: number;
  touchdowns: number;
  thrust: number; drag: number;
  fallen: FallCause | null;
  recentPresses: number[];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export interface StartState { speed?: number; depth?: number; x?: number; z?: number; heading?: number; pitch?: number }

export class FoilSim {
  readonly foil: Foil;
  readonly mass: number;
  readonly riderMass: number;
  readonly waves: WaveField;
  readonly assists: Assists;
  readonly wind: { x: number; z: number };
  readonly forces: ForceSource[];
  strength: number;
  trimDepth: number;
  freshLegs: boolean;
  safe: boolean;
  private readonly feetSetHeight: boolean;
  s: SimState;

  private readonly b: number;
  private readonly c: number;
  private readonly a: number;
  private readonly addedMass: number;
  readonly stall: number;
  private wAvg = 0;
  private rateAvg = 0;

  constructor(o: SimOptions, start: StartState = {}) {
    this.foil = o.foil;
    this.riderMass = o.riderMass;
    this.mass = o.riderMass + GEAR_MASS;
    this.waves = o.waves ?? new WaveField();
    this.assists = { trim: 1, ...o.assists };
    this.wind = o.wind ?? { x: 0, z: 0 };
    this.forces = o.forces ?? [];
    this.strength = o.strength ?? 0.85;
    this.trimDepth = o.trimDepth ?? -0.3;
    this.freshLegs = o.freshLegs ?? false;
    this.safe = o.safe ?? false;
    this.feetSetHeight = o.feetSetHeight ?? false;
    this.b = span(o.foil);
    this.c = chord(o.foil);
    this.a = liftSlope(o.foil);
    this.addedMass = RHO * Math.PI * (this.c / 2) ** 2 * this.b;
    this.stall = stallSpeed(o.foil, o.riderMass);
    const x = start.x ?? 0, z = start.z ?? 0;
    const depth = start.depth ?? this.trimDepth;
    const eta = this.waves.height(x, z, 0);
    const water = this.waves.sample(x, eta + depth, z, 0);
    const speed = start.speed ?? 4;
    this.s = {
      t: 0, x, z, heading: start.heading ?? 0, speed, y: eta + depth, vy: water.w,
      pitch: start.pitch ?? 0, pitchRate: 0, roll: 0, rollRate: 0,
      leg: 0, legRate: 0, drive: 0, load: 1, trimPitch: 0, foot: 0,
      pressed: false, tPress: -9, tRelease: -9, stamina: 1, legWork: 0, distance: 0, depth, water,
      alpha: 0, stall: 0, over: 0, wet: false, wetTime: 0, airTime: 0, slowTime: 0, touchdowns: 0,
      thrust: 0, drag: 0, fallen: null, recentPresses: [],
    };
    this.s.trimPitch = this.requiredAlpha(speed) + (this.s.vy - water.w) / Math.max(1, speed);
    if (start.pitch === undefined) this.s.pitch = this.s.trimPitch;
  }

  /** Angle of attack that carries the weight at this speed, capped just before stall. */
  private requiredAlpha(v: number): number {
    const q = 0.5 * RHO * v * v;
    const need = (this.mass * G) / Math.max(1, q * this.foil.area * Math.cos(this.s?.roll ?? 0));
    return Math.min(need / this.a, (ALPHA_LIMIT * CL_MAX) / this.a);
  }

  step(c: Controls): void {
    const s = this.s;
    if (s.fallen) return;
    const dt = DT;
    s.t += dt;

    // --- Pump input ---------------------------------------------------------
    if (c.press !== s.pressed) {
      s.pressed = c.press;
      if (c.press) {
        s.tPress = s.t;
        s.recentPresses.push(s.t);
        if (s.recentPresses.length > 8) s.recentPresses.shift();
      } else s.tRelease = s.t;
    }
    const light = !s.pressed && s.t - s.tRelease < LIGHT_TIME;
    const driveTarget = s.pressed ? 1 : light ? -1 : 0;
    // Muscles take time to change force, so mashing averages out to nothing.
    s.drive += (driveTarget - s.drive) * (dt / 0.075);

    // With the legs straight there is nothing left to push with. Without a release the
    // weight stays on the wing: no rebound, no trimming, and the flow starts to let go.
    const over = s.pressed ? clamp((s.t - s.tPress - HOLD_LIMIT) / HOLD_FADE, 0, 1) : 0;
    s.over += (over - s.over) * (dt / 0.08);

    // --- Legs ---------------------------------------------------------------
    const W = this.riderMass * G;
    const tired = this.freshLegs ? 1 : 0.55 + 0.45 * clamp(s.stamina / 0.25, 0, 1);
    let f = 1 + this.strength * tired * s.drive;
    // Muscles push less the faster they extend, and the body favours mid-range.
    if (s.pressed || light) f += -0.2 * s.legRate - 0.7 * (s.leg - LEG_MID);
    // Legs brake in time for the end of their travel, as hard as that takes but no harder.
    const upStop = (Math.max(0, s.legRate) ** 2) / (2 * G * Math.max(0.012, LEG_MAX - s.leg));
    const downStop = (Math.max(0, -s.legRate) ** 2) / (2 * G * Math.max(0.012, s.leg - LEG_MIN));
    if (upStop > BRAKE) f = Math.min(f, 1 - upStop);
    if (downStop > BRAKE) f = Math.max(f, 1 + downStop);
    // Holding at either end: just standing there.
    if (s.leg > LEG_MAX - 0.03) f = Math.min(f, 1 + (LEG_MAX - 0.015 - s.leg) * 8 - s.legRate * 0.6);
    if (s.leg < LEG_MIN + 0.03) f = Math.max(f, 1 + (LEG_MIN + 0.015 - s.leg) * 8 - s.legRate * 0.6);
    // Settle to a relaxed stance when gliding.
    if (!s.pressed && !light) f += -s.leg * 3.2 - s.legRate * 0.75;
    f = clamp(f, 0, 2.1);
    s.load = f;
    const feet = f * W;

    // --- Water --------------------------------------------------------------
    const w = this.waves.sample(s.x, s.y, s.z, s.t);
    s.water = w;
    s.depth = s.y - w.eta;
    const ch = Math.cos(s.heading), sh = Math.sin(s.heading);
    const flow = Math.max(0.3, s.speed - (w.u * ch + w.v * sh));
    const sink = s.vy - w.w;
    const gamma = Math.atan2(sink, flow);
    const v2 = flow * flow + sink * sink;
    const q = 0.5 * RHO * v2;

    // --- Trim ---------------------------------------------------------------
    s.foot += (clamp(c.foot, -1, 1) - s.foot) * (dt / 0.09);
    if (this.feetSetHeight) this.trimDepth = clamp(this.trimDepth - s.foot * 0.3 * dt, -0.6, -0.22);
    const surfaceRate = w.w + (s.speed * ch * w.sx + s.speed * sh * w.sz);
    // Long swell is partly followed and partly soaked up by the mast. Short chop is flown through.
    this.rateAvg += (surfaceRate - this.rateAvg) * (dt / 0.1);
    // The rider feels the water lift them and lets the nose drop to match.
    this.wAvg += (w.w - this.wAvg) * (dt / 0.12);
    const a = this.assists.trim;
    // Height is bought with speed: without spare speed the nose stays down.
    const spare = clamp((flow / this.stall - 1.05) / 0.5, 0, 1);
    const climb = clamp(2.2 * (this.trimDepth - s.depth), -0.45, 0.3 * spare) * a * (1 - s.over) - HOLD_SINK * s.over + this.rateAvg * 0.7;
    // Pressing drops the nose and going light lifts it. The stroke is limited by the
    // legs, not by an angle, so the same movement is a steeper angle at low speed.
    const feather = (-0.82 / Math.max(2.5, flow)) * (f - 1) * (0.45 + 0.55 * a);
    s.trimPitch = this.requiredAlpha(flow) + (climb - this.wAvg) / Math.max(2, flow) + feather - s.foot * (this.feetSetHeight ? 0.03 : 0.075);
    // A rider feels the wing go soft and stops lifting the nose past the stall.
    s.trimPitch = Math.min(s.trimPitch, gamma + (1.2 * CL_MAX) / this.a);
    // Bigger wings damp pitch and roll more, so small ones feel twitchy.
    const size = Math.sqrt(this.foil.area / 0.16);
    const wn = 24 / Math.sqrt(size);
    const zeta = 0.85 * size;
    s.pitchRate += (wn * wn * (s.trimPitch - s.pitch) - 2 * zeta * wn * s.pitchRate) * dt;
    s.pitch += s.pitchRate * dt;

    // --- Front wing ---------------------------------------------------------
    const alpha = s.pitch - gamma;
    s.alpha = alpha;
    const tip = s.depth + (this.b / 2) * Math.abs(Math.sin(s.roll));
    const under2 = clamp(-s.depth / 0.05, 0, 1);
    const tipLoss = clamp((tip + 0.02) / 0.12, 0, 1) * 0.55;
    // Lift fades close to the surface and is lost when the wing breaks through.
    const surf = under2 * (1 - 0.45 * Math.exp((-2 * Math.max(0, -s.depth)) / this.c)) * (1 - tipLoss);
    let cl = this.a * alpha;
    const aStall = CL_MAX / this.a;
    // Flow separates with a delay of several chord lengths, so a quick press can
    // briefly go past the steady stall angle. Lingering there cannot.
    const sep = Math.max(clamp((alpha - aStall) / 0.09, 0, 1), HOLD_STALL * s.over);
    s.stall += (sep - s.stall) * Math.min(1, dt / ((7 * this.c) / flow));
    const attached = Math.min(cl, 1.5 * CL_MAX);
    const separated = Math.min(cl, 0.6 * CL_MAX);
    cl = attached * (1 - s.stall) + separated * s.stall;
    if (alpha < -0.12) cl = this.a * -0.12;
    const cd = 0.0078 + (cl * cl) / (Math.PI * this.foil.aspect * 0.9) + 0.3 * s.stall;
    const L = q * this.foil.area * cl * surf;
    const wingD = q * this.foil.area * cd * under2;

    // --- Mast, fuselage, board ----------------------------------------------
    const submerged = clamp(-s.depth, 0, MAST);
    const qf = 0.5 * RHO * flow * flow;
    const mastD = qf * (submerged * MAST_CHORD * 0.01 + 0.0008);
    const boardClear = s.depth + MAST;
    const dunk = Math.max(0, -boardClear);
    const boardD = dunk > 0 ? qf * (0.003 + 0.05 * Math.min(dunk, 0.15)) : 0;
    const boardL = dunk > 0 ? Math.min(dunk * 5200 + qf * dunk * 0.6, 2.2 * this.mass * G) - Math.min(0, s.vy) * 260 : 0;

    const thrust = -L * Math.sin(gamma);
    const lift = L * Math.cos(gamma) - wingD * Math.sin(gamma);
    let surge = thrust - wingD * Math.cos(gamma) - mastD - boardD;
    let extraHeave = 0;
    for (const src of this.forces) {
      const e = src(s, this.wind);
      surge += e.surge;
      extraHeave += e.heave;
    }
    s.thrust = thrust;
    s.drag = wingD + mastD + boardD;

    // --- Motion -------------------------------------------------------------
    s.speed = Math.max(0.2, s.speed + (surge / this.mass) * dt);
    const foilMass = GEAR_MASS + this.addedMass * under2;
    const footLoad = Math.max(0, feet - extraHeave);
    const aFoil = (lift * Math.cos(s.roll) + boardL - footLoad - GEAR_MASS * G) / foilMass;
    s.vy += aFoil * dt;
    s.y += s.vy * dt;
    const aRider = feet / this.riderMass - G;
    s.legRate += (aRider - aFoil) * dt;
    s.leg = s.leg + s.legRate * dt;
    if (s.leg > LEG_MAX) { s.leg = LEG_MAX; s.legRate = Math.min(0, s.legRate); }
    if (s.leg < LEG_MIN) { s.leg = LEG_MIN; s.legRate = Math.max(0, s.legRate); }

    const target = clamp(c.lean, -1, 1) * 0.42;
    const rn = 5.2, rz = 0.9 * size;
    s.rollRate += (rn * rn * (target - s.roll) - 2 * rz * rn * s.rollRate) * dt;
    s.roll += s.rollRate * dt;
    s.heading += ((G * Math.tan(s.roll)) / Math.max(2.5, s.speed)) * 0.75 * dt;
    s.x += s.speed * Math.cos(s.heading) * dt;
    s.z += s.speed * Math.sin(s.heading) * dt;
    s.distance += s.speed * dt;

    // --- Energy -------------------------------------------------------------
    const power = Math.max(0, feet * s.legRate);
    s.legWork += power * dt;
    // Anaerobic reserve that refills slowly, a simple critical-power model.
    const perKg = this.riderMass / 75;
    if (!this.freshLegs) s.stamina = clamp(s.stamina - ((power - 150 * perKg) * dt) / (17000 * perKg), 0, 1);

    this.checkFall(dunk > 0, dt);
  }

  private checkFall(wet: boolean, dt: number): void {
    const s = this.s;
    if (wet && !s.wet) s.touchdowns++;
    s.wet = wet;
    if (this.safe) return;
    s.wetTime = wet ? s.wetTime + dt : Math.max(0, s.wetTime - dt * 2);
    // This close to the surface the wing sucks in air and lets go.
    s.airTime = s.depth > -0.055 ? s.airTime + dt : 0;
    if (s.airTime > 0.14) s.fallen = Math.abs(s.roll) > 0.3 ? 'overlean' : 'breached';
    // Below flying speed with the board at the water there is no way back.
    const wallowing = s.speed < this.stall * 0.86 && s.depth < -MAST * 0.72;
    s.slowTime = wallowing ? s.slowTime + dt : Math.max(0, s.slowTime - dt * 0.5);
    if (!s.fallen && (s.wetTime > 0.9 || s.slowTime > 0.6 || (wet && s.speed < 1.7))) s.fallen = this.sinkCause();
  }

  /** Works out why the rider ran out of flight from what they were doing. */
  private sinkCause(): FallCause {
    const s = this.s;
    const r = s.recentPresses.filter((t) => s.t - t < 4);
    if (r.length >= 7 && (r[r.length - 1] - r[0]) / (r.length - 1) < 0.45) return 'too-fast';
    // Letting go at the last moment doesn't undo it.
    const held = s.pressed ? s.t - s.tPress : s.t - s.tRelease < 2 ? s.tRelease - s.tPress : 0;
    if (held > 1.2) return 'held-too-long';
    if (r.length === 0) return 'stalled';
    return 'touchdown';
  }
}
