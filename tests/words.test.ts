import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { forFingers as pump } from '../src/games/pump/words.ts';
import { forFingers as wing } from '../src/games/wing/words.ts';

it.each([['pump', pump], ['wing', wing]] as const)('names no keys in anything a touch player can read in the %s course', (course, forFingers) => {
  const dir = new URL(`../src/games/${course}/`, import.meta.url);
  const texts = ['lessons.ts', 'coach.ts', 'free.ts', 'index.ts'].flatMap((f) =>
    readFileSync(new URL(f, dir), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/?\*)|const names|'Esc pause'/.test(l))
      .flatMap((l) => [...l.matchAll(/'((?:[^'\\]|\\.)*)'|`([^`]*)`/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, '0'))));
  const sentences = texts.filter((t) => / /.test(t));
  expect(sentences.length).toBeGreaterThan(100);
  for (const t of sentences) expect(forFingers(t)).not.toMatch(/\bSpace\b|\b[WSEFJD]\b|\bA (and|is)\b|\(A\)|[←→]|\bEsc\b|\bEnter\b|\bkeys?\b/);
});
