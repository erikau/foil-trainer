import type { Input } from '../engine/input.ts';
import type { Sound } from '../engine/audio.ts';
import type { Stage } from '../engine/stage.ts';
import type { Standing } from './progress.ts';
import { pumpGame } from './pump/index.ts';
import { wingGame } from './wing/index.ts';

export interface Host {
  ui: HTMLElement; stage: Stage; input: Input; sound: Sound;
  /** Opens a course, on its free ride tab if asked. Null opens the home screen. */
  open(id: string | null, free?: boolean): void;
}
export interface GameInstance {
  /** Called once per screen refresh with the elapsed seconds. */
  frame(dt: number, now: number): void;
  dispose(): void;
}
export interface GameModule {
  id: string; title: string;
  /** The name and what it is about, on the home screen. */
  course: string; pitch: string;
  standing(): Standing;
  /** A rider for the home screen, playing by itself on this stage. */
  show(stage: Stage): GameInstance;
  start(host: Host, free?: boolean): GameInstance;
}

/** Add a course here. The home screen shows them side by side, in this order. It has room for two. */
export const GAMES: GameModule[] = [pumpGame, wingGame];
