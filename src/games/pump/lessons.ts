import { FOILS, cruiseRatio, stallSpeed, type Foil } from '../../sim/foils.ts';
import { FoilSim, type FallCause, type SimOptions, type StartState } from '../../sim/sim.ts';
import { WaveField, phaseSpeed, type Patch, type WaveSpec } from '../../sim/waves.ts';
import { drift, readBumps, type Bump } from './bumps.ts';
import { LIGHT_TIME, LINKED, PRESS_TIME, type Rhythm, type Verdict } from './rhythm.ts';

/** Nothing in this course jumps. */
export type LessonFall = Exclude<FallCause, 'nose-dive' | 'hard-landing'> | 'missed-timing' | 'lost-wave';

export interface Course { gates: { x: number; z: number; r: number }[]; dock?: boolean }

export interface TrackerView {
  /** 0…1 for the progress bar. */
  progress: number;
  /** Short status such as "3 of 5 pumps". */
  label: string;
  done: boolean;
  failed?: LessonFall;
  /** Heading the rider should aim for, radians, when the lesson steers. */
  heading?: number;
  /** Height band to stay in, wing depth in metres. */
  band?: [number, number];
  /** Speed the tow rope should hold, as a multiple of stall speed. 0 lets go. */
  tow?: number;
  gate?: number;
  /** Foot to use now: 1 front, -1 back. */
  want?: number;
  /** The band along the route, so what is coming can be drawn. */
  path?: (x: number) => [number, number];
  /** The band is measured from calm water, not from the bumps. */
  level?: boolean;
  /** Place on the wave: 0 on the crest, 0.5 in the trough ahead, and how fast that changes. */
  wave?: { p: number; rate: number; zone: [number, number]; caught: boolean };
  /** The bump to be on: metres sideways to its middle and seconds until its best. Ride it, leave for it, or cross flat water to it. */
  bump?: { dz: number; dt: number; state: 'ride' | 'leave' | 'cross' };
  /** No map of the bumps, or no steering arrow: the player reads the water. */
  hideMap?: boolean;
  hideArrow?: boolean;
  /** Free ride: a larger map, with what to say above it and the wave to catch in metres ahead of you and to your right. */
  chart?: { word: string; tone: 'light' | 'press' | 'go'; target?: { ahead: number; side: number }; /** Your own way is up, not the waves' way. */ turn?: boolean };
  /** A wave is carrying you right now. Set only where the game shows it on the water. */
  zone?: boolean;
  /** The place on the water where the next wave is best to catch. */
  meet?: { x: number; z: number };
  /** Ring and tones are off: the player keeps the beat alone. */
  hideCues?: boolean;
  /** Coach line that stays up in place of the lesson's tip. */
  hint?: string;
  /** Pumping isn't part of this step, so the press button is dimmed and shows no ring. */
  noPump?: boolean;
  /** While true the rider can't fall. */
  safe?: boolean;
  /** One-off coach line. */
  say?: string;
}

export interface Tracker { update(sim: FoilSim, rhythm: Rhythm, dt: number): TrackerView }

export interface Lesson {
  id: string;
  title: string;
  skill: string;
  goal: string;
  /** What to do, in two or three short lines. Always visible in the menu. */
  steps: string[];
  /** The longer explanation, folded away under the steps. */
  briefing: string[];
  tip: string;
  keys: ('space' | 'feet' | 'lean')[];
  foils: string[];
  timeScale: number;
  cues: 'full' | 'fade' | 'light' | 'off';
  view: 'side' | 'chase';
  continuous?: boolean;
  /** Early lessons: slow down, widen the target and demonstrate when the player struggles. */
  coached?: boolean;
  /** Pause between pumps, seconds. */
  gap?: number;
  /** Tow rope that holds at least this multiple of stall speed, so a mistake never ends the run. */
  tow?: number;
  dockStart?: boolean;
  /** Side view: how far ahead of the rider to look, metres. */
  ahead?: number;
  /** Draw what each foot does. */
  footGuide?: boolean;
  showLift?: boolean;
  course?: Course;
  /** What the second and third stars ask for. */
  stars: [string, string];
  rate(sim: FoilSim, rhythm: Rhythm): 1 | 2 | 3;
  setup(foil: Foil, mass: number): { options: Partial<SimOptions>; start: StartState };
  tracker(foil: Foil, mass: number): Tracker;
}

