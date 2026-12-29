import { describe, expect, it } from 'vitest';
import { foilById, stallSpeed } from '../src/sim/foils.ts';
import { DT, FoilSim, type Controls } from '../src/sim/sim.ts';
import { GUST, KNOT, WindField } from '../src/sim/wind.ts';
import { BEST, HOLD, Wing, wingLift } from '../src/sim/wing.ts';

const deg = Math.PI / 180, FROM = Math.PI / 2, REST: Controls = { press: false, foot: 0, lean: 0 };

/** Rides one course from the wind with a self-trimming wing, and says how fast it ends up. */
function ride(angle: number, knots = 16, area = 5, foil = '1600', seconds = 40) {
  const wing = new Wing({ area, riderMass: 75, auto: true }), aim = FROM - angle * deg, f = foilById(foil);
  const sim = new FoilSim({ foil: f, riderMass: 75, wind: new WindField({ speed: knots * KNOT, from: FROM }), forces: [wing.source], floats: true, trimDepth: -0.4 }, { speed: stallSpeed(f, 75) * 1.6, heading: aim, depth: -0.4 });
  while (sim.s.t < seconds && !sim.s.fallen) sim.step({ ...REST, lean: Math.max(-1, Math.min(1, (aim - sim.s.heading) * 4)) });
  return { sim, wing, knots: sim.s.speed / KNOT, flies: !sim.s.fallen && sim.s.touchdowns === 0 };
}

describe('wind', () => {
  it('blows evenly from where it says', () => {
    const w = new WindField({ speed: 8, from: FROM }).at(3, 4, 5);
    expect(w.x).toBeCloseTo(0);
    expect(w.z).toBeCloseTo(-8);
  });
  it('is the same wind given as a velocity', () => {
    const w = WindField.steady(-3, 4).at(0, 0, 0);
    expect(w.x).toBeCloseTo(-3);
    expect(w.z).toBeCloseTo(4);
  });
  it('gusts around its mean, within the limits it was given', () => {
    const w = new WindField({ speed: 8, from: FROM, gusts: 0.3 }), v = Array.from({ length: 4000 }, (_, i) => w.strength(0, 0, i * 0.1));
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0.7);
    expect(Math.max(...v)).toBeLessThanOrEqual(1.3);
    expect(Math.max(...v) - Math.min(...v)).toBeGreaterThan(0.4);
    expect(v.reduce((a, b) => a + b) / v.length).toBeCloseTo(1, 1);
  });
  it('carries its gusts with it, so they can be seen coming', () => {
    const w = new WindField({ speed: 8, from: FROM, gusts: 0.3 });
    // What is 40 m upwind now arrives after 5 seconds.
    expect(w.strength(0, 40, 10)).toBeCloseTo(w.strength(0, 0, 15));
  });
  it('says when the next gust arrives, also for a rider on the move', () => {
    const w = new WindField({ speed: 8, from: FROM, gusts: 0.3 });
    let waits = 0;
    for (const [vx, vz] of [[0, 0], [7, 0], [5, 4], [5, -4]]) for (let t = 0; t < 60; t += 0.5) {
      const d = w.untilGust(0, 0, vx, vz, t), at = (k: number) => w.gust(vx * k, vz * k, t + k);
      if (d === null) { for (let k = 0; k < 5.9; k += 0.1) expect(at(k)).toBeLessThan(GUST + 0.01); continue; }
      expect(at(d)).toBeGreaterThanOrEqual(GUST);
      if (d > 0.2) { waits++; expect(at(d - 0.2)).toBeLessThan(GUST); }
    }
    expect(waits).toBeGreaterThan(50);
  });
  it('has no gusts to warn of in steady wind', () => {
    const w = new WindField({ speed: 8, from: FROM });
    expect(w.untilGust(0, 0, 5, 0, 3)).toBeNull();
    expect(w.strength(3, 4, 5)).toBe(1);
  });
});

