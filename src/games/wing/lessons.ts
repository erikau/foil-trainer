import { stallSpeed, type Foil } from '../../sim/foils.ts';
import { MAST, type FallCause, type FoilSim, type SimOptions, type StartState } from '../../sim/sim.ts';
import type { WaveField } from '../../sim/waves.ts';
import { GUST, KNOT, WindField, type WindOptions } from '../../sim/wind.ts';
import { BEST, HOLD, SHEET_OUT, type Wing } from '../../sim/wing.ts';
import type { WingInput, WingRun } from './run.ts';

export type WingFall = FallCause | 'backwinded' | 'overpowered' | 'drifted';
export type WingKey = 'sheet' | 'lift' | 'lean' | 'feet' | 'space';

/** What the lesson wants right now, for the buttons and the scripted rider. */
export interface Want {
  lift?: boolean; foot?: number; press?: boolean;
  /** Back hand in (1), out (-1) or still (0), where that isn’t simply what fills the wing. */
  sheet?: number;
}

export interface WingView {
  progress: number;
  label: string;
  done: boolean;
  failed?: WingFall;
  /** Heading to aim for, radians. */
  heading?: number;
  /** Height band to stay in, wing depth in metres. */
  band?: [number, number];
  /** How hard the wing should pull, as a share of body weight. */
  pull?: [number, number];
  /** On the knees, the feet are not in use yet. */
  kneel?: boolean;
  gate?: number;
  want?: Want;
  hint?: string;
  say?: string;
}
export interface Tracker { update(run: WingRun, c: WingInput, dt: number): WingView; rate(): 1 | 2 | 3 }

export interface WingSetup {
  wind: WindField;
  wing: { area: number; side?: 1 | -1; sheet?: number; auto?: boolean; up?: boolean };
  options: Partial<SimOptions>;
  start: StartState;
}
export interface Gate { x: number; z: number; r: number }

export interface WingLesson {
  id: string;
  title: string;
  goal: string;
  steps: string[];
  briefing: string[];
  tip: string;
  keys: WingKey[];
  foils: string[];
  timeScale: number;
  view: 'side' | 'chase';
  /** Lessons to pass first. Without it, the one before. */
  needs?: string[];
  /** On the beach: no board, no water. */
  land?: boolean;
  /** Starts on the knees. */
  kneels?: boolean;
  gates?: Gate[];
  /** Wind and wing for a 75 kg rider, for the menu. */
  gear: { knots: number; area: number };
  stars: [string, string];
  setup(foil: Foil, mass: number): WingSetup;
  tracker(foil: Foil, mass: number): Tracker;
}

const deg = Math.PI / 180;
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The wind comes from the right of a rider heading along x, so the side view shows wing, rider and foil at once. */
export const WIND_FROM = Math.PI / 2;
/** Angle between the wind and where the board points: 0 straight into it, + with the wind from the right. */
export const windAngle = (sim: FoilSim, wind: WindField): number => wrap(wind.origin - sim.s.heading);
export const flying = (sim: FoilSim): boolean => !sim.s.wet && sim.s.depth > -0.72;
/** Wings are chosen by body weight. */
export const areaFor = (area: number, mass: number): number => Math.round(area * (mass / 75) * 10) / 10;
/** A wing size that suits this wind, m². */
export const goodSize = (knots: number, mass: number): number => Math.min(7, Math.max(2.5, Math.round(((72 / knots) * mass) / 75 * 2) / 2));

/** Depth where the foil rests with the board on the water. */
export const ON_WATER = -MAST - 0.06;
const FLOAT: StartState = { speed: 0.4, depth: -MAST - 0.15, pitch: 0.03 };
const FLY_DEPTH = -0.4;

interface Conditions { knots: number; area: number; gusts?: number; course: number; auto?: boolean; afloat?: boolean; wind?: Partial<WindOptions>; waves?: WaveField; options?: Partial<SimOptions> }
/** Wind, wing and start for a lesson. `course` is the angle from the wind, degrees. */
export const setup = (o: Conditions) => (foil: Foil, mass: number): WingSetup => ({
  wind: new WindField({ speed: o.knots * KNOT, from: WIND_FROM, gusts: o.gusts, ...o.wind }),
  wing: { area: areaFor(o.area, mass), side: 1, auto: o.auto, sheet: o.afloat ? SHEET_OUT : Math.max(0.1, Math.abs(o.course) * deg * 0.5 - BEST) },
  options: { trimDepth: o.afloat ? ON_WATER : FLY_DEPTH, depthRange: [ON_WATER, -0.2], waves: o.waves, ...o.options },
  start: { heading: WIND_FROM - o.course * deg, ...(o.afloat ? FLOAT : { speed: stallSpeed(foil, mass) * 1.7, depth: FLY_DEPTH }) },
});

/** Stars for a share of time spent right. */
const share = (good: () => number, total: () => number, two = 0.6, three = 0.8) => (): 1 | 2 | 3 => { const k = good() / Math.max(0.01, total()); return k >= three ? 3 : k >= two ? 2 : 1; };
const byMisses = (n: () => number, two = 2) => (): 1 | 2 | 3 => (n() === 0 ? 3 : n() <= two ? 2 : 1);

/** The canopy is full and not stalled. */
export const pullsWell = (wing: Wing): boolean => wing.s.up < 0.2 && wing.s.flutter < 0.35 && wing.s.stall < 0.35;
/** +1 pull in, -1 let out, 0 fine. The same line the dial shows. */
export function sheetCue(wing: Wing): number {
  const w = wing.s;
  if (w.up > 0.2) return 0;
  return w.lean > HOLD * 0.88 || w.stall > 0.35 ? -1 : w.flutter > 0.35 ? 1 : 0;
}

const arrow = (d: number) => (d > 0 ? 'right (→)' : 'left (←)');

