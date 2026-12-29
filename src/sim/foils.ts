/** Foil sizes as data. Add an entry here to add a foil to the whole game. */
export interface Foil {
  id: string;
  /** Front wing projected area, m². */
  area: number;
  /** Span² / area. */
  aspect: number;
  name: string;
  character: string;
}

const foil = (cm2: number, aspect: number, name: string, character: string): Foil => ({
  id: String(cm2), area: cm2 / 1e4, aspect, name, character,
});

export const FOILS: Foil[] = [
  foil(2000, 8, '2000', 'Easiest to keep flying. Slow and draggy.'),
  foil(1600, 8, '1600', 'Slow, stable and forgiving. Start here.'),
  foil(1200, 8.5, '1200', 'Livelier. Needs cleaner timing.'),
  foil(900, 9.5, '900', 'Fast. A missed pump costs you.'),
  foil(600, 11, '600', 'Expert. Very fast, twitchy, drops quickly when slow.'),
];

export const foilById = (id: string): Foil => {
  const f = FOILS.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown foil ${id}`);
  return f;
};

export const span = (f: Foil) => Math.sqrt(f.area * f.aspect);
export const chord = (f: Foil) => f.area / span(f);
export const liftSlope = (f: Foil) => (2 * Math.PI) / (1 + 2 / f.aspect);
export const CL_MAX = 1.25;

/**
 * Drag of the wing section itself, without the part that comes from making lift. It rises steeply towards the stall.
 * Fitted to XFOIL data for NACA 2411 and 2412 at Reynolds number 500,000 (airfoiltools.com), lift 0.2 to 1.2.
 */
export const profileDrag = (cl: number) => 0.0066 + 0.0255 * Math.max(0, cl - 0.5) ** 2;

/**
 * Lift answers a change of angle at once, except for `share` of it, which grows in as the wake is left behind:
 * a fraction `rate` for each half chord travelled. Interpolated between aspect ratio 6 and infinity in table 1 of
 * https://arxiv.org/abs/2001.06734, so it holds for aspect ratios from 6 up.
 */
export const liftLag = (f: Foil) => ({ share: 0.5 - 0.834 / f.aspect, rate: 0.215 + 0.996 / f.aspect });

export const RHO = 1000;
export const G = 9.81;
export const GEAR_MASS = 8;

/** Slowest speed (m/s) at which the wing can carry the rider. */
export const stallSpeed = (f: Foil, riderMass: number) =>
  Math.sqrt(((riderMass + GEAR_MASS) * G) / (0.5 * RHO * f.area * CL_MAX));

/** Comfortable speed as a multiple of stall speed. Small foils have less in hand. */
export const cruiseRatio = (f: Foil) => 1.5 + 0.1 * Math.min(1, Math.max(0, (f.area - 0.06) / 0.1));