describe('wing', () => {
  it('flutters, then fills, then stalls as the back hand comes in', () => {
    expect(wingLift(0).flutter).toBeGreaterThan(0.9);
    expect(wingLift(BEST)).toMatchObject({ flutter: 0 });
    expect(wingLift(BEST).stall).toBeLessThan(0.05);
    expect(wingLift(45 * deg).stall).toBe(1);
    const ratio = (a: number) => wingLift(a * deg).cl / wingLift(a * deg).cd;
    expect(ratio(15)).toBeGreaterThan(ratio(3));
    expect(ratio(15)).toBeGreaterThan(2 * ratio(45));
  });
  it('flies like a flag overhead, with hardly any pull', () => {
    const wind = new WindField({ speed: 16 * KNOT, from: FROM }), pull = (lift: boolean) => {
      const sim = new FoilSim({ foil: foilById('1600'), riderMass: 75 }), wing = new Wing({ area: 5, riderMass: 75, auto: true });
      wing.controls.lift = lift;
      for (let i = 0; i < 480; i++) wing.step(sim.s, wind.at(0, 0, 0));
      return wing.s.pull;
    };
    expect(pull(true)).toBeLessThan(pull(false) * 0.35);
  });
  it('is caught from behind if it comes down before the wind has changed sides', () => {
    const wing = new Wing({ area: 5, riderMass: 75, side: 1 }), sim = new FoilSim({ foil: foilById('1600'), riderMass: 75 });
    const step = (from: number, lift: boolean, s: number) => { wing.controls.lift = lift; const w = new WindField({ speed: 8, from }).at(0, 0, 0); for (let t = 0; t < s; t += DT) wing.step(sim.s, w); };
    step(FROM, false, 1);
    step(-FROM, false, 1);
    expect(wing.s.backed).toBeGreaterThan(0.8);
    step(-FROM, true, 1);
    step(-FROM, false, 1);
    expect(wing.s.side).toBe(-1);
    expect(wing.s.backed).toBe(0);
  });
});

describe('sailing', () => {
  it('flies across, up and down the wind, but not straight into it', () => {
    for (const a of [60, 90, 120]) expect(ride(a).flies, `${a} degrees`).toBe(true);
    expect(ride(25).flies).toBe(false);
  });
  it('goes at real speeds, fastest across the wind or a bit below', () => {
    const [up, across] = [ride(55).knots, ride(95).knots];
    expect(across).toBeGreaterThan(up);
    expect(across).toBeGreaterThan(11);
    expect(across).toBeLessThan(24);
  });
  it('needs more wing in less wind', () => {
    expect(ride(90, 8, 3).flies).toBe(false);
    expect(ride(90, 10, 6).flies).toBe(true);
  });
  it('pulls harder than anyone can hold with too much wing', () => {
    // Upwind at speed, trimmed for full power.
    const lean = (area: number) => {
      const wing = new Wing({ area, riderMass: 75 }), sim = new FoilSim({ foil: foilById('1600'), riderMass: 75 }, { speed: 7, heading: FROM - 60 * deg });
      const wind = new WindField({ speed: 22 * KNOT, from: FROM }).at(0, 0, 0);
      for (let i = 0; i < 24; i++) { wing.s.sheet = wing.ideal; wing.step(sim.s, wind); }
      return wing.s.lean;
    };
    expect(lean(7)).toBeGreaterThan(HOLD);
    expect(lean(3)).toBeLessThan(HOLD);
  });
  it('floats at rest and takes off again after a touchdown', () => {
    const wing = new Wing({ area: 5, riderMass: 75, auto: true });
    const sim = new FoilSim({ foil: foilById('1600'), riderMass: 75, wind: new WindField({ speed: 16 * KNOT, from: FROM }), forces: [wing.source], floats: true, trimDepth: -0.4 }, { speed: 0.3, heading: 0, depth: -0.76 });
    while (sim.s.t < 40 && !sim.s.fallen) sim.step(REST);
    expect(sim.s.fallen).toBeNull();
    expect(sim.s.wet).toBe(false);
  });
});

it('changes nothing for a rider without a wing', () => {
  const go = (o: object) => { const sim = new FoilSim({ foil: foilById('1200'), riderMass: 80, ...o }, { speed: 5 }); while (sim.s.t < 4) sim.step({ press: sim.s.t % 0.7 < 0.35, foot: 0, lean: 0.3 }); return [sim.s.x, sim.s.y, sim.s.z, sim.s.speed]; };
  expect(go({ wind: { x: 5, z: -9 } })).toEqual(go({}));
});