/** The wing goes up as a turn through the wind starts, and comes down once the wind is on the new side. */
export function wingFor(run: WingRun, goal: number, up: boolean): boolean {
  const g = wrap(run.wind.origin - goal), side = g >= 0 ? 1 : -1, w = run.wing.s, now = windAngle(run.sim, run.wind) * side;
  if (!up && w.side === side) return false;
  if (w.side === side && now > 0) return false;
  // Clear of the bow or the stern, or the wind would catch it from behind.
  return !(now > 15 * deg && now < 165 * deg && w.awa * side > 14 * deg);
}

/** The course to steer for a buoy: straight there if the wind allows, otherwise zigzag up or down. `up` is how close to the wind to go, degrees. */
export function sailTo(run: WingRun, g: Gate, up = 52): number {
  const { s } = run.sim, from = run.wind.origin, side = run.wing.s.side;
  const UP = up * deg, DOWN = 132 * deg;
  const bearing = Math.atan2(g.z - s.z, g.x - s.x), a = wrap(from - bearing), own = a * side;
  if (Math.abs(a) < UP) return from - side * UP;
  // Turning is worth it only once the other side leads straight there.
  if (Math.abs(a) > DOWN) return from - side * DOWN;
  if (own < 0 && Math.abs(a) < UP + 2 * deg) return from - side * UP;
  return bearing;
}

const near = (g: Gate, s: { x: number; z: number }) => Math.hypot(g.x - s.x, g.z - s.z) < g.r;

// --- Trackers ---------------------------------------------------------------

/** On the beach: neutral, power, brake, and then follow a wind that swings. */
function handling(): Tracker {
  const NEED = [1.5, 3, 1.2, 14];
  let step = 0, held = 0, good = 0, total = 0;
  const says = ['Now bring it down and pull in your back hand (W) until it fills.', 'That’s power. Now let out (S) until it flutters.', 'And that’s your brake. Now the wind swings: keep the wing full.'];
  return {
    rate: share(() => good, () => total, 0.6, 0.8),
    update(run, _c, dt) {
      const w = run.wing.s, full = pullsWell(run.wing);
      let ok = false, hint = '', want: Want | undefined, say: string | undefined;
      if (step === 0) { ok = w.up > 0.95; want = { lift: true }; hint = 'Hold the wing overhead (E). Up there it flies like a flag.'; }
      else if (step === 1) { ok = full; hint = w.up > 0.2 ? 'Let the wing come down in front of you.' : w.stall > 0.35 ? 'Too far in: it’s stalled. Let out a little (S).' : full ? 'Feel that pull. Hold it there.' : 'Pull in your back hand (W) until the flutter stops.'; }
      else if (step === 2) { ok = w.up < 0.2 && w.flutter > 0.75; want = { sheet: ok ? 0 : -1 }; hint = 'Let out your back hand (S) until the wing flutters.'; }
      else {
        run.wind.veer = 38 * deg * Math.sin(total * 0.45) * Math.min(1, total / 3);
        total += dt; if (full) good += dt;
        ok = full;
        hint = w.up > 0.2 ? 'Bring the wing down again.' : w.flutter > 0.35 ? 'Fluttering. Pull in (W).' : w.stall > 0.35 ? 'Stalled. Let out (S).' : 'Full and quiet. Keep it there.';
      }
      // Steps held too short start over, but the last one just takes longer.
      held = ok ? held + dt : step < 3 ? 0 : held;
      if (held >= NEED[step]) { say = says[step]; step++; held = 0; }
      const done = step > 3;
      return { progress: Math.min(1, (step + (done ? 0 : held / NEED[step])) / 4), label: done ? 'Wing under control' : ['Neutral', 'Power', 'Brake', `Follow the wind: ${held.toFixed(0)} of ${NEED[3]} s`][step], done, want, hint, say, failed: run.time > 120 ? 'drifted' : undefined };
    },
  };
}

/** Trim hint for the course you are on. Null when the wing pulls well. */
function trimHint(run: WingRun): string | null {
  const w = run.wing.s;
  if (w.up > 0.2) return null;
  if (w.lean > HOLD * 0.88) return 'Too much pull to hold. Let out (S).';
  return w.flutter > 0.35 ? 'The wing flutters. Pull in (W).' : w.stall > 0.35 ? 'The wing is stalled. Let out (S).' : null;
}

/** Ride past buoys in order. `legs` says something about each stretch. */
function buoys(gates: Gate[], o: { kneel?: boolean; legs?: string[]; limit: number; steer?: (run: WingRun, g: Gate) => number; turns?: boolean }): Tracker {
  let g = 0, good = 0, total = 0, up = false;
  return {
    rate: share(() => good, () => total, 0.6, 0.8),
    update(run, c, dt) {
      const { s } = run.sim;
      let say: string | undefined = run.time < dt * 1.5 ? o.legs?.[0] : undefined;
      if (g < gates.length && near(gates[g], s)) { g++; say = g < gates.length ? o.legs?.[g] ?? 'Good. Look to the next buoy.' : undefined; }
      const to = gates[Math.min(g, gates.length - 1)];
      const heading = o.steer ? o.steer(run, to) : Math.atan2(to.z - s.z, to.x - s.x);
      if (run.wing.s.up < 0.2) { total += dt; if (pullsWell(run.wing)) good += dt; }
      up = o.turns ? wingFor(run, heading, c.lift) : false;
      const through = o.turns && wrap(run.wind.origin - heading) * run.wing.s.side < 0;
      const off = wrap(heading - s.heading);
      const hint = up ? (through ? `Turn ${arrow(off)} with the wing overhead (E).` : 'Bring the wing down.')
        : trimHint(run) ?? (Math.abs(off) > 0.25 ? `Steer ${arrow(off)}.` : Math.abs(windAngle(run.sim, run.wind)) < 38 * deg ? 'Too close to the wind. Turn away from it.' : 'The wing pulls well. Look at the buoy.');
      return { progress: g / gates.length, label: `${g} of ${gates.length} buoys`, done: g >= gates.length, gate: g, heading, hint, say, kneel: o.kneel, want: o.turns ? { lift: up } : undefined, failed: run.time > o.limit ? 'drifted' : undefined };
    },
  };
}

