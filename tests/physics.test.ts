import { describe, expect, it } from 'vitest';
import { FOILS, foilById, liftLag, profileDrag, stallSpeed } from '../src/sim/foils.ts';
import { DT, FoilSim, type Controls } from '../src/sim/sim.ts';
import { WaveField, phaseSpeed } from '../src/sim/waves.ts';
import { LIGHT_TIME, PRESS_TIME } from '../src/games/pump/rhythm.ts';

const M = 75;
const idle: Controls = { press: false, foot: 0, lean: 0 };
const metronome = (id: string, period: number, seconds = 30, strength = 0.85, k = 1.5) => {
  const f = foilById(id);
  const sim = new FoilSim({ foil: f, riderMass: M, strength, freshLegs: true }, { speed: stallSpeed(f, M) * k });
  let v = 0, n = 0;
  while (sim.s.t < seconds && !sim.s.fallen) {
    sim.step({ ...idle, press: sim.s.t % period < period / 2 });
    if (sim.s.t > seconds / 2) { v += sim.s.speed; n++; }
  }
  return { sim, time: sim.s.t, fallen: sim.s.fallen, speed: n ? v / n : 0 };
};
const fastest = (id: string, strength?: number) => {
  let best = { T: 0, v: 0 };
  for (let T = 0.5; T <= 1.3; T += 0.04) { const r = metronome(id, T, 30, strength); if (!r.fallen && r.speed > best.v) best = { T, v: r.speed }; }
  return best;
};

describe('gliding', () => {
  it.each(FOILS.map((f) => f.id))('%s always slows and comes down without pumping', (id) => {
    const f = foilById(id), v0 = stallSpeed(f, M) * 1.6;
    const sim = new FoilSim({ foil: f, riderMass: M }, { speed: v0 });
    while (sim.s.t < 1) sim.step(idle);
    expect(sim.s.speed).toBeLessThan(v0);
    while (sim.s.t < 30 && !sim.s.fallen) sim.step(idle);
    expect(sim.s.fallen).toBe('stalled');
  });
});

describe('pumping on flat water', () => {
  it('sustains the 1600 at a plausible speed', () => {
    const r = metronome('1600', 0.8);
    expect(r.fallen).toBeNull();
    expect(r.speed).toBeGreaterThan(3);
    expect(r.speed).toBeLessThan(5.5);
  });
  it('sinks when the effort is too weak', () => expect(metronome('1600', 0.8, 30, 0.4).fallen).not.toBeNull());
  it('fails when mashing or holding', () => {
    for (const T of [0.12, 0.2, 0.3]) expect(metronome('1600', T).fallen).not.toBeNull();
    expect(metronome('1600', 60).fallen).not.toBeNull();
  });
  it('rewards 1 to 1.7 pumps a second, and the coach teaches that rhythm', () => {
    const b = fastest('1600');
    expect(1 / b.T).toBeGreaterThan(1);
    expect(1 / b.T).toBeLessThan(1.7);
    expect(metronome('1600', PRESS_TIME + LIGHT_TIME).speed).toBeGreaterThan(b.v * 0.97);
  });
  it('gets faster and less forgiving with each smaller foil', () => {
    const ids = ['2000', '1600', '1200', '900'];
    // Small foils only pay off with power to spare: at everyday effort the 900 is no faster than the 1200.
    const v = ids.map((i) => fastest(i, 1).v);
    const flown = ids.map((id) => { let n = 0; for (let T = 0.4; T <= 1.6; T += 0.04) if (!metronome(id, T, 25, 0.75).fallen) n++; return n; });
    for (let i = 1; i < ids.length; i++) {
      expect(stallSpeed(foilById(ids[i]), M)).toBeGreaterThan(stallSpeed(foilById(ids[i - 1]), M));
      expect(v[i]).toBeGreaterThan(v[i - 1]);
      expect(flown[i]).toBeLessThanOrEqual(flown[i - 1]);
    }
    expect(flown[3]).toBeLessThan(flown[0]);
  });
  it('has a lift delay between the published values for short and endless wings', () => {
    const f = foilById('1600'), { share, rate } = liftLag(f);
    expect(share).toBeGreaterThan(0.361); expect(share).toBeLessThan(0.5);
    expect(rate).toBeGreaterThan(0.215); expect(rate).toBeLessThan(0.381);
  });
  it('has the drag of a real wing section, low in the middle and steep near the stall', () => {
    // NACA 2411 and 2412 at Reynolds number 500,000, averaged.
    for (const [cl, cd] of [[0.4, 0.0066], [0.6, 0.0074], [0.8, 0.0088], [1, 0.0127], [1.2, 0.0203]]) expect(Math.abs(profileDrag(cl) - cd)).toBeLessThan(0.0015);
  });
  it('cannot be sustained on the 600', () => {
    for (let T = 0.5; T <= 1.2; T += 0.05) expect(metronome('600', T, 40).fallen).not.toBeNull();
  });
  it('breaches when the back foot is held down', () => {
    const f = foilById('1600');
    const sim = new FoilSim({ foil: f, riderMass: M, assists: { trim: 0.3 } }, { speed: 6 });
    while (sim.s.t < 5 && !sim.s.fallen) sim.step({ ...idle, foot: -1 });
    expect(sim.s.fallen).toBe('breached');
  });
});

