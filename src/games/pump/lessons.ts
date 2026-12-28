import { FOILS, cruiseRatio, stallSpeed, type Foil } from '../../sim/foils.ts';
import { FoilSim, type FallCause, type SimOptions, type StartState } from '../../sim/sim.ts';
import { WaveField, phaseSpeed, type Patch, type WaveSpec } from '../../sim/waves.ts';
import { LIGHT_TIME, LINKED, PRESS_TIME, type Rhythm, type Verdict } from './rhythm.ts';

export type LessonFall = FallCause | 'missed-timing' | 'lost-wave';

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
const byWork = (two: number, three: number) => (s: FoilSim): 1 | 2 | 3 => {
  const perMetre = s.s.legWork / Math.max(1, s.s.distance) / (s.riderMass / 75);
  return perMetre <= three ? 3 : perMetre <= two ? 2 : 1;
};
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
const swell = (period: number, steep: number, dir = 0, phase = 0, depth = 50): WaveSpec => ({
  period, dir, phase, height: phaseSpeed(period, depth) * period * steep,
});

/** Short steep waves from several directions. */
const CHOP: WaveSpec[] = [swell(1.5, 0.052, 2.6, 0), swell(1.9, 0.045, -2.3, 2), swell(1.2, 0.035, 1.2, 4)];
/** Wing depth for calm water and for a patch. */
const HIGH = -0.24, LOW = -0.44;
/** Three patches, each a bit longer and rougher. Spaced by time, so faster foils get longer ones. */
function roughPatches(foil: Foil, mass: number): Patch[] {
  const k = stallSpeed(foil, mass) / 2.85, soft = foil.area < 0.1 ? 0.6 : foil.area < 0.14 ? 0.75 : 1;
  return [[24, 40, 0.85], [66, 86, 1], [112, 136, 1.1]].map(([from, to, strength]) => ({ from: from * k, to: to * k, strength: strength * soft }));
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

/** Bumps from several wave trains, so they grow, fade and have to be linked. */
export function bumps(foil: Foil, mass: number, steep: number, spread: number): WaveField {
  const T = periodFor(foil, mass, cruiseRatio(foil));
  return new WaveField([
    swell(T, steep, 0, 1.4),
    swell(T * 0.88, steep * 0.45, spread, 2.1),
    swell(T * 1.12, steep * 0.45, -spread * 0.8, 4.4),
    swell(T * 0.62, steep * 0.18, spread * 1.6, 1.2),
  ]);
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

const distanceRun = (metres: number): Tracker['update'] => (sim) => ({
  progress: sim.s.x / metres, label: `${Math.max(0, sim.s.x).toFixed(0)} of ${metres} m`,
  done: sim.s.x >= metres, heading: 0,
  failed: Math.abs(sim.s.z) > 80 ? 'lost-wave' : undefined,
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
/** Stay on one wave while it changes speed. Going straight, or keeping one angle, doesn't work for long. */
function holdSwell(foil: Foil): Tracker & { ratio: () => number } {
  const fastest = foil.area < 0.08 ? 1.18 : 1.2;
  const parts: { pace: number; hold: number; say: string }[] = [
    { pace: 1, hold: 5, say: 'You’re on it. Stop pumping and feel it carry you.' },
    { pace: 0.8, hold: 6, say: 'The wave is slowing down. Turn across it, or you’ll run out in front.' },
    { pace: fastest, hold: 6, say: 'Now it’s speeding up. Turn back to straight, and pump if it starts to leave you.' },
    { pace: 0.77, hold: 6, say: 'Slowing again. Turn across it.' },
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
      options: { waves: beachWaves(foil, mass, 6, 0.75), trimDepth: -0.44 },
      start: { speed: stallSpeed(foil, mass) * 1.55 },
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
    id: 'connect', title: 'Connect the bumps', skill: 'Read and link downwind bumps',
    goal: 'Fly 500 metres downwind',
    steps: [
      'Glide while a bump lifts you.',
      'Before it fades, look for the next one.',
      'Pump to bridge the gap.',
    ],
    briefing: [
      'Open-water bumps grow, carry you for a few seconds and fade. Before yours dies, look for the next one.',
      'Glide while you’re lifted. Pump to bridge the gap. Steer towards the steepest water nearby.',
    ],
    tip: 'You don’t need the biggest bump. You need the next one.',
    keys: ['space', 'lean'], foils: SWELL, timeScale: 1, cues: 'light', view: 'chase', showLift: true,
    stars: ['Little pumping', 'Hardly any pumping'], rate: byWork(45, 30),
    setup: (foil, mass) => ({
      options: { waves: bumps(foil, mass, 0.04, 0.22), trimDepth: -0.34, wind: { x: 9, z: 0 } },
      start: { speed: stallSpeed(foil, mass) * 1.6 },
    }),
    tracker: () => ({ update: distanceRun(500) }),
  },
  {
    id: 'downwind', title: 'Downwind run', skill: 'Everything, for two kilometres',
    goal: 'Fly 2 km downwind on one set of legs',
    steps: [
      'Bigger, messier bumps, and no tint to show the lift.',
      'Rest on every bump that carries you.',
      'Your legs won’t last if you pump all the way.',
    ],
    briefing: [
      'Bigger, messier bumps from more directions, and no tint to show the lift. Read the water yourself.',
      'Your legs won’t last if you pump all the way. Rest on every bump that carries you.',
    ],
    tip: 'Good downwinders look lazy.',
    keys: ['space', 'lean'], foils: SWELL, timeScale: 1, cues: 'light', view: 'chase',
    stars: ['Little pumping', 'Hardly any pumping'], rate: byWork(45, 30),
    setup: (foil, mass) => ({
      options: { waves: bumps(foil, mass, 0.046, 0.3), trimDepth: -0.36, wind: { x: 11, z: 0 } },
      start: { speed: stallSpeed(foil, mass) * 1.6 },
    }),
    tracker: () => ({ update: distanceRun(2000) }),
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
