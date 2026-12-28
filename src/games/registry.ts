import type { Input } from '../engine/input.ts';
import type { Sound } from '../engine/audio.ts';
import type { Stage } from '../engine/stage.ts';
import { pumpGame } from './pump/index.ts';

export interface Host { ui: HTMLElement; stage: Stage; input: Input; sound: Sound }
export interface GameInstance {
  /** Called once per screen refresh with the elapsed seconds. */
  frame(dt: number, now: number): void;
  dispose(): void;
}
export interface GameModule { id: string; title: string; start(host: Host): GameInstance }

/** Add a game here. With more than one, main.ts shows a chooser. */
export const GAMES: GameModule[] = [pumpGame];
