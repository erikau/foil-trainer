import type { WaveField, WaveTrain } from '../../sim/waves.ts';

/** A patch where the wave trains line up. It grows, carries for a while and fades. */
export interface Bump {
  /** Stays the same for as long as the bump lives. */
  id: string;
  /** Metres sideways (along z) to its middle, for someone who keeps up with the wave. */
  dz: number;
  /** Seconds until it is at its best. Negative once it is fading. */
  dt: number;
  /** How big it gets compared with the others: 1 is average. */
  size: number;
}

export interface BumpView {
  /** Height of the waves here: 0 flat, 1 the middle of a bump at its best. */
  strength: number;
  /** Place on the wave here: 0 on the crest, positive on the front face, ±0.5 in the trough. */
  place: number;
  /** The bump you are nearest to, then those around it. */
  bumps: Bump[];
}

const TAU = Math.PI * 2;
/** The bumps around the one at 0, 0, as steps in the phase of the two crossing trains. */
const AROUND = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/** How fast a crossing train falls out of step with the main one, for someone who moves along with it. */
export const drift = (main: WaveTrain, c: WaveTrain) => c.w - main.w - (c.k * c.dx - main.k) * (main.w / main.k);

/**
 * Finds the bumps in a sea made of one main wave train and two that cross it from either side.
 * The three only line up in places, and those places are the bumps. Further trains make some bumps bigger than others.
 */
export function readBumps(waves: WaveField, x: number, z: number, time: number): BumpView {
  const t = waves.clock(time), [m, a, b, ...rest] = waves.trains, full = m.a + a.a + b.a;
  const phase = (c: WaveTrain) => c.k * (c.dx * x + c.dz * z) - c.w * t + c.phase;
  const pm = phase(m), pa = phase(a) - pm, pb = phase(b) - pm;
  const re = m.a + a.a * Math.cos(pa) + b.a * Math.cos(pb), im = a.a * Math.sin(pa) + b.a * Math.sin(pb);
  const whole = pm + Math.atan2(im, re);
  const za = a.k * a.dz, zb = b.k * b.dz, ra = drift(m, a), rb = drift(m, b), det = -za * rb + zb * ra;
  const at = (na: number, nb: number): Bump => {
    const ea = na * TAU - pa, eb = nb * TAU - pb;
    const dz = (-ea * rb + eb * ra) / det, dt = (za * eb - zb * ea) / det;
    const extra = rest.reduce((sum, c) => sum + c.a * Math.cos(phase(c) - pm + c.k * c.dz * dz - drift(m, c) * dt), 0);
    return { id: `${na},${nb}`, dz, dt, size: 1 + extra / full };
  };
  // Nearest in phase: the pair of whole turns that leaves the trains most in step.
  let na = Math.round(pa / TAU), nb = Math.round(pb / TAU), best = Infinity;
  for (const [i, j] of [[0, 0], ...AROUND]) {
    const ea = pa - (Math.round(pa / TAU) + i) * TAU, eb = pb - (Math.round(pb / TAU) + j) * TAU;
    const d = ea * ea + eb * eb + (ea - eb) ** 2;
    if (d < best) { best = d; na = Math.round(pa / TAU) + i; nb = Math.round(pb / TAU) + j; }
  }
  return {
    strength: Math.hypot(re, im) / full,
    place: Math.atan2(Math.sin(whole), Math.cos(whole)) / TAU,
    bumps: [at(na, nb), ...AROUND.map(([i, j]) => at(na + i, nb + j))],
  };
}
