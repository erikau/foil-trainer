import { cruiseRatio, stallSpeed, type Foil } from '../../sim/foils.ts';
import { WaveField } from '../../sim/waves.ts';
import { LIFT, beachWaves, holdSwell, linkBumps, patchwork, periodFor, swell, type Lesson, type Tracker, type TrackerView } from './lessons.ts';

export interface FreeOptions { sea: 'flat' | 'swell' | 'beach' | 'downwind'; size: number; guide: boolean; trim: boolean; cues: boolean; tint: boolean; fresh: boolean; slow: boolean }
export const FREE_DEFAULTS: FreeOptions = { sea: 'flat', size: 50, guide: true, trim: true, cues: true, tint: true, fresh: false, slow: false };
export const SEAS: Record<FreeOptions['sea'], string> = { flat: 'Flat water', swell: 'Clean swell', beach: 'Beach waves', downwind: 'Downwind bumps' };
/** What each kind of water asks of you, for the menu. */
export const SEA_NOTES: Record<FreeOptions['sea'], string> = {
  flat: 'Nothing to ride. Only pumping keeps you up.',
  swell: 'One long wave after another. They slow down and speed up, so turn across or pump to stay in the pocket.',
  beach: 'Waves run in and die near the beach. Turn out before that, pump back over the next ones and catch another. The 600 is too small to pump back out.',
  downwind: 'Bumps that grow, carry you for a few seconds and fade. Leave each one for the next.',
};

/** Beach: how far in the waves start to die, and over how many metres, in wavelengths. */
const DYING = 2.2, DEAD = 2.5;
/** How far back out to go before turning for the next one, in wavelengths from the start. */
const LINEUP = 1.9;
/** What is left of a wave at the beach. */
const LEFT = 0.15;

/** Ride in, pump out again before the wave dies, catch another, for as long as you like. */
function beachLoop(): Tracker {
  let out = false, lifted = 0, caught = 0, up = false;
  return {
    update(sim, r, dt) {
      const { s, waves } = sim, w = waves.trains[0], L = (2 * Math.PI) / w.k;
      // Waves shrink towards the beach. The rider only feels the water nearby, so the whole sea can follow the rider's place.
      const near = Math.min(1, Math.max(0, (s.x / L - DYING) / DEAD));
      waves.size = 1 - (1 - LEFT) * near * near * (3 - 2 * near);
      const rising = s.water.w > LIFT, shorewards = Math.cos(s.heading) > 0.6, zone = shorewards && rising;
      let say: string | undefined;
      if (!out) {
        const was = lifted;
        if (zone) lifted += dt;
        if (was < 1.5 && lifted >= 1.5) { caught++; say = caught > 1 ? `Wave ${caught}. Ride it in.` : 'This wave has you. Ride it in.'; }
        if (near > 0.1) { out = true; say = 'This wave is dying. Turn wide now, while you have speed, and pump out.'; }
      } else if (Math.cos(s.heading) < -0.5) {
        // Turn right on a crest: that puts the next face behind you.
        if (up && s.water.w <= 0 && s.water.eta > 0 && s.x < L * LINEUP) { out = false; lifted = 0; say = 'Turn back now. The next wave is yours.'; }
      }
      up = s.water.w > 0;
      r.push = out || !zone;
      // How far the next crest is, seawards of you, and from that the face in front of it.
      const turns = (w.k * s.x - w.w * waves.clock(s.t) + w.phase) / (2 * Math.PI), place = turns - Math.floor(turns);
      // You and the waves pass each other at about the same speed, so there is a crest every half wavelength.
      const left = Math.max(1, Math.ceil((s.x / L - LINEUP) * 2));
      return {
        progress: 0, label: `${caught} ${caught === 1 ? 'wave' : 'waves'}`, done: false, say, zone, heading: out ? Math.PI : 0,
        chart: { word: out ? 'Pump out' : zone ? 'In the zone' : 'Catch this wave', tone: out ? 'press' : zone ? 'light' : 'go', target: out || zone ? undefined : { ahead: (0.2 - place) * L, side: 0 }, turn: true },
        hint: out ? `Pump out to where the waves are bigger. ${left > 1 ? `About ${left} more waves to cross.` : 'Turn back on the next crest.'}` : zone ? 'In the zone. Let it carry you.' : 'The wave is coming from behind. Pump until it lifts you.',
      };
    },
  };
}

