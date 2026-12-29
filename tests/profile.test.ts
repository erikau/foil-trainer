import { beforeEach, expect, it, vi } from 'vitest';
import { loadProfile } from '../src/games/profile.ts';

let saved: Map<string, string>;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); } });
});

it('keeps the weight and sound that earlier versions saved with the pump course', () => {
  saved.set('foil-trainer/pump', JSON.stringify({ stars: { glide: { 1600: 3 } }, weight: 92, muted: true }));
  expect(loadProfile().data).toEqual({ weight: 92, muted: true });
});
it('starts from sensible values, whatever was saved', () => {
  expect(loadProfile().data).toEqual({ weight: 75, muted: false });
  saved.set('foil-trainer/pump', 'not json');
  expect(loadProfile().data).toEqual({ weight: 75, muted: false });
  saved.set('foil-trainer/rider', JSON.stringify({ weight: 900 }));
  expect(loadProfile().data.weight).toBe(120);
});
it('prefers what was set since', () => {
  saved.set('foil-trainer/pump', JSON.stringify({ weight: 92 }));
  const p = loadProfile();
  p.data.weight = 60;
  p.save();
  expect(loadProfile().data.weight).toBe(60);
});
