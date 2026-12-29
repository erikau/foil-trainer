import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import { STEADY, WingBot } from '../src/games/wing/bot.ts';
import { FALLS } from '../src/games/wing/coach.ts';
import { FREE_DEFAULTS, SIZES, WINDS, courseName, freeRide, sizeNote } from '../src/games/wing/free.ts';
import { LESSONS, nextFoil, unlocked, type WingLesson } from '../src/games/wing/lessons.ts';
import { WingRun, type WingInput } from '../src/games/wing/run.ts';

const REST: WingInput = { press: false, foot: 0, lean: 0, sheet: 0, lift: false };
const byId = (id: string) => LESSONS.find((l) => l.id === id)!;
function play(l: WingLesson, foil: string, seed: number, change: (c: WingInput) => WingInput = (c) => c, mass = 75) {
  const run = new WingRun(l, foilById(foil), mass), bot = new WingBot(seed, STEADY);
  while (!run.outcome && run.time < 400) run.step(change({ ...bot.act(run) }));
  return run;
}
const passes = (l: WingLesson, foil: string, seeds: number[], change?: (c: WingInput) => WingInput, mass?: number) => seeds.filter((k) => play(l, foil, k, change, mass).outcome?.kind === 'passed').length;

describe('a player who follows the cues passes', () => {
  it.each(LESSONS.flatMap((l) => l.foils.map((f) => [l.id, f] as const)))('%s on the %s', (id, foil) => {
    // The 1600 is where everyone starts, so it must be dependable.
    expect(passes(byId(id), foil, [1, 2, 3, 4, 5, 6, 7, 8])).toBeGreaterThanOrEqual(foil === '1600' ? 8 : 5);
  });
  it('can jump on any foil on offer, light or heavy', () => {
    for (const id of ['pop', 'air']) for (const mass of [45, 60, 95, 120]) for (const f of byId(id).foils) expect(passes(byId(id), f, [1, 2, 3], undefined, mass), `${id}, ${mass} kg on ${f}`).toBeGreaterThanOrEqual(2);
  });
  it.each([50, 95])('at %i kg too', (mass) => {
    for (const id of ['stand', 'fly', 'tack', 'jibe', 'pop', 'together']) expect(passes(byId(id), '1600', [1, 2, 3], undefined, mass), id).toBeGreaterThanOrEqual(2);
  });
});

describe('no lesson passes by itself', () => {
  const stuck: [string, Partial<WingInput>][] = [['doing nothing', {}], ['pulling in', { sheet: 1 }], ['standing on the back foot', { foot: -1 }], ['holding the wing up', { lift: true }]];
  it.each(stuck)('%s', (_name, c) => {
    for (const l of LESSONS) {
      const run = new WingRun(l, foilById(l.foils[0]), 75);
      while (!run.outcome && run.time < 310) run.step({ ...REST, ...c });
      expect(run.outcome?.kind, l.id).toBe('fell');
    }
  });
});

describe('the physics makes the technique necessary', () => {
  it('fails turns with the wing held down', () => {
    for (const id of ['tack', 'jibe']) expect(passes(byId(id), '1600', [1, 2, 3], (c) => ({ ...c, lift: false })), id).toBe(0);
  });
  it('fails long jumps without the wing overhead', () => {
    for (const mass of [50, 75]) expect(passes(byId('air'), '1600', [1, 2, 3], (c) => ({ ...c, lift: false }), mass), `${mass} kg`).toBe(0);
  });
  it('needs every control in the lesson that combines them', () => {
    const without: [string, (c: WingInput) => WingInput][] = [['wing overhead', (c) => ({ ...c, lift: false })], ['back hand', (c) => ({ ...c, sheet: 0 })], ['feet', (c) => ({ ...c, foot: 0 })], ['steering', (c) => ({ ...c, lean: 0 })]];
    for (const [name, change] of without) expect(passes(byId('together'), '1600', [1, 2], change), `without ${name}`).toBe(0);
  });
  it('fails jumps that are never levelled', () => {
    expect(passes(byId('pop'), '1600', [1, 2, 3], (c) => ({ ...c, foot: Math.min(0, c.foot) }))).toBe(0);
  });
});

describe('the course', () => {
  it('opens lessons in order, with tack and jibe together', () => {
    const open = (...done: string[]) => LESSONS.filter((l) => unlocked(l, (x) => done.includes(x.id))).map((l) => l.id);
    expect(open()).toEqual(['hold']);
    expect(open('hold')).toEqual(['hold', 'knees']);
    expect(open('courses')).toEqual(expect.arrayContaining(['tack', 'jibe']));
    expect(open('courses', 'jibe')).not.toContain('laps');
    expect(open('courses', 'jibe', 'tack')).toContain('laps');
  });
  it('opens the lesson that combines everything without the jumps', () => {
    const all = LESSONS.filter((l) => !['pop', 'air', 'together'].includes(l.id)), done = (l: WingLesson) => all.includes(l);
    expect(LESSONS.at(-1)!.id).toBe('together');
    expect(unlocked(byId('together'), done)).toBe(true);
    expect(unlocked(byId('together'), (l) => done(l) && l.id !== 'laps')).toBe(false);
  });
  it('can be finished', () => {
    const done = new Set<WingLesson>();
    for (let i = 0; i < LESSONS.length; i++) for (const l of LESSONS) if (unlocked(l, (x) => done.has(x))) done.add(l);
    expect(done.size).toBe(LESSONS.length);
  });
  it('unlocks smaller foils one at a time', () => {
    expect(nextFoil(byId('tack'), '1600')).toBe('1200');
    expect(nextFoil(byId('tack'), '1200')).toBe('900');
    expect(nextFoil(byId('tack'), '900')).toBeNull();
    expect(nextFoil(byId('hold'), '1600')).toBeNull();
  });
  it('explains every way to fall', () => { for (const f of Object.values(FALLS)) expect(f.title && f.why && f.fix).toBeTruthy(); });
});

describe('free ride', () => {
  it('never ends by itself on the beginner foil with a fitting wing', () => {
    const run = new WingRun(freeRide({ ...FREE_DEFAULTS, auto: true }, 75), foilById('1600'), 75);
    while (!run.outcome && run.time < 60) run.step(REST);
    expect(run.outcome).toBeNull();
  });
  it('uses the wing you picked, whatever you weigh', () => {
    for (const kg of [50, 75, 110]) expect(new WingRun(freeRide({ ...FREE_DEFAULTS, area: 5 }, kg), foilById('1600'), kg).wing.area).toBeCloseTo(5);
  });
  it('has a good wing for every wind on offer', () => {
    for (const k of WINDS) expect(SIZES.some((a) => /good size/i.test(sizeNote(k, a, 75))), `${k} knots`).toBe(true);
  });
  it('names the courses', () => {
    expect([20, 60, 90, 130, 175].map((a) => courseName((a * Math.PI) / 180))).toEqual(['Too close to the wind', 'Upwind', 'Across the wind', 'Downwind', 'Straight downwind']);
  });
});
