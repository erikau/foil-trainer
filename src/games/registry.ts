import type { Input } from '../engine/input.ts';
import type { Sound } from '../engine/audio.ts';
import type { Stage } from '../engine/stage.ts';
import { pumpGame } from './pump/index.ts';
import { wingGame } from './wing/index.ts';

export interface Host {
  ui: HTMLElement; stage: Stage; input: Input; sound: Sound;
  /** Every course, for the switch in the menu, and the way to another one. */
  courses: { id: string; name: string }[];
  open(id: string): void;
}
export interface GameInstance {
  /** Called once per screen refresh with the elapsed seconds. */
  frame(dt: number, now: number): void;
  dispose(): void;
}
/** `course` is the short name in the menu's switch. */
export interface GameModule { id: string; title: string; course: string; start(host: Host): GameInstance }

/** Add a course here. The first is what new players see. */
export const GAMES: GameModule[] = [pumpGame, wingGame];