const FLAT = ['1600', '1200', '900', '2000'];
const SWELL = ['1600', '1200', '900', '600', '2000'];
/** Pumping back out is flat-water work between waves, which a 600 can't sustain. */
const SURF = ['1600', '1200', '900', '2000'];
/** What to do about each kind of mistake. */
export const ADVICE: Record<Verdict, string> = {
  good: 'On time',
  early: 'A little early. Wait until the ring has closed.',
  late: 'A little late. Press just as the ring closes.',
  short: 'Let go too soon. Hold until the line is all the way round.',
  long: 'Held too long. Let go as soon as the line is all the way round.',
  missed: 'Missed that one. The next is on its way.',
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const kmh = (v: number) => (v * 3.6).toFixed(0);

const byTiming = (two: number, three: number) => (_: FoilSim, r: Rhythm): 1 | 2 | 3 =>
  r.accuracy >= three ? 3 : r.accuracy >= two ? 2 : 1;
const timingStars: [string, string] = ['60% of pumps on time', '85% of pumps on time'];

const flat = (k: number, o: Partial<SimOptions> = {}) => (foil: Foil, mass: number) => ({
  options: o, start: { speed: stallSpeed(foil, mass) * k, depth: -0.3 } as StartState,
});

/** Deep-water swell that travels at a speed this foil can match, as you would choose on the day. */
export function periodFor(foil: Foil, mass: number, factor: number, depth = 50): number {
  const target = stallSpeed(foil, mass) * factor;
  let lo = 0.8, hi = 14;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (phaseSpeed(m, depth) < target) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}
export const swell = (period: number, steep: number, dir = 0, phase = 0, depth = 50): WaveSpec => ({
  period, dir, phase, height: phaseSpeed(period, depth) * period * steep,
});

/** Short steep waves from several directions. */
const CHOP: WaveSpec[] = [swell(1.5, 0.052, 2.6, 0), swell(1.9, 0.045, -2.3, 2), swell(1.2, 0.035, 1.2, 4)];
/** Wing depth for calm water and for a patch. */
const HIGH = -0.22, LOW = -0.44;
/** Three patches, each a bit longer and rougher. Spaced by time, so faster foils get longer ones. */
function roughPatches(foil: Foil, mass: number): Patch[] {
  const k = stallSpeed(foil, mass) / 2.85, soft = foil.area < 0.1 ? 0.55 : foil.area < 0.14 ? 0.68 : 1;
  return [[24, 40, 0.95], [66, 86, 1.1], [112, 136, 1.2]].map(([from, to, strength]) => ({ from: from * k, to: to * k, strength: strength * soft }));
}
/** Ride high in calm water, low through each patch, and keep one beat all the way. */
function roughRun(patches: Patch[]): Tracker & { ratio: () => number } {
  const HALF = 0.16, end = patches[patches.length - 1].to + 12;
  const path = (x: number): [number, number] => {
    let low = 0;
    for (const p of patches) low = Math.max(low, Math.min(1, Math.max(0, (x - p.from + 7) / 5)) * Math.min(1, Math.max(0, (p.to + 4 - x) / 5)));
    const c = HIGH + (LOW - HIGH) * low * low * (3 - 2 * low);
    return [c - HALF, c + HALF];
  };
  const ask = askFoot();
  // Time on the path and in total: in calm water, and in the patches.
  const on = [0, 0], total = [0.01, 0.01];
  let inside = -1, n = 0, lastPress = -9, steady = 0, count = 0, gaps: number[] = [];
  return {
    ratio: () => Math.min(on[0] / total[0], on[1] / total[1], steady / Math.max(1, count)),
    update(sim, _r, dt) {
      const { s } = sim, band = path(s.x);
      const now = patches.findIndex((p) => s.x > p.from && s.x < p.to), i = now < 0 ? 0 : 1;
      total[i] += dt;
      if (s.y > band[0] && s.y < band[1]) on[i] += dt;
      let say: string | undefined;
      // In a patch only the evenness of the beat counts, not where the hidden beats are.
      if (s.tPress !== lastPress) {
        if (now >= 0 && lastPress > 0) { const g = s.tPress - lastPress; gaps.push(g); count++; if (Math.abs(g - BEAT) < 0.15) steady++; }
        lastPress = s.tPress;
      }
      if (now < 0 && inside >= 0) {
        const mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
        const even = gaps.filter((g) => Math.abs(g - BEAT) < 0.15).length / Math.max(1, gaps.length);
        n = inside + 1;
        say = !gaps.length ? 'You stopped pumping. Keep the beat going through the bumps.'
          : mean < BEAT * 0.9 ? 'Through, but you sped up in there. Same calm beat next time.'
          : mean > BEAT * 1.12 ? 'Through, but you slowed down in there. Keep the beat going.'
          : even < 0.6 ? 'Through, but your beat was uneven. Don’t react to the bumps.' : 'Through, and right on your beat.';
        gaps = [];
      }
      inside = now;
      const next = patches.find((p) => p.from > s.x), near = !!next && next.from - s.x < 11;
      return {
        progress: s.x / end, label: `${n} of ${patches.length} patches`, done: s.x >= end, band, path, level: true,
        want: ask(s.y, s.vy, band), hideCues: now >= 0, say,
        hint: now >= 0 ? 'Same beat. Stay low and let the bumps pass.' : near ? 'Rough water ahead. Front foot (D): go lower.' : n ? 'Clear. Back foot (A): rise to the path.' : 'Calm water. Stay on the green path and find your beat.',
      };
    },
  };
}

/**
 * A sea that is all bumps: two trains cross the main one, and only where the three line up is there a
 * bump. Each carries for some seconds and fades, and by then others have grown to its left and right.
 */
export function patchwork(foil: Foil, mass: number): WaveField {
  const T = periodFor(foil, mass, cruiseRatio(foil) * 1.06), steep = 0.052, start = 2.4;
  const specs = [
    swell(T, steep * 0.4, 0, start), swell(T * 0.97, steep * 0.3, 0.65), swell(T * 0.97, steep * 0.3, -0.65),
    // Makes some bumps bigger than others, so the better one is not always on the same side.
    swell(T * 1.1, steep * 0.2, 0.2),
  ];
  // Start on the face of a bump that is still growing.
  const [m, ...sides] = new WaveField(specs).trains;
  sides.slice(0, 2).forEach((c, i) => { specs[i + 1].phase = start + 2.5 * drift(m, c); });
  return new WaveField(specs);
}
/** Rising water that counts as being carried, m/s, and how long without it before the link is lost, seconds. */
export const LIFT = 0.1;
const LINK_GAP = 3;
interface BumpTracker extends Tracker {
  misses(): number;
  /** Bumps linked so far. */
  links(): number;
  /** Forget the bump you were on, such as when the sea goes flat. */
  reset(): void;
}
/**
 * Ride a bump, cross to another before the lift is gone, and so on. Only going from bump to bump counts.
 * While `alone` the coach says when to leave, but not where to, and goes along with the bump you choose.
 * `hold` also coaches your place on the bump: slip back towards the crest and it is time to pump.
 */
export function linkBumps(links: number, { alone = (): boolean => false, hold = false } = {}): BumpTracker {
  /** The bump being ridden, the one to head for, and the nearest one. */
  let riding = '', aim = '', on = '', lifted = 0, dry = 0, n = 0, lost = 0, idle = 0, was = false, last: number | null = null, rate = 0;
  return {
    misses: () => lost,
    links: () => n,
    reset() { riding = aim = on = ''; lifted = dry = idle = 0; was = false; },
    update(sim, r, dt) {
      const { s, waves } = sim, m = waves.trains[0], c = m.w / m.k;
      const { strength, place, bumps } = readBumps(waves, s.x, s.z, s.t), near = bumps[0], up = s.water.w > LIFT;
      let say: string | undefined;
      const moved = last === null ? 0 : place - last;
      last = place;
      rate += ((moved - Math.round(moved)) / dt - rate) * Math.min(1, dt * 4);
      idle += dt;
      dry = up ? 0 : dry + dt;
      if (near.id !== on) { on = near.id; lifted = 0; }
      // The last ripple of a dying bump doesn't count as a new one.
      if (up && strength > 0.5) lifted += dt;
      if (riding && dry > LINK_GAP) { riding = ''; lifted = 0; lost++; say = 'That one died under you. Next time, leave while it still carries you.'; }
      if (near.id !== riding && lifted > 1) {
        if (riding) { n++; say = n === 1 && !r.next ? 'Linked. Rest here until this one fades too.' : 'Linked.'; }
        else say = hold ? 'You’re on it.' : 'This bump has you.';
        riding = aim = near.id; idle = 0;
      }
      const L = (2 * Math.PI) / m.k, period = L / c;
      let to = bumps.find((b) => b.id === aim);
      // Past its best: pick the coming bump that asks for the least sideways speed, and rather a big one.
      if (!to || to.dt < (aim === riding ? -0.5 : -2.5)) {
        const cost = (b: Bump) => Math.abs(b.dz) / Math.max(0.5, b.dt - 1) / b.size ** 3;
        const coming = bumps.filter((b) => b.id !== riding && b.dt > 1.5 && b.dt < period * 3.6 && Math.abs(b.dz) > L * 0.25).sort((a, b) => cost(a) - cost(b));
        to = !riding && near.dt > 0 ? near : (alone() && Math.abs(s.heading) > 0.25 && coming.find((b) => b.dz * s.heading > 0)) || (coming[0] ?? near);
        aim = to.id;
      }
      const stay = aim === riding || (!riding && up && aim === near.id), there = Math.abs(to.dz) < L * 0.2, way = to.dz > 0 ? 'right (→)' : 'left (←)';
      // Once there, any small angle will do, so the arrow doesn't swing about.
      const side = there && Math.abs(s.heading) > 0.1 ? Math.sign(s.heading) : Math.sign(to.dz) || 1;
      // Out in front of the crest there is speed to spare for turning. Close to it, point straighter.
      // Past the trough you are still ahead of the same crest, not behind the next.
      const ahead = place < -0.25 ? place + 1 : place, front = hold ? Math.min(ahead, ahead + rate * 0.8) : ahead;
      const need = (there ? 0 : Math.atan2(Math.abs(to.dz) / Math.max(1.5, stay ? 2.5 : to.dt - 1.5), c)) + Math.max(0, front - 0.38) * 2.5;
      const angle = Math.min(need, 0.8, Math.max(0.1, 0.55 + 3 * (front - 0.1)));
      // Just below the crest and dropping back: a few pumps now, or the bump rolls on without you.
      const slipping = hold && strength > 0.5 && Math.abs(place) < 0.12 && front < 0.06;
      r.push = slipping || (!stay && !up);
      r.notice = 0.9;
      const pumping = !!r.next, leave = alone() ? 'Fading. Turn now, to the side with more green.' : `Fading. Turn ${way} now, while you still have speed.`;
      // Said out loud, so it replaces whatever was still on the line.
      if (!stay && was && up && !pumping && near.id !== aim) say ??= leave;
      was = stay;
      return {
        progress: n / links, label: `${n} of ${links} links`, done: n >= links, say, heading: side * angle,
        bump: { dz: to.dz, dt: to.dt, state: stay ? 'ride' : up ? 'leave' : 'cross' }, failed: idle > 30 ? 'lost-wave' : undefined,
        // Whether to pump or glide is on the button. The words here must never say the opposite.
        hint: slipping ? 'Slipping off the back. Point straight and pump.' : stay ? (pumping ? 'You’re there. Keep it up until the bump lifts you.' : 'It’s carrying you. Look for the next bump.')
          : there ? (up && !pumping ? 'Here it is. Let it lift you.' : 'You’re there. Keep it up until the bump lifts you.')
          : alone() && up && !pumping && near.id !== riding ? 'Here it is. Let it lift you.'
          : up && !pumping && near.id !== aim ? leave : alone() ? 'Head for the green water.' : `Keep going ${way} to the next bump.`,
      };
    },
  };
}

/** The downwind run in metres, and its stretches: how far each goes and how big the bumps are. */
const RUN = 2000, STRETCHES = [{ to: 600, size: 1 }, { to: 1250, size: 1.1 }, { to: Infinity, size: 1.2 }];
/** Seconds the sea takes to die down or build up, and how long you can go the wrong way before the arrow comes back to help. */
const FADE = 4, FADE_SMALL = 2.5, HELP_AFTER = 1;
/** Moves a flat sea on to a moment when the next bump is about to grow right under the rider. */
function freshBump(waves: WaveField, x: number, z: number, t: number, fade: number): void {
  let best = 0, least = Infinity;
  for (let i = 0; i < 8000; i++) {
    const { bumps: [b], place } = readBumps(waves, x, z, t + i * 0.1);
    const cost = Math.abs(b.dz) / 2 + Math.abs(b.dt - fade - 1) + Math.abs(place - 0.32) * 10;
    if (cost < least) { least = cost; best = i * 0.1; }
  }
  waves.skip(best);
}
/**
 * Link bumps for the whole run, with less help on each stretch: map and arrow, then the arrow, then neither.
 * Between stretches the sea goes flat for a while, and only pumping keeps you up.
 */
function downwindRun(foil: Foil): Tracker & { rate: () => 1 | 2 | 3; carried: () => number } {
  // A small foil can't stay up on flat water for long.
  const fade = foil.area < 0.08 ? FADE_SMALL : FADE, rest = foil.area < 0.08 ? 0 : foil.area < 0.1 ? 3 : foil.area < 0.14 ? 6 : 8;
  /** Seconds in the bumps, and seconds carried by them. */
  let bumpy = 0.01, lifted = 0;
  let part = 0, lull = -1, arrow = true, astray = 0, fresh = false, last = false;
  const link = linkBumps(Infinity, { alone: () => !arrow, hold: true });
  const carried = () => lifted / bumpy;
  return {
    carried, rate: () => (carried() >= 0.8 ? 3 : carried() >= 0.7 ? 2 : 1),
    update(sim, r, dt) {
      const { s, waves } = sim, up = s.water.w > LIFT;
      const base = { progress: s.x / RUN, label: `${Math.max(0, s.x).toFixed(0)} of ${RUN} m, ${Math.round(carried() * 100)}% carried`, done: s.x >= RUN };
      let say: string | undefined;
      // Best let the bump go while it carries you, so there is speed to start the lull with.
      const over = s.x - STRETCHES[part].to;
      if (lull < 0 && over > 0 && (s.water.w > 0.25 || over > 60)) {
        lull = 0;
        say = 'The bumps are dying. Pump now, while you have speed.';
      }
      const goal = lull < 0 ? STRETCHES[part].size : 0;
      waves.size += Math.max(-dt / fade, Math.min(dt / fade, goal - waves.size));
      // A new bump starts out no faster than you and picks up as you do, so it can't roll away under a slow rider.
      const m = waves.trains[0], c = m.w / m.k, pace = fresh ? Math.min(1, Math.max(0.7, s.speed / c)) : 1;
      if (fresh && waves.size >= goal && pace > 0.97) fresh = false;
      waves.pace += Math.max(-dt * 0.3, Math.min(dt * 0.1, pace - waves.pace));
      waves.advance(dt);
      if (lull >= 0) {
        lull += dt;
        link.reset();
        // Start while the last bump still gives you speed, and leave no long rests: speed lost here is hard to win back.
        r.push = true;
        if (lull < fade * STRETCHES[part].size + rest) return { ...base, say, heading: 0, bump: { dz: 0, dt: 0, state: 'ride' }, hideMap: true, hint: r.next ? 'Nothing to ride. Keep a calm, steady beat.' : 'Speed to spare. Rest a moment.' };
        lull = -1; part++;
        freshBump(waves, s.x, s.z, s.t, fade);
        fresh = true;
        say = part === 1 ? 'Here come the bumps, bigger now. No map: follow the arrow and watch the water.' : 'The biggest bumps yet, and no arrow. When one fades, turn to the side with more green.';
      }
      bumpy += dt;
      if (up) lifted += dt;
      const v = link.update(sim, r, dt), riding = v.bump!.state === 'ride';
      // Alone, the arrow stays away for as long as you go somewhere useful.
      astray = !riding && Math.abs(wrap(v.heading! - s.heading)) > 0.3 ? astray + dt : 0;
      arrow = part < 2 || (arrow ? !riding : astray > HELP_AFTER);
      // A bump that is still building lifts you a little before it can carry you.
      if (waves.size < STRETCHES[part].size && s.water.w < 0.35) r.push = true;
      if (!last && s.x > RUN - 200) { last = true; say = 'Last 200 metres.'; }
      return { ...v, ...base, say: say ?? v.say, hideMap: part > 0, hideArrow: !arrow };
    },
  };
}

/** Shoaling waves near a beach: a steady period, slowed down by shallow water. */
export function beachWaves(foil: Foil, mass: number, period0: number, height0: number): WaveField {
  // Faster foils turn in a longer arc, so they need waves that are further apart.
  const scale = stallSpeed(foil, mass) / 2.85;
  const period = period0 * scale, height = height0 * scale;
  const target = stallSpeed(foil, mass) * cruiseRatio(foil);
  let lo = 0.8, hi = 30;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (phaseSpeed(period, m) < target) lo = m; else hi = m;
  }
  return new WaveField([{ period, height, dir: 0, phase: 1.3 }], (lo + hi) / 2);
}