/** From the knees to standing: speed and a steady pull first, then front foot, back foot. */
function standing(): Tracker {
  const FAST = 1.9;
  let phase: 'kneel' | 'front' | 'up' = 'kneel', t = 0, up = 0, misses = 0, was = 0;
  return {
    rate: byMisses(() => misses, 1),
    update(run, c, dt) {
      const { sim } = run, w = run.wing.s, ready = pullsWell(run.wing) && sim.s.speed > FAST;
      const front = c.foot > 0.5 && was <= 0.5, back = c.foot < -0.5 && was >= -0.5;
      was = c.foot;
      t += dt;
      let say: string | undefined;
      const wobble = (text: string) => { phase = 'kneel'; misses++; say = text; t = 0; };
      if (phase === 'kneel') {
        if (front && ready) { phase = 'front'; t = 0; }
        else if (front) wobble(sim.s.speed <= FAST ? 'Too slow, so the board wobbles. Get more speed first.' : w.stall > 0.35 ? 'A stalled wing pulls you over. Let out a little first.' : 'No pull to hold on to. Fill the wing first.');
        else if (back) wobble('Front foot first. The back foot lifts the nose.');
      } else if (phase === 'front') {
        if (back) { phase = 'up'; t = 0; say = 'You’re up. Knees bent, eyes ahead.'; } else if (t > 1.8) wobble('Back on your knees. Bring the back foot right after the front one.');
      } else {
        // A wing that lets go leaves nothing to stand against.
        up += pullsWell(run.wing) ? dt : 0;
        if (w.flutter > 0.8 && t > 3 && sim.s.speed < 1.2) { up = 0; wobble('No speed and no pull. Kneel and start again.'); }
      }
      const hint = phase === 'front' ? 'Now the back foot (A).' : phase === 'up' ? trimHint(run) ?? 'Stand low and let the wing pull you along.' : trimHint(run) ?? (ready ? 'Steady pull and speed. Front foot up (D).' : 'Good pull. Let the speed build.');
      return {
        progress: phase === 'up' ? 0.4 + (up / 10) * 0.6 : phase === 'front' ? 0.3 : ready ? 0.2 : 0, label: phase === 'up' ? `Standing: ${up.toFixed(0)} of 10 s` : 'On your knees', done: up >= 10,
        heading: run.wind.origin - 95 * deg, kneel: phase !== 'up', hint, say, want: phase === 'kneel' ? (ready ? { foot: 1 } : undefined) : phase === 'front' ? { foot: -1 } : undefined,
        failed: run.time > 120 ? 'drifted' : undefined,
      };
    },
  };
}

const LEVEL: [number, number] = [-0.56, -0.24];
/** Which foot brings the foil into the band. */
function footFor(sim: FoilSim, band: [number, number]): number {
  const e = sim.s.depth + sim.s.vy * 0.35;
  return e > band[1] - 0.04 ? 1 : e < band[0] + 0.05 ? -1 : 0;
}

/** Off the water for the first time, then level. */
function firstFlight(): Tracker {
  let level = 0, touches = 0, up = false;
  return {
    rate: byMisses(() => touches, 1),
    update(run, _c, dt) {
      const { sim } = run, s = sim.s, fast = s.speed > sim.stall * 1.2, air = flying(sim);
      let say: string | undefined;
      if (air && !up) say = 'You’re flying. Ease onto the front foot (D) before you get too high.';
      if (!air && up && s.wet) { touches++; say = 'Touched down. Build speed and try again.'; }
      if (air) up = true; else if (s.wet) up = false;
      const inside = s.depth > LEVEL[0] && s.depth < LEVEL[1];
      if (inside) level += dt;
      const foot = up || fast ? footFor(sim, LEVEL) : 0;
      return {
        progress: level / 15, label: up ? `Level: ${level.toFixed(0)} of 15 s` : fast ? 'Fast enough to fly' : 'Building speed', done: level >= 15, band: LEVEL, heading: run.wind.origin - 95 * deg, say,
        want: { foot }, failed: run.time > 150 ? 'drifted' : undefined,
        hint: up ? (foot > 0 ? 'Front foot (D): stop rising.' : foot < 0 ? 'Back foot (A): a little higher.' : trimHint(run) ?? 'Level. Small moves only.') : trimHint(run) ?? (fast ? 'Now the back foot (A). Let the board lift off.' : 'Stay flat and let the speed build.'),
      };
    },
  };
}

const PULL: [number, number] = [0.15, 0.46];
/** Same course, changing wind: the back hand keeps the pull even. */
function rideGusts(): Tracker {
  const TIME = 25;
  let good = 0, total = 0, held = 0, last = 0, told = false;
  return {
    rate: share(() => good, () => total, 0.7, 0.85),
    update(run, _c, dt) {
      const { sim, wind } = run, s = sim.s, w = run.wing.s, k = wind.gust(s.x, s.z, s.t);
      let say: string | undefined;
      if (k > GUST && last <= GUST) { say = told ? 'Gust. Let out (S).' : 'Here’s a gust. Let out (S) until the pull is back in the band.'; told = true; }
      last = k;
      const p = w.up < 0.2 ? w.share : 0, inside = p > PULL[0] && p < PULL[1];
      total += dt; if (inside) good += dt;
      // Out of the band the time runs back, so setting the wing once and waiting gets you nowhere.
      held = Math.max(0, held + (inside && flying(sim) ? dt : -0.7 * dt));
      const foot = footFor(sim, LEVEL);
      return {
        progress: held / TIME, label: `${held.toFixed(0)} of ${TIME} s of even pull`, done: held >= TIME, band: LEVEL, pull: PULL, heading: wind.origin - 85 * deg, say, want: { foot }, failed: run.time > 120 ? 'drifted' : undefined,
        hint: p > PULL[1] ? 'Too much pull. Let out (S).' : p < PULL[0] ? (w.stall > 0.35 ? 'Stalled. Let out (S).' : 'Little pull. Pull in (W).') : foot > 0 ? 'Front foot (D): a little lower.' : foot < 0 ? 'Back foot (A): a little higher.' : 'Steady pull. Watch the water for the next gust.',
      };
    },
  };
}