describe('waves', () => {
  it('a sea that dies down is flat, and comes back the same', () => {
    const w = new WaveField([{ height: 0.8, period: 3, dir: 0.3, phase: 1 }]), full = w.sample(4, -0.3, 2, 5);
    w.size = 0.5;
    const half = w.sample(4, -0.3, 2, 5);
    for (const k of ['eta', 'sx', 'sz', 'u', 'v', 'w'] as const) expect(half[k]).toBeCloseTo(full[k] / 2, 10);
    expect(w.height(4, 2, 5)).toBeCloseTo(full.eta / 2, 10);
    w.size = 0;
    expect(w.sample(4, -0.3, 2, 5).w).toBeCloseTo(0, 10);
  });
  it('rough patches are calm outside, and slope matches height throughout', () => {
    const w = new WaveField([{ height: 0.2, period: 1.5, dir: 2.6, phase: 0 }, { height: 0.15, period: 1.9, dir: -2.3, phase: 2 }], 50, [{ from: 10, to: 25, strength: 1.2 }]);
    for (const x of [0, 9.9, 25.1, 60]) expect(Math.abs(w.height(x, 0, 3))).toBe(0);
    let high = 0;
    for (let x = 8; x < 27; x += 0.13) {
      const s = w.sample(x, -0.3, 0.4, 2), d = 1e-5;
      expect(s.eta).toBeCloseTo(w.height(x, 0.4, 2), 9);
      expect(s.sx).toBeCloseTo((w.height(x + d, 0.4, 2) - w.height(x - d, 0.4, 2)) / (2 * d), 5);
      high = Math.max(high, Math.abs(s.eta));
    }
    expect(high).toBeGreaterThan(0.12);
  });
  it('follow the dispersion relation', () => {
    expect(phaseSpeed(3)).toBeCloseTo((9.81 * 3) / (2 * Math.PI), 2);
    expect(phaseSpeed(12, 2)).toBeCloseTo(Math.sqrt(9.81 * 2), 0);
  });
  it('have water velocity that matches the moving surface', () => {
    const w = new WaveField([{ height: 0.6, period: 3.2, dir: 0.4, phase: 1 }, { height: 0.3, period: 2.1, dir: -0.3, phase: 2 }]);
    for (let t = 0; t < 5; t += 0.37) {
      const e = 1e-4, s = w.sample(3, 0, 2, t);
      expect(s.w).toBeCloseTo((w.height(3, 2, t + e) - w.height(3, 2, t - e)) / (2 * e), 3);
      expect(s.sx).toBeCloseTo((w.height(3 + e, 2, t) - w.height(3 - e, 2, t)) / (2 * e), 3);
      expect(s.eta).toBeCloseTo(w.height(3, 2, t), 9);
    }
  });
  it('give speed on the rising face and take it on the back', () => {
    const f = foilById('1600');
    const after = (phase: number) => {
      const waves = new WaveField([{ height: 0.6, period: 2.9, dir: 0, phase }]);
      const sim = new FoilSim({ foil: f, riderMass: M, waves }, { speed: 4.4 });
      while (sim.s.t < 1.2) sim.step(idle);
      return sim.s.speed;
    };
    const calm = new FoilSim({ foil: f, riderMass: M }, { speed: 4.4 });
    while (calm.s.t < 1.2) calm.step(idle);
    expect(after(Math.PI / 2)).toBeGreaterThan(calm.s.speed + 0.2);
    expect(after(-Math.PI / 2)).toBeLessThan(calm.s.speed - 0.2);
  });
});

describe('extension point', () => {
  it('lets an extra force such as a wing carry the rider', () => {
    const f = foilById('1600');
    const sim = new FoilSim({ foil: f, riderMass: M, wind: { x: 8, z: 0 }, forces: [(_s, wind) => ({ surge: wind.x * 8, heave: 40 })] }, { speed: 4.5 });
    while (sim.s.t < 20 && !sim.s.fallen) sim.step(idle);
    expect(sim.s.fallen).toBeNull();
  });
});

it('uses a fixed step', () => expect(DT).toBeCloseTo(1 / 240, 9));