const BEAT = PRESS_TIME + LIGHT_TIME;
/** The foot that brings the wing back into the band. Asks before the edge and stops near the middle. */
function askFoot(): (d: number, vy: number, b: [number, number]) => number {
  let want = 0;
  return (d, vy, b) => {
    const e = d + vy * 0.15 - (b[0] + b[1]) / 2, half = (b[1] - b[0]) / 2;
    if (Math.abs(e) < half * 0.4 || e * want < 0) want = 0;
    if (Math.abs(e) > half * 0.9) want = e > 0 ? 1 : -1;
    return want;
  };
}

const surviveFor = (seconds: number): Tracker['update'] => (sim) => ({
  progress: sim.s.t / seconds, label: `${Math.min(seconds, sim.s.t).toFixed(0)} of ${seconds} s`, done: sim.s.t >= seconds,
});

/** Ride a wave in, pump out over the next ones, turn and catch another. */
function twoForOne(ride: number, crests: number): Tracker {
  let phase = 0, lifted = 0, idle = 0, passed = 0, wasUp = false;
  const total = ride * 2 + crests * 2;
  return {
    update(sim, r, dt) {
      const { s } = sim;
      r.push = phase === 1 || (phase === 2 && !(Math.cos(s.heading) > 0.6 && s.water.w > 0.1));
      const toShore = Math.cos(s.heading) > 0.6, toSea = Math.cos(s.heading) < -0.5;
      let say: string | undefined;
      if (phase !== 1) {
        if (toShore && s.water.w > 0.03) { lifted += dt; idle = 0; } else idle += dt;
        if (lifted >= ride) {
          if (phase === 2) return { progress: 1, label: 'Second wave caught', done: true, heading: 0 };
          phase = 1; idle = 0;
          say = 'Leave now, while you still have speed. Turn wide and start pumping.';
        }
      } else {
        // Counted right on the crest: turning back there puts the next face behind you.
        const up = s.water.w > 0;
        if (toSea && wasUp && !up && s.water.eta > 0) { passed++; if (passed < crests) say = 'Over it. Keep the rhythm.'; }
        wasUp = up;
        if (passed >= crests) { phase = 2; lifted = 0; idle = 0; say = 'Turn back and let the next wave lift you.'; }
      }
      const got = phase === 0 ? lifted : phase === 1 ? ride + passed * 2 : ride + crests * 2 + lifted;
      const label = phase === 0 ? 'Ride the first wave' : phase === 1 ? `Pump out: ${passed} of ${crests} waves crossed` : 'Catch the next wave';
      return { progress: got / total, label, done: false, heading: phase === 1 ? Math.PI : 0, say, failed: idle > 25 ? 'lost-wave' : undefined };
    },
  };
}