/** Where a turn starts and ends, degrees from the wind, and the speed it takes, as a multiple of stall speed. */
export const TURNS = { tack: { angle: 56, speed: 1.75 }, jibe: { angle: 105, speed: 2 } } as const;
/** Turn through the wind and stay on the foil, a number of times. */
export function turns(kind: keyof typeof TURNS, count: number): Tracker {
  const T = TURNS[kind], tack = kind === 'tack';
  let phase: 'speed' | 'turn' | 'out' = 'speed', n = 0, misses = 0, ready = 0, t = 0, touch = 0, goal = 0, side = 1, early = false, wasUp = false, entry = 0, high = 0;
  return {
    rate: byMisses(() => misses),
    update(run, c, dt) {
      const { sim, wind } = run, s = sim.s, w = run.wing.s, from = wind.origin, now = windAngle(sim, wind);
      let say: string | undefined, lift = false;
      t += dt;
      if (phase === 'speed') {
        side = w.side;
        goal = from - side * T.angle * deg;
        lift = wingFor(run, goal, c.lift);
        const set = flying(sim) && !lift && s.speed > sim.stall * T.speed && Math.abs(wrap(goal - s.heading)) < 0.22;
        ready = set ? ready + dt : 0;
        if (ready > 1) {
          phase = 'turn'; t = 0; early = wasUp = false; touch = s.touchdowns; entry = s.speed / sim.stall; high = 0; side = -side;
          goal = from - side * T.angle * deg;
          say = `Now. Wing overhead (E) and turn ${arrow(wrap(goal - s.heading))}.`;
        }
      } else {
        lift = wingFor(run, goal, c.lift);
        if (w.up > 0.5) high += dt;
        // Down again while the wind is still on the old side.
        if (wasUp && !c.lift && w.side !== side) early = true;
        wasUp = c.lift;
        if (phase === 'turn' && w.side === side && !c.lift && now * side > 25 * deg) { phase = 'out'; t = 0; say = 'The wing is on its new side. Straighten up and ride out.'; }
        const down = s.touchdowns > touch;
        if (down || (phase === 'turn' && t > 14)) {
          misses++; phase = 'speed'; ready = 0;
          say = early ? 'The wing came down too early and the wind caught it from behind. Wait until you’re through.'
            : high < 0.3 ? 'The wing has to go overhead before you turn through the wind.'
            : entry < T.speed * 0.95 ? 'Not enough speed to carry you round. Build more first.' : high > 4 ? 'The wing was up so long that the speed ran out. Bring it down as soon as you’re through.' : 'Lost the speed in the turn. Keep turning, all the way round.';
        } else if (phase === 'out' && t > 2.5 && flying(sim)) { n++; phase = 'speed'; ready = 0; say = n < count ? (n === 1 ? `Dry ${kind}. Now back the other way.` : 'Another one. Build speed again.') : undefined; }
      }
      const turnTo = arrow(wrap(goal - s.heading)), slow = s.speed < sim.stall * T.speed;
      const hint = phase === 'speed' ? (lift ? 'Swing the wing over (E) to the side away from the wind.' : !flying(sim) ? 'Build speed until the board lifts off.' : slow ? 'Build speed. It has to carry you through the turn.' : 'Hold this course.')
        : phase === 'out' ? 'Ride out and let the speed come back.'
        : lift ? (w.up < 0.5 ? `Wing up (E), and turn ${turnTo}.` : tack ? 'Keep turning, through the wind.' : 'Keep turning. The wing has no pull now.') : 'Now bring the wing down.';
      return { progress: (n + (phase === 'out' ? 0.6 : phase === 'turn' ? 0.3 : 0)) / count, label: `${n} of ${count} ${kind}s`, done: n >= count, heading: goal, want: { lift }, hint, say, failed: run.time > 240 && count < Infinity ? 'drifted' : undefined };
    },
  };
}

