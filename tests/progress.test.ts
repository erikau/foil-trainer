import { beforeEach, expect, it, vi } from 'vitest';
import { loadSave, standing } from '../src/games/progress.ts';

let saved: Map<string, string>;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); } });
});
const lessons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const read = (stars: unknown) => { saved.set('foil-trainer/x', JSON.stringify({ stars })); return loadSave('x').data; };

it('starts new players on the first lesson', () => {
  expect(standing(lessons, loadSave('x').data)).toEqual({ passed: 0, total: 3, stars: 0, next: 0 });
  expect(standing(lessons, read('damaged'))).toEqual({ passed: 0, total: 3, stars: 0, next: 0 });
});
it('counts each lesson once, with its best stars on any foil', () => {
  expect(standing(lessons, read({ a: { 1600: 2, 900: 3 }, b: { 1600: 0 }, gone: { 1600: 3 } }))).toEqual({ passed: 1, total: 3, stars: 3, next: 1 });
});
it('skips locked lessons, and has nothing next when all are passed', () => {
  expect(standing(lessons, read({ a: { 1600: 1 } }), (l) => l.id !== 'b').next).toBe(2);
  expect(standing(lessons, read({ a: { 1600: 1 }, b: { 1600: 1 }, c: { 1600: 1 } })).next).toBeNull();
});