/** Where the wave carries you: from just below the crest to halfway down the face, as a share of a wavelength. */
const POCKET: [number, number] = [0.08, 0.42];
/** Stay on one wave while it changes speed. Going straight, or keeping one angle, doesn't work for long. `endless` repeats the changes. */
export function holdSwell(foil: Foil, endless = false): Tracker & { ratio: () => number } {
  // The 600 glides so well that one angle would do for a wave that hardly slows down.
  const tiny = foil.area < 0.08, fastest = tiny ? 1.14 : 1.2;
  const parts: { pace: number; hold: number; say: string }[] = [
    { pace: 1, hold: 5, say: 'You’re on it. Stop pumping and feel it carry you.' },
    { pace: tiny ? 0.72 : 0.78, hold: 6, say: 'The wave is slowing down. Turn across it, or you’ll run out in front.' },
    { pace: fastest, hold: 6, say: 'Now it’s speeding up. Turn back to straight, and pump if it starts to leave you.' },
    { pace: tiny ? 0.68 : 0.75, hold: 6, say: 'Slowing again. Turn across it.' },
    { pace: fastest, hold: 6, say: 'Speeding up again. Straighten out.' },
  ];
  const total = parts.reduce((a, b) => a + b.hold, 0);
  let part = 0, held = 0, done = 0, caught = false, shift = 0, wait = 0, outside = 0, side = 1, last: number | null = null, rate = 0, inPocket = 0, riding = 0.01;
  return {
    ratio: () => inPocket / riding,
    update(sim, r, dt) {
      const { s, waves } = sim, w = waves.trains[0];
      // Until you have the wave it runs a little faster, so it reaches you even if you pump hard.
      const goal = caught ? parts[part].pace : 1.22;
      waves.pace += (goal - waves.pace) * Math.min(1, dt * 0.4);
      waves.advance(dt);
      // Place on the wave: 0 on the crest, 0.5 in the trough ahead of it.
      let p = (w.k * (s.x * w.dx + s.z * w.dz) - w.w * waves.clock(s.t) + w.phase) / (2 * Math.PI) + shift;
      let say: string | undefined;
      if (last === null) { shift = -Math.floor(p); p += shift; last = p; }
      rate += ((p - last) / dt - rate) * Math.min(1, dt * 4);
      if (p < -0.15) {
        // Rolled over the back: the next wave is now behind you.
        shift += 1; p += 1; held = 0;
        if (caught) say = 'The wave went by without you. Pump to stay up. The next one is right behind.';
        caught = false;
      } else if (p > 1.05) { shift -= 1; p -= 1; }
      last = p;
      const inside = p > POCKET[0] && p < POCKET[1];
      if (!caught) {
        wait += dt; held = inside ? held + dt : 0;
        if (held > 1.2) { caught = true; held = 0; wait = 0; outside = 0; say = parts[part].say; }
      } else {
        riding += dt;
        if (inside) { inPocket += dt; held += dt; outside = 0; }
        // Slipping out for a moment is fine. Longer, and the time runs back.
        else { outside += dt; if (outside > 0.6) held = Math.max(0, held - dt * 1.5); }
        if (held >= parts[part].hold) {
          done += parts[part].hold; held = 0; part++;
          if (endless && part === parts.length) part = 1;
          if (part < parts.length) say = parts[part].say;
        }
      }
      // The angle that matches your speed along the wave to the wave itself, corrected towards mid-pocket.
      if (Math.abs(s.heading) > 0.12) side = Math.sign(s.heading);
      const c = (w.w / w.k) * waves.pace, fast = Math.max(s.speed, sim.stall * 1.35), e = p - 0.27;
      const angle = caught ? Math.min(1.15, Math.max(0, Math.acos(Math.min(1, c / fast)) + 3 * e)) : 0;
      // Pumping only helps when the wave is leaving you, or before you have one.
      const soon = p + rate * 0.8, back = caught && soon < POCKET[0] + 0.03;
      r.rest = caught && !back && s.speed > sim.stall * 1.2;
      r.wake = 0.4;
      const finished = part >= parts.length;
      return {
        progress: (done + (caught ? held : 0)) / total, label: finished ? 'You stayed with it' : caught ? `Wave ${part ? (parts[part].pace < 1 ? 'slowing' : 'speeding up') : 'steady'}: ${held.toFixed(0)} of ${parts[part].hold} s` : 'Catch the wave',
        done: finished, say, heading: side * angle, wave: { p, rate, zone: POCKET, caught },
        failed: wait > 30 ? 'lost-wave' : undefined,
        hint: !caught ? (p > 0.45 ? 'The wave is coming from behind. Pump just enough to stay up.' : 'Here it is. Let it lift you.')
          : soon > POCKET[1] ? 'Getting ahead. Turn across the wave (← or →) and let it catch you. Don’t pump.'
          : back ? 'Dropping back. Point straight with the wave and pump.' : 'In the pocket. No pumping needed.',
      };
    },
  };
}

