import { describe, expect, it } from 'vitest';
import { combos, play } from './play.ts';

describe('a player who follows the cues passes', () => {
  it.each(combos(13, 14))('%s on the %s', (lesson, foil) => {
    const passed = [1, 2, 3, 4, 5, 6, 7, 8].filter((seed) => play(lesson, foil, seed).outcome?.kind === 'passed').length;
    // The 1600 is where everyone starts, so it must be dependable.
    expect(passed).toBeGreaterThanOrEqual(foil === '1600' ? 8 : 4);
  });
});
