import { describe, expect, it } from 'vitest';
import { foilById } from '../src/sim/foils.ts';
import { readBumps } from '../src/games/pump/bumps.ts';
import { LESSONS } from '../src/games/pump/lessons.ts';

const waves = LESSONS.find((l) => l.id === 'connect')!.setup(foilById('1600'), 75).options.waves!;
const m = waves.trains[0], c = m.w / m.k;

describe('finding bumps', () => {
  it('says where and when each bump is at its best', () => {
    for (const b of readBumps(waves, 0, 0, 0).bumps) {
      const at = readBumps(waves, c * b.dt, b.dz, b.dt);
      expect(at.strength).toBeCloseTo(1, 3);
      expect(at.bumps[0].id).toBe(b.id);
      expect(Math.abs(at.bumps[0].dz)).toBeLessThan(0.01);
    }
  });
  it('fades to almost nothing for someone who goes straight on', () => {
    const b = readBumps(waves, 0, 0, 0).bumps[0];
    let least = 1;
    for (let t = b.dt; t < b.dt + 12; t += 0.1) least = Math.min(least, readBumps(waves, c * t, b.dz, t).strength);
    expect(least).toBeLessThan(0.25);
  });
  it('matches the water: rising on the front face, sinking behind the crest', () => {
    const b = readBumps(waves, 0, 0, 0).bumps[0];
    for (let x = 0; x < 13; x += 1) {
      const { place, strength } = readBumps(waves, x, b.dz, b.dt), up = waves.sample(x, 0, b.dz, b.dt).w;
      if (strength > 0.8 && Math.abs(place) > 0.08 && Math.abs(place) < 0.42) expect(Math.sign(up)).toBe(Math.sign(place));
    }
  });
});
