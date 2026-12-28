import { foilById } from '../src/sim/foils.ts';
import { Bot, skillFor, type BotSkill } from '../src/games/pump/bot.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';
import { LessonRun } from '../src/games/pump/run.ts';
export function play(lesson: string, foil: string, seed: number, skill: BotSkill = skillFor(foil), mass = 75) {
  const run = new LessonRun(LESSONS.find((l) => l.id === lesson)!, foilById(foil), mass);
  const bot = new Bot(seed, skill);
  while (!run.outcome && run.time < 700) run.step({ ...bot.act(run) });
  return run;
}
/** Every lesson and foil on offer, split so test files can run side by side. */
export const combos = (from: number, to: number) => LESSONS.slice(from, to).flatMap((l) => l.foils.map((f) => [l.id, f] as const));