/** Clean swell: the wave from the swell lesson, without an end. */
function swellLoop(foil: Foil): Tracker {
  const hold = holdSwell(foil, true);
  return {
    update(sim, r, dt) {
      const v = hold.update(sim, r, dt), { p, rate, zone, caught } = v.wave!, L = (2 * Math.PI) / sim.waves.trains[0].k;
      const soon = p + rate * 0.8, inside = p > zone[0] && p < zone[1];
      const word = !caught ? 'Catch this wave' : soon > zone[1] ? 'Too far ahead' : soon < zone[0] ? 'Dropping back' : 'In the zone';
      return {
        ...v, progress: 0, label: `${Math.round(hold.ratio() * 100)}% in zone`, done: false, zone: inside,
        chart: { word, tone: !caught ? 'go' : word === 'In the zone' ? 'light' : 'press', target: inside ? undefined : { ahead: ((zone[0] + zone[1]) / 2 - p) * L, side: 0 } },
      };
    },
  };
}

/** Downwind: the bumps from the last two lessons, without an end. */
function bumpLoop(): Tracker {
  const link = linkBumps(Infinity, { hold: true });
  return {
    update(sim, r, dt) {
      const v = link.update(sim, r, dt), b = v.bump!, zone = sim.s.water.w > LIFT, n = link.links();
      const word = b.state === 'ride' ? (zone ? 'In the zone' : 'Catch this bump') : b.dz > 0 ? 'Go right' : 'Go left';
      return {
        ...v, progress: 0, label: `${n} linked`, done: false, zone,
        chart: { word, tone: b.state === 'ride' && zone ? 'light' : 'go', target: b.state === 'ride' ? undefined : { ahead: 0, side: b.dz } },
        meet: b.state === 'ride' ? undefined : meetingPoint(sim.waves, sim.s, b),
      };
    },
  };
}

/** Where the face of a bump will be when the bump is at its best. */
export function meetingPoint(waves: WaveField, s: { x: number; z: number; t: number }, b: { dz: number; dt: number }): { x: number; z: number } {
  const m = waves.trains[0], c = m.w / m.k, L = (2 * Math.PI) / m.k, turns = (m.k * s.x - m.w * waves.clock(s.t) + m.phase) / (2 * Math.PI);
  let place = turns - Math.floor(turns);
  // From a little behind the crest to past the trough in front, it is the same wave.
  if (place > 0.75) place -= 1;
  return { x: s.x + c * b.dt + (0.2 - place) * L, z: s.z + b.dz };
}

export function freeRide(o: FreeOptions): Lesson {
  const k = o.size / 50;
  return {
    id: 'free', title: 'Free ride', skill: '', goal: 'No goal. Ride as long as you like.', steps: [], briefing: [],
    tip: 'Esc to change the settings.', keys: ['space', 'feet', 'lean'], foils: [],
    timeScale: o.slow ? 0.6 : 1, cues: o.cues ? 'full' : 'off', view: o.sea === 'flat' ? 'side' : 'chase', showLift: o.tint, footGuide: !o.trim,
    stars: ['', ''], rate: () => 1,
    setup: (foil, mass) => {
      const stall = stallSpeed(foil, mass), base = { freshLegs: o.fresh, assists: { trim: o.trim ? 1 : 0.3 } };
      if (o.sea === 'swell') {
        const waves = new WaveField([swell(periodFor(foil, mass, cruiseRatio(foil)), 0.035 * (0.6 + 0.4 * k), 0, -2.6)]);
        return { options: { ...base, waves }, start: { speed: stall * 1.5 } };
      }
      if (o.sea === 'beach') return { options: { ...base, waves: beachWaves(foil, mass, 6, 0.75 * (0.5 + 0.5 * k)), trimDepth: -0.44 }, start: { speed: stall * 1.55 } };
      if (o.sea === 'downwind') {
        const waves = patchwork(foil, mass);
        waves.size = 0.85 + 0.15 * k;
        return { options: { ...base, waves, trimDepth: -0.35, wind: { x: 9, z: 0 } }, start: { speed: stall * 1.6 } };
      }
      return { options: { ...base, trimDepth: -0.3 }, start: { speed: stall * 1.6 } };
    },
    tracker: (foil) => {
      const sea = o.sea === 'swell' ? swellLoop(foil) : o.sea === 'beach' ? beachLoop() : o.sea === 'downwind' ? bumpLoop() : null;
      return {
        update(sim, r, dt) {
          const v: TrackerView = sea ? sea.update(sim, r, dt) : { progress: 0, label: '', done: false };
          const label = [v.label, `${sim.s.distance.toFixed(0)} m`, `${sim.s.t.toFixed(0)} s`].filter(Boolean).join(', ');
          // Nothing but a fall ends a free ride. Without the guide you read the water yourself.
          return { ...v, label, failed: undefined, ...(!o.guide && { hideMap: true, hideArrow: true, hint: undefined, say: undefined, zone: undefined, meet: undefined }) };
        },
      };
    },
  };
}