/** The whole ride: lift off, tack up and jibe down in gusts, with nothing automatic. One hint at a time, the most urgent first. */
function fullRide(gates: Gate[], limit: number): Tracker {
  let g = 0, up = false, flown = false, touches = 0, last = 0, warned = false, slow = true, sent = false;
  return {
    rate: byMisses(() => touches),
    update(run, c) {
      const { sim, wind } = run, s = sim.s, w = run.wing.s, air = flying(sim), fast = s.speed > sim.stall * 1.2;
      let say: string | undefined;
      if (air && !up) { up = true; if (!flown) say = 'You’re flying. Stay across the wind and let the speed build.'; flown = true; }
      else if (up && s.wet) { up = false; touches++; say = 'Touched down. Fill the wing, build speed and lift off again.'; }
      // Crawling along on the board gets you nowhere, so buoys count from the first lift-off.
      if (flown && g < gates.length && near(gates[g], s)) { g++; say = g === 1 ? 'Top buoy. Now down the wind, from side to side.' : g < gates.length ? 'Good. Jibe, and on to the next buoy.' : undefined; }
      // Across the wind to get going, and no other course until there is plenty of speed: every change of course is a new trim.
      if (s.speed < sim.stall * 0.9) slow = true; else if (slow && up && s.speed > sim.stall * 2) { slow = false; if (!sent) { sent = true; say = 'Plenty of speed. Now zigzag up to the buoy.'; } }
      const course = sailTo(run, gates[Math.min(g, gates.length - 1)], 56), swap = wrap(wind.origin - course) * w.side < 0;
      const turning = c.lift || w.up > 0.1 || (swap && !slow);
      const heading = slow && !turning ? wind.origin - w.side * 90 * deg : course;
      const lift = wingFor(run, heading, c.lift), off = wrap(heading - s.heading), k = wind.gust(s.x, s.z, s.t);
      if (k > GUST && last <= GUST && !warned && !lift && up) { warned = true; say = 'Here’s a gust. Let out (S) if the pull gets heavy.'; }
      last = k;
      // In a turn and in a heavy gust the hands come first. Height costs speed, so don't ask for it without.
      const heavy = w.up < 0.2 && w.lean > HOLD * 0.88, height = footFor(sim, LEVEL), foot = lift || heavy || (height < 0 && !fast) ? 0 : height;
      const hint = lift ? `Wing overhead (E), and turn ${arrow(off)}.`
        : w.up > 0.2 ? 'Bring the wing down.'
        : heavy ? 'Too much pull to hold. Let out (S).'
        : foot > 0 ? 'Front foot (D): a little lower.'
        : foot < 0 ? (up ? 'Back foot (A): a little higher.' : 'Fast enough. Back foot (A) to lift off.')
        : trimHint(run) ?? (Math.abs(off) > 0.25 ? `Steer ${arrow(off)}.` : !slow ? 'Flying well. Watch for the next gust.' : up ? 'Stay across the wind until you have more speed.' : 'Good pull. Let the speed build.');
      return {
        progress: g / gates.length, label: `${g} of ${gates.length} buoys${touches ? `, ${touches} touchdown${touches > 1 ? 's' : ''}` : ''}`, done: g >= gates.length,
        gate: g, heading, band: LEVEL, hint, say, want: { lift, foot }, failed: run.time > limit ? 'drifted' : undefined,
      };
    },
  };
}

/**
 * Seconds in the air that count as a long jump. Light riders on big foils go slower and get much less out of the
 * spring, with a clear step at about 185 kg per metre of foil size. Measured over all foils from 45 to 120 kg.
 */
const longJump = (foil: Foil, mass: number) => Math.round(10 * Math.min(0.8, Math.max(0.6, 0.8 - (185 - mass / Math.sqrt(foil.area)) * 0.02))) / 10;
/** Depth to dive to before a long jump, and before a small one. Heavy riders on small foils go so fast that they need less. */
const DEEP = -0.62, shallow = (foil: Foil, mass: number) => Math.min(-0.38, -0.48 + Math.max(0, mass / Math.sqrt(foil.area) - 300) * 0.0015);
/** The way down before the foil meets the water, radians, guessed from the height. */
const noseGoal = -0.06;
/** Jump and land on the foil. It counts after `air` seconds clear of the water. `fast` is the run-up, as a multiple of stall speed, and `LOADED` how deep to dive first. */
function jumps(count: number, air: number, fast: number, LOADED: number, umbrella: boolean): Tracker {
  let phase: 'speed' | 'load' | 'spring' | 'air' | 'land' = 'speed', n = 0, misses = 0, ready = 0, t = 0, seen = 0, touch = 0, best = 0, covered = true;
  return {
    rate: byMisses(() => misses),
    update(run, _c, dt) {
      const { sim, wind } = run, s = sim.s, FAST = sim.stall * fast;
      const next = (p: typeof phase) => { phase = p; t = 0; };
      let say: string | undefined, want: Want = {}, hint = '';
      t += dt;
      if (s.air && phase !== 'air') { next('air'); seen = s.jumps; }
      if (phase === 'speed') {
        const foot = footFor(sim, [-0.55, -0.24]);
        want = { foot };
        ready = flying(sim) && s.speed > FAST ? ready + dt : 0;
        hint = !flying(sim) ? 'Build speed until the board lifts off.' : 'More speed. It all turns into height.';
        if (ready > 0.8) next('load');
      } else if (phase === 'load') {
        want = { foot: 1 }; hint = 'Front foot (D): push the foil down deep.';
        if (s.depth < LOADED) next('spring');
        else if (t > 5) next('speed');
      } else if (phase === 'spring') {
        want = { foot: -1, press: true }; hint = 'Spring! Back foot (A) and press (Space) together.';
        // Never left the water: come round for another go.
        if (t > 1.6) { say = 'Not off the water. Go deep first, then back foot and press at the same moment.'; ready = 0; next('speed'); }
      } else if (phase === 'air') {
        want = { lift: umbrella, foot: s.pitch + s.pitchRate * 0.28 > noseGoal + 0.06 ? 1 : s.pitch < noseGoal - 0.3 ? -1 : 0 };
        hint = want.foot === 1 ? `Front foot (D): level the board.${umbrella ? ' Wing overhead (E).' : ''}` : umbrella ? 'Keep the wing overhead (E).' : 'Level. Knees soft for the landing.';
        if (!s.air) { touch = s.touchdowns; covered = !umbrella || run.wing.s.up > 0.5; next('land'); }
      } else {
        const { time } = s.landing!;
        // The wing is still overhead when the foil touches, then it comes down.
        want = { foot: footFor(sim, [-0.55, -0.24]) }; hint = 'Bend your knees and fly on.';
        if (s.touchdowns > touch) { misses++; ready = 0; say = 'The board slapped down. Meet the water with the board level.'; next('speed'); }
        else if (t > 1.3) {
          best = Math.max(best, time);
          if (!covered) { misses++; say = 'Landed, but without the wing. Hold it overhead (E) until the foil is back in the water.'; }
          else if (time >= air) { n++; say = n < count ? `${time.toFixed(1)} seconds, and still flying. Again.` : undefined; }
          else { misses++; say = `${time.toFixed(1)} seconds. ${umbrella ? 'Hold the wing overhead (E) as soon as you leave the water.' : 'Go in faster and deeper.'}`; }
          ready = 0; next('speed');
        }
      }
      return { progress: n / count, label: `${n} of ${count} jumps${umbrella ? ` over ${air.toFixed(1)} s` : ''}${best ? `, best ${best.toFixed(1)} s` : ''}`, done: n >= count, heading: wind.origin - 78 * deg, want, hint, say, band: phase === 'load' ? [-0.75, LOADED] : undefined, failed: run.time > 200 || (seen > 0 && n === 0 && misses > 12) ? 'drifted' : undefined };
    },
  };
}

