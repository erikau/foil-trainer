import { expect, it } from 'vitest';
import { Stepper } from '../src/engine/stepper.ts';
import { foilById } from '../src/sim/foils.ts';
import { Bot, STEADY } from '../src/games/pump/bot.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';

it('gives the same ride at 30, 60 and 144 frames a second', () => {
  const at = (fps: number) => {
    const run = new LessonRun(LESSONS.find((l) => l.id === 'connect')!, foilById('1600'), 75), bot = new Bot(2, STEADY), st = new Stepper();
    let steps = 0;
    for (let i = 0; i < fps * 20; i++) st.advance(1 / fps, 1, () => { if (steps < 4700) { steps++; run.step({ ...bot.act(run) }); } });
    expect(steps).toBe(4700);
    return run.sim.s;
  };
  const a = at(30);
  expect(at(60)).toEqual(a);
  expect(at(144)).toEqual(a);
});
