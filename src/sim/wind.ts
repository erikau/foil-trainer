/** One knot in m/s. */
export const KNOT = 0.5144;

/** The pattern of gusts: share, speed of change along the wind, slant across it, start. `engine/water.ts` draws from the same numbers. */
export const GUST_WAVES = [[0.62, 0.55, 0.03, 0], [0.38, 1.27, -0.05, 1.7]] as const;
/** From here on the pattern (-1 to 1) counts as a gust, for the coach, the water and the dial alike. */
export const GUST = 0.375;

export interface WindOptions {
  /** Mean speed, m/s. */
  speed: number;
  /** Where it blows from, radians, 0 = from +x. */
  from: number;
  /** Gusts and lulls as a share of the mean speed: 0.25 swings between about 75% and 125%. */
  gusts?: number;
  /** Moves the pattern of gusts, so two runs can differ. */
  phase?: number;
}

/** Wind over the water. Gusts are patches that travel with it, so you can see one coming from upwind. */
export class WindField {
  readonly speed: number;
  readonly from: number;
  readonly gusts: number;
  /** Strength compared with normal, and a shift of direction in radians. Both can change during a run. */
  factor = 1;
  veer = 0;
  private readonly phase: number;

  constructor(o: WindOptions) {
    this.speed = o.speed;
    this.from = o.from;
    this.gusts = o.gusts ?? 0;
    this.phase = o.phase ?? 0;
  }

  /** From a plain velocity, blowing evenly. */
  static steady(x: number, z: number): WindField { return new WindField({ speed: Math.hypot(x, z), from: Math.atan2(-z, -x) }); }

  /** Where it blows from right now. */
  get origin(): number { return this.from + this.veer; }

  /** Speed at which the gusts travel, m/s. */
  get drift(): number { return Math.max(2, this.speed); }
  /** Seconds on the gusts' own clock. */
  clock(t: number): number { return t + this.phase; }

  /** The pattern of gusts at a place: -1 in the deepest lull, 1 at the top of a gust. */
  gust(x: number, z: number, t: number): number {
    if (!this.gusts) return 0;
    const c = Math.cos(this.from), n = Math.sin(this.from);
    // Seconds along the wind, and metres across it.
    const a = this.clock(t) + (x * c + z * n) / this.drift, b = -x * n + z * c;
    return GUST_WAVES.reduce((g, [share, along, across, start]) => g + share * Math.sin(along * a + across * b + start), 0);
  }

  /** Strength at a place compared with the mean, 1 in steady wind. */
  strength(x: number, z: number, t: number): number { return this.factor * (1 + this.gusts * this.gust(x, z, t)); }

  /** Seconds until a gust reaches someone moving at (vx, vz): 0 inside one, null if none comes in time. */
  untilGust(x: number, z: number, vx: number, vz: number, t: number, within = 6): number | null {
    if (!this.gusts) return null;
    for (let d = 0; d <= within; d += 0.1) if (this.gust(x + vx * d, z + vz * d, t + d) >= GUST) return d;
    return null;
  }

  /** Velocity of the air, m/s. */
  at(x: number, z: number, t: number): { x: number; z: number } {
    const v = this.speed * this.strength(x, z, t);
    return { x: -Math.cos(this.origin) * v, z: -Math.sin(this.origin) * v };
  }
}
