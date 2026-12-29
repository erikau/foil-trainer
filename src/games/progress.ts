import { Store } from '../engine/store.ts';

/** What a course remembers: the best stars for each lesson on each foil. */
export interface Save { stars: Record<string, Record<string, number>>; openAll: boolean }
/** How far a player has come. `next` is the index of the lesson to do now, or null when all are passed. */
export interface Standing { passed: number; total: number; stars: number; next: number | null }

export const loadSave = (course: string): Store<Save> => new Store<Save>(`foil-trainer/${course}`, { stars: {}, openAll: false }, (d) => ({
  stars: d.stars && typeof d.stars === 'object' ? d.stars : {}, openAll: !!d.openAll,
}));

const best = (save: Save, l: { id: string }): number => Math.max(0, ...Object.values(save.stars[l.id] ?? {}));
export const passed = (save: Save, l: { id: string }): boolean => best(save, l) > 0;

/** `open` says which lessons can be started. */
export function standing<L extends { id: string }>(lessons: readonly L[], save: Save, open: (l: L) => boolean = () => true): Standing {
  const next = lessons.findIndex((l) => !passed(save, l) && open(l));
  return { passed: lessons.filter((l) => passed(save, l)).length, total: lessons.length, stars: lessons.reduce((n, l) => n + best(save, l), 0), next: next < 0 ? null : next };
}