// --- Lessons ----------------------------------------------------------------

const ONE = ['1600'], EASY = ['1600', '1200', '2000'], ALL = ['1600', '1200', '900', '2000'];
/** A 2000 is too slow to get high enough. */
const SPRINGY = ['1600', '1200', '900'];
/** Start by pointing across the wind; the angles below are from the wind. */
const leg = (from: Gate, angle: number, length: number, r: number): Gate => ({ x: from.x + Math.cos(WIND_FROM - angle * deg) * length, z: from.z + Math.sin(WIND_FROM - angle * deg) * length, r });
const START: Gate = { x: 0, z: 0, r: 0 };
const TAXI: Gate[] = [];
for (const [a, l] of [[95, 22], [78, 22], [112, 24]]) TAXI.push(leg(TAXI[TAXI.length - 1] ?? START, a, l, 4.5));
const POINTS: Gate[] = [];
for (const [a, l] of [[92, 60], [57, 85], [130, 85]]) POINTS.push(leg(POINTS[POINTS.length - 1] ?? START, a, l, 9));
/** One buoy straight upwind and one straight back down. */
const LAPS: Gate[] = [{ x: 55, z: 95, r: 11 }, { x: 55, z: 0, r: 11 }];
/** One buoy upwind, then a slalom back down that takes a jibe at every buoy. */
const RIDE: Gate[] = [{ x: 55, z: 100, r: 11 }, { x: 110, z: 65, r: 11 }, { x: 55, z: 30, r: 11 }, { x: 110, z: -5, r: 11 }];