const COURSE: Course = { dock: true, gates: [
  { x: 26, z: 0, r: 5 }, { x: 46, z: 10, r: 5.5 }, { x: 46, z: 32, r: 6 }, { x: 24, z: 40, r: 6 }, { x: 4, z: 26, r: 6 },
] };

export const LESSONS: Lesson[] = [
  {
    id: 'glide', title: 'Feel the glide', skill: 'Sense when the speed runs out',
    goal: 'Call the pump at the right moment on 3 glides',
    steps: [
      'A tow rope gets you up to speed, then lets go.',
      'Tap Space once when the speed marker slides into the green band.',
    ],
    briefing: [
      'A tow rope pulls you up to speed and lets go. The foil then carries you for a few seconds while the speed bleeds away.',
      'Watch the speed marker at the bottom of the screen. Tap Space once when it slides into the green band: slow enough that you need a pump, fast enough that one still works.',
    ],
    tip: 'On the water you feel this as the foil going soft under your feet.',
    keys: ['space'], foils: FLAT, timeScale: 0.8, cues: 'off', view: 'side', tow: 1.8,
    stars: ['No more than 2 misses', 'No misses'],
    rate: () => 1, setup: flat(1.75, { freshLegs: true, safe: true }),
    tracker: () => {
      let ok = 0, miss = 0, phase: 'pull' | 'glide' | 'after' = 'glide', wait = 0, was = false;
      const t: Tracker & { misses: () => number } = {
        misses: () => miss,
        update(sim, _r, dt) {
          const ratio = sim.s.speed / sim.stall, tapped = sim.s.pressed && !was;
          was = sim.s.pressed;
          let say: string | undefined;
          const verdict = (text: string) => { say = text; phase = 'after'; wait = 1.3; };
          if (phase === 'glide') {
            const v = `${kmh(sim.s.speed)} km/h`;
            if (tapped && ratio > 1.45) { miss++; verdict(`Too early at ${v}. You still had free glide.`); }
            else if (tapped && ratio < 1.12) { miss++; verdict(`Too late at ${v}. The wing was about to stall.`); }
            else if (tapped) { ok++; verdict(`Right on time at ${v}.`); }
            else if (ratio < 1.04) { miss++; verdict('Out of speed. Tap a little earlier.'); }
          } else if (phase === 'after') {
            wait -= dt;
            if (wait <= 0) { phase = 'pull'; if (ok < 3) say = 'The rope pulls you back up to speed.'; }
          } else if (ratio > 1.74) { phase = 'glide'; say = 'Rope off. Tap Space in the green band.'; }
          return { progress: ok / 3, label: `${ok} of 3 glides`, done: ok >= 3 && phase === 'pull', say, tow: phase === 'pull' ? 1.8 : phase === 'after' ? 1.15 : 0 };
        },
      };
      return t;
    },
  },
  {
    id: 'one-pump', title: 'One good pump', skill: 'Press, then go light',
    goal: 'Make 3 clean pumps',
    steps: [
      'Hold Space when the orange ring lands on the button.',
      'Let go when the line is all the way round.',
      'The tow rope keeps you flying if you miss.',
    ],
    briefing: [
      'A pump has two halves. Hold Space to press down through your legs: the foil sinks and drives forward. Let go to go light: the foil rises back up.',
      'An orange ring closes in. Hold Space when it lands. A line then runs round the circle: let go when it’s all the way round.',
      'A tow rope keeps you flying, so nothing ends if you miss. If you’re struggling, the coach slows down and shows you one.',
    ],
    tip: 'Hold Space when the ring lands. Let go when the line is all the way round.',
    keys: ['space'], foils: FLAT, timeScale: 0.5, cues: 'full', view: 'side', continuous: true, coached: true, gap: 0.9, tow: 1.5,
    stars: ['No more than 2 misses', 'No misses'],
    rate: () => 1, setup: flat(1.55, { freshLegs: true, safe: true }),
    tracker: () => {
      let ok = 0, miss = 0, n = 0;
      const t: Tracker & { misses: () => number } = {
        misses: () => miss,
        update(_s, r) {
          let say: string | undefined;
          while (r.pumps.length > n) {
            const p = r.pumps[n++];
            if (p.good) { ok++; say = 'Clean. Feel the foil rise when you let go.'; }
            else { miss++; say = ADVICE[p.verdict]; }
          }
          return { progress: ok / 3, label: `${Math.min(ok, 3)} of 3 pumps`, done: ok >= 3, say };
        },
      };
      return t;
    },
  },
  {
    id: 'link', title: 'Link them', skill: 'Pump after pump',
    goal: 'Link 2, then 3, 5 and 10 pumps',
    steps: [
      'Same ring, but now one pump follows the next.',
      'A mistimed pump takes one off your count.',
      'When the rope goes slack, you’re flying by yourself.',
    ],
    briefing: [
      'One pump buys a second of flight. Linked pumps keep you flying.',
      'Same ring, but now one pump follows the next. A mistimed pump takes one off your count and you carry on.',
      'The tow rope is still there if you slow down. When your rhythm works, it goes slack: you’re flying by yourself.',
    ],
    tip: 'Think long and smooth. Big, calm strokes cost less than frantic ones.',
    keys: ['space'], foils: FLAT, timeScale: 0.7, cues: 'full', view: 'side', continuous: true, coached: true, tow: 1.35,
    stars: timingStars, rate: byTiming(0.6, 0.85), setup: flat(1.55, { freshLegs: true, safe: true }),
    tracker: () => {
      const sets = [2, 3, 5, 10];
      let i = 0, count = 0, n = 0;
      return {
        update(_s, r) {
          let say: string | undefined;
          while (r.pumps.length > n && i < 4) {
            const p = r.pumps[n++];
            if (p.verdict !== 'missed' && Math.abs(p.error) <= Math.max(LINKED, r.tolerance)) count++;
            else { count = Math.max(0, count - 1); say = ADVICE[p.verdict]; }
            if (count >= sets[i]) { i++; count = 0; say = i < 4 ? `${sets[i - 1]} linked. Now ${sets[i]}.` : 'Ten linked.'; }
          }
          const goal = sets[Math.min(i, 3)];
          return { progress: (i + (i < 4 ? count / goal : 0)) / 4, label: i < 4 ? `${count} of ${goal} pumps` : 'All sets done', done: i >= 4, say };
        },
      };
    },
  },
  {
    id: 'rhythm', title: 'Find your rhythm', skill: 'Keep flying at full speed',
    goal: 'Stay up for 30 seconds',
    steps: [
      'No rope now, and your legs tire.',
      'Press as the foil reaches the top of its rise.',
      'The ring grows fainter after ten seconds, so feel the beat.',
    ],
    briefing: [
      'Full speed now, no rope, and your legs tire. The ring grows fainter after ten seconds, so listen and feel the beat.',
      'Press as the foil reaches the top of its rise. When you have speed to spare the ring stays away: glide and rest.',
    ],
    tip: 'Around one to one and a half pumps a second. Faster only tires you.',
    keys: ['space'], foils: FLAT, timeScale: 1, cues: 'fade', view: 'side',
    stars: timingStars, rate: byTiming(0.6, 0.85), setup: flat(1.6),
    tracker: () => ({ update: surviveFor(30) }),
  },
  {
    id: 'height', title: 'Ride high', skill: 'Use the top of the mast',
    goal: 'Climb out of the deep and hold the band for 20 seconds',
    steps: [
      'You start low and slow. Pump to win back speed, and height follows.',
      'Short, full pushes. Holding on stalls the wing.',
      'Stay in the marked band, not too deep and not too high.',
    ],
    briefing: [
      'You start low and slow, with most of the mast dragging through the water. Pump to win back speed, and the height follows.',
      'Short, full pushes. If you keep holding, the wing stalls and the board drops onto the water.',
      'Stay in the marked band. Too deep is draggy and close to touching down. Too high and the wing breaks the surface and drops you.',
    ],
    tip: 'Low on the mast is where you work hardest, so climb out early.',
    keys: ['space'], foils: FLAT, timeScale: 1, cues: 'fade', view: 'side',
    stars: timingStars, rate: byTiming(0.6, 0.85),
    setup: (foil, mass) => ({ options: {}, start: { speed: stallSpeed(foil, mass) * 1.75, depth: -0.5 } }),
    tracker: () => {
      let held = 0;
      const band: [number, number] = [-0.46, -0.12];
      return {
        update(sim, _r, dt) {
          if (sim.s.depth > band[0] && sim.s.depth < band[1]) held += dt;
          return { progress: held / 20, label: `${held.toFixed(0)} of 20 s in the band`, done: held >= 20, band };
        },
      };
    },
  },
  {
    id: 'feet', title: 'Use your feet', skill: 'Front foot down, back foot up',
    goal: 'Move the foil with your feet, then keep it in the band for 20 seconds while pumping',
    steps: [
      'Front foot (D) tips the nose down, so the foil sinks.',
      'Back foot (A) tips the nose up, so the foil rises.',
      'Keep the white wing in the green band: feet first, then pumping too.',
    ],
    briefing: [
      'Space and your feet do different jobs. Space is how hard you push, with both legs. A and D choose which foot takes more of that push.',
      'D is the front foot: the nose tips down and the foil sinks. A is the back foot: the nose tips up and the foil rises. A is on the left and D on the right, just like your feet on screen. Keep your thumb on Space.',
      'The rope pulls you first, so you only use your feet. Then you do both together. Keep the white wing in the green band. The orange arrows under the board show how hard each foot is pushing.',
    ],
    tip: 'Short presses on a foot. Give the foil a moment to answer.',
    keys: ['space', 'feet'], foils: FLAT, timeScale: 0.75, cues: 'full', view: 'side', continuous: true, tow: 1.55, footGuide: true,
    stars: ['60% of the time in the band', '80% of the time in the band'],
    rate: () => 1,
    setup: (foil, mass) => ({ options: { assists: { trim: 0.3 }, safe: true }, start: { speed: stallSpeed(foil, mass) * 1.55, depth: -0.36 } }),
    tracker: () => {
      const LOW: [number, number] = [-0.6, -0.44], HIGH: [number, number] = [-0.27, -0.11];
      const steps = [LOW, HIGH, LOW, HIGH], levels = [-0.3, -0.42, -0.25, -0.44, -0.3];
      let step = 0, inside = 0, held = 0, total = 0;
      const ask = askFoot();
      const t: Tracker & { ratio: () => number } = {
        ratio: () => held / Math.max(1, total),
        update(sim, r, dt) {
          const { depth, vy } = sim.s;
          if (step < steps.length) {
            const band = steps[step], down = band === LOW;
            r.rest = true;
            if (depth > band[0] && depth < band[1]) inside += dt;
            let say: string | undefined;
            if (inside > 0.8) {
              step++; inside = 0;
              if (step === steps.length) say = 'Now both. Space pushes with both feet: watch both arrows grow. Your feet still decide where it goes.';
            }
            return {
              progress: (step / steps.length) * 0.4, label: `Feet only: ${step} of ${steps.length}`, done: false, band, say, want: ask(depth, vy, band), tow: 1.55, safe: true, noPump: true,
              hint: down ? 'Front foot (D): the nose tips down and the foil sinks.' : 'Back foot (A): the nose tips up and the foil rises.',
            };
          }
          r.rest = false;
          total += dt;
          const c = levels[Math.floor(total / 7) % levels.length], band: [number, number] = [c - 0.12, c + 0.12];
          if (depth > band[0] && depth < band[1]) held += dt;
          const w = ask(depth, vy, band);
          return {
            progress: 0.4 + (held / 20) * 0.6, label: `${held.toFixed(0)} of 20 s in the band`, done: held >= 20, band, want: w,
            // The rope stays on for the first few pumps.
            tow: total < 5 ? 1.5 : 0, safe: total < 5,
            hint: w > 0 ? 'Too high. Front foot (D).' : w < 0 ? 'Too low. Back foot (A).' : 'In the band. Keep pumping with Space.',
          };
        },
      };
      return t;
    },
  },
  {
    id: 'dock', title: 'Dock start', skill: 'Run, land, pump',
    goal: 'Start from the dock and fly for 15 seconds',
    steps: [
      'Tap Space to run, then follow the lane: three more steps on Space, back foot (A), front foot (D).',
      'Start pumping at once.',
      'For real: deep water, helmet and impact vest on, nobody nearby.',
    ],
    briefing: [
      'Tap Space to start running, then follow the lane: three more steps on Space, back foot (A), front foot (D) straight after it. Start pumping at once.',
      'If the front foot is late, the nose climbs and the wing stalls.',
      'For real: water at least 60 cm deeper than your mast is long, helmet and impact vest on, nobody nearby. If it goes wrong, fall the way the board is going and let it go.',
      'Pump guides suggest a bigger foil than 1600 to learn this: over 2000 cm² if you’re new to foiling, 1700–2000 if you already fly.',
    ],
    tip: 'Keep the board flat and step on gently. It isn’t a leap.',
    keys: ['space', 'feet'], foils: FLAT, timeScale: 0.8, cues: 'full', view: 'side', dockStart: true,
    stars: timingStars, rate: byTiming(0.6, 0.85), setup: flat(1.4),
    tracker: () => ({ update: surviveFor(15) }),
  },
  {
    id: 'turn', title: 'Turn wide', skill: 'Pump through a turn',
    goal: 'Round the buoys and come back towards the dock',
    steps: [
      'The ← and → keys lean you left and right.',
      'Come into each turn with speed and lean gently.',
      'Keep pumping all the way through.',
    ],
    briefing: [
      'The ← and → keys lean you left and right. Leaning costs lift and lifts one wing tip towards the surface.',
      'Come into each turn with speed, lean gently and keep pumping through it. A tight turn kills your speed.',
    ],
    tip: 'Look at the next buoy, not at the board.',
    keys: ['space', 'lean'], foils: FLAT, timeScale: 1, cues: 'light', view: 'chase', course: COURSE, continuous: true,
    stars: timingStars, rate: byTiming(0.55, 0.8), setup: flat(1.65),
    tracker: () => {
      let g = 0;
      return {
        update(sim) {
          const gates = COURSE.gates;
          let say: string | undefined;
          if (g < gates.length && Math.hypot(gates[g].x - sim.s.x, gates[g].z - sim.s.z) < gates[g].r) { g++; if (g < gates.length) say = 'Good line. Look to the next buoy.'; }
          const n = gates[Math.min(g, gates.length - 1)];
          return {
            progress: g / gates.length, label: `${g} of ${gates.length} buoys`, done: g >= gates.length, gate: g, say,
            heading: Math.atan2(n.z - sim.s.z, n.x - sim.s.x),
            failed: sim.s.t > 75 ? 'lost-wave' : undefined,
          };
        },
      };
    },
  },
  {
    id: 'chop', title: 'Rough patches', skill: 'Pick your height, keep your beat',
    goal: 'Get through three patches of chop',
    steps: [
      'Follow the green path: front foot (D) to sink before a patch, back foot (A) to rise after it.',
      'The ring disappears inside a patch. Keep the beat you had.',
    ],
    briefing: [
      'Chop does two things to you. It exposes the wing if you ride high, and it tempts you to react to every bump. So go lower before it starts, and keep the same beat all the way through.',
      'Follow the green path. It dips before each rough patch: front foot (D) to sink. After the patch, back foot (A) to rise again.',
      'Inside a patch the ring disappears. Keep pumping at the beat you already had. When you come out, the coach tells you whether you sped up or slowed down.',
    ],
    tip: 'Even a little wind on the water makes pumping noticeably harder.',
    keys: ['space', 'feet'], foils: FLAT, timeScale: 0.9, cues: 'full', view: 'side', continuous: true, footGuide: true, ahead: 2.2,
    stars: ['60% on the path and on the beat', '80% on the path and on the beat'],
    rate: () => 1,
    setup: (foil, mass) => ({
      options: { trimDepth: HIGH, feetSetHeight: true, waves: new WaveField(CHOP, 50, roughPatches(foil, mass)) },
      start: { speed: stallSpeed(foil, mass) * 1.7, depth: HIGH },
    }),
    tracker: (foil, mass) => roughRun(roughPatches(foil, mass)),
  },
  {
    id: 'swell', title: 'Stay on the swell', skill: 'Read the wave and hold your place on it',
    goal: 'Stay in the pocket while the wave slows down and speeds up',
    steps: [
      'Stay on the front face, just below the crest.',
      'Wave slows down: turn across it (← or →).',
      'Wave speeds up: point straight with it and pump.',
    ],
    briefing: [
      'The pocket is the front face just below the crest. Water rises there and carries you for free. Too far ahead and you sit in the flat trough. Too far back and the wave rolls on without you.',
      'Real swell never keeps one speed. When it slows, you run out in front: turn across it (← or →) so you cover ground sideways while it catches up. When it speeds up, you drop back: point straight with it and pump.',
      'The picture at the bottom shows the wave from the side, and where you are on it. The arrow at the top shows which way to turn.',
    ],
    tip: 'Correct early and gently. A small turn now saves a big one later.',
    keys: ['space', 'lean'], foils: SWELL, timeScale: 0.9, cues: 'off', view: 'chase', showLift: true,
    stars: ['60% of the ride in the pocket', '80% of the ride in the pocket'], rate: () => 1,
    setup: (foil, mass) => ({
      options: { waves: new WaveField([swell(periodFor(foil, mass, cruiseRatio(foil)), 0.035, 0, -2.6)]) },
      start: { speed: stallSpeed(foil, mass) * 1.5 },
    }),
    tracker: (foil) => holdSwell(foil),
  },
  {
    id: 'two-for-one', title: '2-for-1', skill: 'Link one wave to the next',
    goal: 'Ride a wave, pump back out over 2 waves, catch another',
    steps: [
      'Leave the wave early, while you still have speed.',
      'Turn wide, then pump out towards the next one.',
    ],
    briefing: [
      'Leave the wave early, while you still have speed, and turn wide. Then pump out towards the next one.',
      'Going out, the front of each wave lifts you and the back drops you. Riders disagree about pumping down the back: some do it, others say never. Try both and watch your speed.',
    ],
    tip: 'Leave in the first seconds of the ride, not at the end when the speed has gone.',
    keys: ['space', 'lean'], foils: SURF, timeScale: 1, cues: 'light', view: 'chase', showLift: true,
    stars: timingStars, rate: byTiming(0.5, 0.75),
    setup: (foil, mass) => ({
      options: { waves: beachWaves(foil, mass, 6, 0.75), trimDepth: -0.42 },
      start: { speed: stallSpeed(foil, mass) * 1.57 },
    }),
    tracker: () => twoForOne(3, 2),
  },
  {
    id: 'bigger', title: 'Bigger waves', skill: 'More power, more height change',
    goal: 'Ride, cross 3 bigger waves, catch another',
    steps: [
      'More free speed on the face, and a bigger drop behind each crest.',
      'Follow the water: up the face, over, and down.',
      'Keep the mast in the water at the crest.',
    ],
    briefing: [
      'The same line with taller waves. There’s more free speed on the face, and a bigger drop behind each crest.',
      'Follow the shape of the water: up the face, over, and down. Keep the mast in the water at the crest.',
    ],
    tip: 'Save your legs on the way up. You’ll want them on the back.',
    keys: ['space', 'lean'], foils: ['1600', '1200', '2000'], timeScale: 1, cues: 'light', view: 'chase',
    stars: timingStars, rate: byTiming(0.5, 0.75),
    setup: (foil, mass) => ({
      options: { waves: beachWaves(foil, mass, 6.5, 1.1), trimDepth: -0.47 },
      start: { speed: stallSpeed(foil, mass) * 1.6 },
    }),
    tracker: () => twoForOne(3, 3),
  },
  {
    id: 'connect', title: 'Connect the bumps', skill: 'Leave one bump for the next',
    goal: 'Link 8 bumps, one after another',
    steps: [
      'Rest while a bump carries you. It only lasts a few seconds.',
      'When it fades, turn (← or →) towards the next one at once.',
      'Pump across the gap while you see Pump. Rest while you see Glide.',
    ],
    briefing: [
      'Out at sea, waves from slightly different directions cross. Where they line up there is a bump. It grows, carries you for a few seconds and fades, while others grow to its left and right.',
      'Straight ahead there is nothing for a long while. So use the last of the lift: turn while you still have speed, pump across the flat water, and let the next bump pick you up.',
      'The map at the bottom shows the water from above, with you in white. Green is rising water that carries you, and the ring marks the next bump. A link counts if you go no more than three seconds without lift.',
    ],
    tip: 'You don’t need the biggest bump. You need the next one.',
    keys: ['space', 'lean'], foils: SWELL, timeScale: 0.9, cues: 'full', view: 'chase', showLift: true,
    stars: ['No more than 2 bumps lost', 'No bumps lost'], rate: () => 1,
    setup: (foil, mass) => ({
      options: { waves: patchwork(foil, mass), trimDepth: -0.34, wind: { x: 9, z: 0 } },
      start: { speed: stallSpeed(foil, mass) * 1.6 },
    }),
    tracker: () => linkBumps(8),
  },
  {
    id: 'downwind', title: 'Downwind run', skill: 'Everything, for two kilometres',
    goal: 'Link bumps for 2 km on one set of legs',
    steps: [
      'Three stretches of bumps, each bigger than the last. Link them as in the last lesson.',
      'Between them the water goes flat. Start pumping early and keep a calm beat until the bumps are back.',
      'First the map goes, then the arrow. Turn to the side with more green when a bump fades.',
    ],
    briefing: [
      'A downwind run is everything so far in one ride. Let a bump carry you, leave before it dies, pump across the gap, and do it again for two kilometres.',
      'You also have to hold your place, as on the swell. If you slip back towards the crest, point straight and pump, or the bump rolls on without you.',
      'In a lull there is nothing to ride. Start pumping while the last bump still gives you speed, and don’t rush the beat.',
      'On the last stretch you read the water yourself. Green water is rising and carries you, and the next bump grows on the side where there is more of it. If you go the wrong way, the arrow comes back until you’re on a bump again.',
      'Your legs won’t last if you pump all the way. The more the bumps carry you, the more stars you get.',
    ],
    tip: 'Good downwinders look lazy.',
    keys: ['space', 'lean'], foils: SWELL, timeScale: 0.9, cues: 'full', view: 'chase', showLift: true,
    stars: ['Carried by bumps 70% of the time', 'Carried by bumps 80% of the time'], rate: () => 1,
    setup: (foil, mass) => ({
      options: { waves: patchwork(foil, mass), trimDepth: -0.36, wind: { x: 11, z: 0 } },
      start: { speed: stallSpeed(foil, mass) * 1.6 },
    }),
    tracker: (foil) => downwindRun(foil),
  },
];

/** Next foil to unlock after passing on this one: 1600 → 1200 → 900 → 600. */
export function nextFoil(lesson: Lesson, id: string): string | null {
  const order = ['1600', '1200', '900', '600'].filter((f) => lesson.foils.includes(f));
  if (id === '2000') return null;
  return order[order.indexOf(id) + 1] ?? null;
}
export const lessonFoils = (l: Lesson): Foil[] => FOILS.filter((f) => l.foils.includes(f.id));
export { wrap };
