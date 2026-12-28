import { G } from './foils.ts';

/** One regular wave train. Direction is the way it travels, radians, 0 = +x. */
export interface WaveSpec { height: number; period: number; dir: number; phase: number }

export interface WaveTrain {
  a: number; k: number; w: number; dx: number; dz: number; phase: number; depth: number; dir: number;
}

/** A stretch of rough water between two points along x. Outside the stretches it is calm. */
export interface Patch { from: number; to: number; strength: number }
/** Metres over which a patch builds and fades. */
export const PATCH_EDGE = 3;

export interface WaterSample {
  /** Surface height. */ eta: number;
  /** Surface slope. */ sx: number; sz: number;
  /** Water velocity at the sampled depth. */ u: number; v: number; w: number;
}

/** Linear wave theory for finite depth: w² = g k tanh(k d). */
export function solveK(omega: number, depth: number): number {
  let k = (omega * omega) / G;
  for (let i = 0; i < 60; i++) {
    const t = Math.tanh(k * depth);
    const f = G * k * t - omega * omega;
    const df = G * t + G * k * depth * (1 - t * t);
    k -= f / df;
  }
  return k;
}

export class WaveField {
  readonly trains: WaveTrain[];
  readonly depth: number;
  /** How fast the waves run compared with normal. Change it and call `advance` every step. */
  pace = 1;
  /** Height compared with normal. It can change during a run, slowly enough to look natural. */
  size = 1;
  private ahead = 0;
  /** If any, waves exist only inside these. */
  readonly patches: Patch[];
  constructor(specs: WaveSpec[] = [], depth = 50, patches: Patch[] = []) {
    this.depth = depth;
    this.patches = patches;
    this.trains = specs.map((s) => {
      const w = (2 * Math.PI) / s.period;
      return {
        a: s.height / 2, w, k: solveK(w, depth), depth, dir: s.dir,
        dx: Math.cos(s.dir), dz: Math.sin(s.dir), phase: s.phase,
      };
    });
  }

  advance(dt: number): void { this.ahead += (this.pace - 1) * dt; }
  /** Jumps to another moment. Only unseen while the size is 0. */
  skip(seconds: number): void { this.ahead += seconds; }
  /** The waves' own clock. */
  clock(t: number): number { return t + this.ahead; }

  /** Share of full wave height at x, and how fast it changes along x. */
  rough(x: number): [number, number] {
    if (!this.patches.length) return [1, 0];
    let e = 0, d = 0;
    for (const p of this.patches) {
      const a = Math.min(1, Math.max(0, (x - p.from) / PATCH_EDGE)), b = Math.min(1, Math.max(0, (p.to - x) / PATCH_EDGE));
      const f = a * a * (3 - 2 * a), g = b * b * (3 - 2 * b);
      e += p.strength * f * g;
      d += (p.strength * (6 * a * (1 - a) * g - 6 * b * (1 - b) * f)) / PATCH_EDGE;
    }
    return [e, d];
  }

  height(x: number, z: number, t: number): number {
    let e = 0;
    t = this.clock(t);
    for (const c of this.trains) e += c.a * this.size * Math.cos(c.k * (c.dx * x + c.dz * z) - c.w * t + c.phase);
    return e * this.rough(x)[0];
  }

  sample(x: number, y: number, z: number, t: number): WaterSample {
    const s: WaterSample = { eta: 0, sx: 0, sz: 0, u: 0, v: 0, w: 0 };
    t = this.clock(t);
    for (const c of this.trains) {
      const p = c.k * (c.dx * x + c.dz * z) - c.w * t + c.phase;
      const cos = Math.cos(p), sin = Math.sin(p), a = c.a * this.size;
      // Velocity decays with depth; clamp y so it does not grow above the mean level.
      const yy = Math.min(0, Math.max(-c.depth, y));
      const kd = Math.min(c.k * c.depth, 300);
      const ky = c.k * yy;
      // cosh(k(y+d))/sinh(kd) and sinh(k(y+d))/sinh(kd), written to avoid overflow.
      const den = 1 - Math.exp(-2 * kd);
      const ch = (Math.exp(ky) + Math.exp(-ky - 2 * kd)) / den;
      const sh = (Math.exp(ky) - Math.exp(-ky - 2 * kd)) / den;
      s.eta += a * cos;
      s.sx -= a * c.k * c.dx * sin;
      s.sz -= a * c.k * c.dz * sin;
      const uh = a * c.w * this.pace * ch * cos;
      s.u += uh * c.dx;
      s.v += uh * c.dz;
      s.w += a * c.w * this.pace * sh * sin;
    }
    if (this.patches.length) {
      const [e, d] = this.rough(x);
      s.sx = s.sx * e + s.eta * d;
      s.sz *= e; s.eta *= e; s.u *= e; s.v *= e; s.w *= e;
    }
    return s;
  }
}

export const phaseSpeed = (period: number, depth = 50) => {
  const w = (2 * Math.PI) / period;
  return w / solveK(w, depth);
};