export const LESSONS: WingLesson[] = [
  {
    id: 'hold', title: 'Hold the wing', land: true, goal: 'Find neutral, power and brake on the beach',
    steps: ['Hold the wing overhead (E): it flies like a flag and doesn’t pull.', 'Bring it down and pull in your back hand (W) until the canopy fills.', 'Let out (S) and it flutters. That’s your brake.'],
    briefing: [
      'Stand with your back to the wind. Your front hand holds the wing near its leading edge and points it. Your back hand is the throttle.',
      'Pull in too little and the canopy flutters. Pull in too far and it stalls: it still tugs at you, but it stops pulling you forwards. In between it goes full and quiet.',
      'The dial shows you from above. The white arrow is the wind you feel, and the green wedge is where the wing pulls best.',
      'For real: practise on an open beach with nobody downwind, and put the leash on before you pump the wing up fully or let go of it.',
    ],
    tip: 'If anything goes wrong, open the back hand. The wing stops pulling.',
    keys: ['sheet', 'lift'], foils: ONE, timeScale: 1, view: 'chase', gear: { knots: 13, area: 5 },
    stars: ['Wing full 60% of the last step', 'Wing full 80% of the last step'],
    setup: setup({ knots: 13, area: 5, course: 90, afloat: true }), tracker: handling,
  },
  {
    id: 'knees', title: 'Off on your knees', goal: 'Ride past 3 buoys on your knees', gates: TAXI, kneels: true,
    steps: ['Pull in (W) until the wing fills, and the board starts to move.', 'Steer (← or →) towards each buoy.', 'New course, new wind angle: adjust your back hand every time.'],
    briefing: [
      'Everyone starts on their knees. The board is steady, and you only have the wing and the direction to think about.',
      'On the water you steer by moving the wing: towards the nose to turn away from the wind, towards the tail to turn up into it. Here the arrow keys do that for you.',
      'For real: 10 to 15 knots of steady wind, flat water, a big board, helmet and impact vest. Check that the wind won’t carry you away from land.',
    ],
    tip: 'Look where you’re going, not at the wing.',
    keys: ['sheet', 'lean'], foils: ONE, timeScale: 1, view: 'chase', gear: { knots: 14, area: 5 },
    stars: ['Wing full 60% of the time', 'Wing full 80% of the time'],
    setup: setup({ knots: 14, area: 5, course: 95, afloat: true, options: { depthRange: [ON_WATER, ON_WATER] } }), tracker: () => buoys(TAXI, { kneel: true, limit: 120 }),
  },
  {
    id: 'stand', title: 'Stand up', goal: 'Get to your feet and ride for 10 seconds', kneels: true,
    steps: ['Get speed and a steady pull first.', 'Front foot up (D), then the back foot straight after (A).', 'Keep the wing full. It’s what you stand against.'],
    briefing: [
      'A board that moves is steadier than one lying still, and a wing that pulls takes some of your weight. So speed first, then up.',
      'Front foot first, then the back foot. Feet as wide as your shoulders, knees bent. Pull only lightly on the wing: lean back hard and you go over backwards.',
    ],
    tip: 'If it wobbles, push your knees forward and look ahead.',
    keys: ['sheet', 'lean', 'feet'], foils: ONE, timeScale: 1, view: 'chase', gear: { knots: 14, area: 5 },
    stars: ['No more than 1 wobble', 'No wobbles'],
    setup: setup({ knots: 14, area: 5, course: 95, afloat: true, options: { depthRange: [ON_WATER, ON_WATER] } }), tracker: standing,
  },
  {
    id: 'fly', title: 'First flight', goal: 'Lift off and stay level for 15 seconds',
    steps: ['Ride across the wind with the wing full, and let the speed build.', 'Fast enough? Back foot (A), and the board lifts off.', 'Front foot (D) before you get too high. Stay in the band.'],
    briefing: [
      'Below flying speed the foil can’t carry you, and leaning back only makes it drag. Be patient, stay flat and wait for the speed.',
      'Then press gently on the back foot. The board comes free, the drag drops, and you speed up at once. That is when beginners shoot out of the water, so ease onto the front foot early.',
      'Too high and the foil sucks in air and drops you. Touching down is fine: the board floats, so build speed and go again.',
    ],
    tip: 'Fly low at first. Half a mast is plenty.',
    keys: ['sheet', 'feet', 'lean'], foils: EASY, timeScale: 0.85, view: 'side', gear: { knots: 15, area: 5 },
    stars: ['Touch down no more than once', 'No touchdowns after lift-off'],
    setup: setup({ knots: 15, area: 5, course: 95, afloat: true, options: { depthRange: [ON_WATER, -0.02] } }), tracker: firstFlight,
  },
  {
    id: 'gusts', title: 'Ride the gusts', goal: 'Keep an even pull for 25 seconds in gusty wind',
    steps: ['A gust hits: let out (S), so the pull stays the same.', 'The gust passes: pull in again (W).', 'Keep the pull in its band. Your feet keep the height.'],
    briefing: [
      'Wind is never even. In a gust the wing pulls harder and the foil speeds up and climbs. Let out with the back hand, and use the front foot if you rise.',
      'If you hold on, the pull gets stronger than you can lean against, and it takes you with it.',
      'You can see gusts coming: dark, ruffled patches that travel with the wind. Arrows on them show which way they go. The dial shows them too, as pale patches that hit you when they reach the middle.',
    ],
    tip: 'Arms long and loose. Tight arms can’t feel a gust coming.',
    keys: ['sheet', 'feet', 'lean'], foils: EASY, timeScale: 0.9, view: 'chase', gear: { knots: 17, area: 5 },
    stars: ['Pull in the band 70% of the time', 'Pull in the band 85% of the time'],
    setup: setup({ knots: 17, area: 5, gusts: 0.32, course: 85, options: { depthRange: [ON_WATER, -0.12] } }), tracker: rideGusts,
  },
  {
    id: 'courses', title: 'Every direction', goal: 'Sail across, up and down the wind', gates: POINTS,
    steps: ['Across the wind is fastest. Back hand halfway.', 'Upwind: pull in (W) and lean into the wind. Not too close, or it all stops.', 'Downwind: let out (S). The pull goes soft.'],
    briefing: [
      'You can sail almost anywhere except straight into the wind. The shaded sector on the dial is where nothing works: closer than about 45 degrees and the wing just flutters.',
      'Your own speed bends the wind you feel towards the nose. That’s why you pull in more than you’d think, and more still as you speed up.',
      'Going upwind is what gets you home. It’s a balance: too close and you slow down, too low and you gain nothing.',
    ],
    tip: 'Heels down and front arm long to go upwind.',
    keys: ['sheet', 'lean'], foils: ALL, timeScale: 1, view: 'chase', gear: { knots: 16, area: 4.5 },
    stars: ['Wing full 60% of the time', 'Wing full 80% of the time'],
    setup: setup({ knots: 16, area: 4.5, course: 92 }),
    tracker: () => buoys(POINTS, { limit: 150, legs: ['Across the wind to the first buoy.', 'Now upwind. Turn right (→), and pull in as you turn.', 'Now downwind. Turn left (←), and let out as you turn.'] }),
  },
  {
    id: 'tack', title: 'Tack', needs: ['courses'], goal: 'Tack 3 times without touching down',
    steps: ['Speed first. Then hold the wing overhead (E) and turn into the wind.', 'Keep turning until the wind comes from the other side.', 'Now bring the wing down, and ride out.'],
    briefing: [
      'A tack turns you through the wind. For a moment nothing pulls, so your speed has to carry you round.',
      'The wing goes up and forward before you point into the wind. If it stays behind you, it drags your weight back. Bring it down too early and the wind hits it from behind and pushes you off.',
      'Most riders learn the jibe first, because it’s kinder. You can take these two in either order.',
      'Your back hand works by itself here, so you can think about the turn. After the turn the rider changes feet for you. On the water that’s a separate step: ride out with your feet as they are, then switch.',
    ],
    tip: 'Look over your front shoulder at where you’ll end up. The board follows your eyes.',
    keys: ['lift', 'lean'], foils: ALL, timeScale: 0.8, view: 'chase', gear: { knots: 16, area: 4.5 },
    stars: ['No more than 2 failed tacks', 'Every tack on the foil'],
    setup: setup({ knots: 16, area: 4.5, course: 60, auto: true }), tracker: () => turns('tack', 3),
  },
  {
    id: 'jibe', title: 'Jibe', needs: ['courses'], goal: 'Jibe 3 times without touching down',
    steps: ['Come in fast. Hold the wing overhead (E) as you turn away from the wind.', 'Keep an even curve, past straight downwind.', 'Bring the wing down on the new side, and ride out.'],
    briefing: [
      'A jibe turns you with the wind behind you. The wing makes no power on the way round, so you live on the speed you brought.',
      'Too wide a curve and the foil slows down before you’re round. Too tight and a wing tip comes out of the water.',
      'Take all the pull out of the wing and let it hover. If you haul it down in the middle of the turn, the nose follows it.',
      'Never change hands and feet at the same time. Here the rider changes feet for you once you’re on the new course.',
    ],
    tip: 'Come in fast and stay relaxed. A slow jibe is the hard one.',
    keys: ['lift', 'lean'], foils: ALL, timeScale: 0.8, view: 'chase', gear: { knots: 16, area: 5 },
    stars: ['No more than 2 failed jibes', 'Every jibe on the foil'],
    setup: setup({ knots: 16, area: 5, course: 100, auto: true }), tracker: () => turns('jibe', 3),
  },
  {
    id: 'laps', title: 'Up and back', needs: ['tack', 'jibe'], goal: 'Round the upwind buoy and sail back down', gates: LAPS,
    steps: ['The first buoy is straight upwind, so zigzag up to it with tacks.', 'Then zigzag back down with jibes.', 'Your back hand is yours again: pull in going up (W), let out going down (S).'],
    briefing: [
      'Nobody can sail straight at an upwind buoy. Go as close to the wind as you can keep your speed, tack when the arrow swings over, and do it again.',
      'Tack too early and you miss the buoy. Tack too late and you’ve sailed further than you needed.',
      'After each turn the wing comes down half open. Pull in to get going again.',
    ],
    tip: 'Speed first, height second. A slow board slides sideways.',
    keys: ['sheet', 'lift', 'lean'], foils: ALL, timeScale: 0.9, view: 'chase', gear: { knots: 16, area: 4.5 },
    stars: ['Wing full 60% of the time', 'Wing full 80% of the time'],
    setup: setup({ knots: 16, area: 4.5, course: 55 }), tracker: () => buoys(LAPS, { limit: 300, steer: sailTo, turns: true, legs: ['Upwind first. Zigzag up to the buoy.', 'Round it. Now down again.'] }),
  },
  {
    id: 'pop', title: 'Leave the water', goal: 'Land 3 small jumps on the foil',
    steps: ['Ride fast. Push the foil down deep with your front foot (D).', 'Spring: back foot (A) and press (Space) at the same moment.', 'In the air, front foot (D) until the board is level.'],
    briefing: [
      'The deeper the foil, the longer the run-up. Pushing it down also bends your legs, ready for the spring.',
      'The spring lifts the nose. Leave it there and the tail slaps down. Press the front foot too long and the nose digs in. Land with the board about level, or a touch nose down.',
      'For real: helmet, impact vest and deep water. If it goes wrong in the air, let go and fall away from the board.',
    ],
    tip: 'Small and tidy beats high and wild.',
    keys: ['feet', 'space', 'lean'], foils: ALL, timeScale: 0.6, view: 'side', gear: { knots: 16, area: 4 },
    stars: ['No more than 2 failed jumps', 'Every jump landed'],
    setup: setup({ knots: 16, area: 4, course: 78, auto: true, options: { jumps: true, depthRange: [-0.56, -0.2] } }), tracker: (foil, mass) => jumps(3, 0.3, 2.1, shallow(foil, mass), false),
  },
  {
    id: 'air', title: 'Hang in the air', goal: 'Land 3 long jumps under the wing',
    steps: ['Same jump, more wind: deep with the front foot (D), then back foot (A) and press (Space).', 'Off the water, hold the wing overhead (E). It carries you like an umbrella.', 'Level the board (D), and keep the wing up until the foil is back in.'],
    briefing: [
      'Your legs get you off the water. The wing keeps you there. Overhead it takes about half your weight, so you hang longer and come down softer.',
      'Bring it down in the air and you drop. From this height that’s a hard landing.',
      'Riders wait for about 20 knots before they try this for real.',
    ],
    tip: 'Pull yourself up under the wing and make yourself small.',
    keys: ['feet', 'space', 'lift', 'lean'], foils: SPRINGY, timeScale: 0.6, view: 'side', gear: { knots: 21, area: 3.8 },
    stars: ['No more than 2 failed jumps', 'Every jump landed'],
    setup: setup({ knots: 21, area: 3.8, course: 78, auto: true, options: { jumps: true, depthRange: [-0.75, -0.2] } }), tracker: (foil, mass) => jumps(3, longJump(foil, mass), 2.5, DEEP, true),
  },
  {
    id: 'together', title: 'All together', needs: ['laps'], goal: 'Lift off, tack up and jibe back down in gusty wind', gates: RIDE,
    steps: ['Ride across the wind with the wing full (W). Fast enough? Back foot (A) to lift off.', 'Zigzag up to the first buoy with tacks, then jibe from buoy to buoy on the way down.', 'In every gust: let out (S), and front foot (D) if you rise.'],
    briefing: [
      'This is a real ride. You have the wing, the back hand, the feet and the course, and nothing works by itself.',
      'Do one thing at a time. In a turn, think only of the wing overhead and the way round. After it, fill the wing first, then look at your height, then at the buoy.',
      'Turn when you have speed, not in a lull. The dial shows the next gust coming, so you can choose your moment.',
      'Touching down doesn’t end the ride. Fill the wing, build speed and lift off again.',
    ],
    tip: 'Wing first, then height, then the buoy.',
    keys: ['sheet', 'lift', 'lean', 'feet'], foils: ALL, timeScale: 0.9, view: 'chase', gear: { knots: 16, area: 4.5 },
    stars: ['Touch down no more than 2 times', 'No touchdowns after lift-off'],
    setup: setup({ knots: 16, area: 4.5, gusts: 0.22, course: 80, afloat: true, options: { depthRange: [ON_WATER, -0.12] } }), tracker: () => fullRide(RIDE, 300),
  },
];

/** Lessons open when the ones they build on are passed: the one before, unless a lesson says otherwise. */
export function unlocked(lesson: WingLesson, passed: (l: WingLesson) => boolean): boolean {
  const i = LESSONS.indexOf(lesson);
  if (lesson.needs) return lesson.needs.every((id) => passed(LESSONS.find((l) => l.id === id)!));
  return i <= 0 || passed(LESSONS[i - 1]);
}

/** Next foil to unlock after passing on this one: 1600 → 1200 → 900. */
export function nextFoil(lesson: WingLesson, id: string): string | null {
  const order = ['1600', '1200', '900'].filter((f) => lesson.foils.includes(f));
  return id === '2000' ? null : order[order.indexOf(id) + 1] ?? null;
}
