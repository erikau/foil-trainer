import { Store } from '../engine/store.ts';

/** What belongs to the rider, not to a course. */
export interface Profile { weight: number; muted: boolean }

const valid = (d: Profile): Profile => ({ weight: Number.isFinite(d.weight) ? Math.min(120, Math.max(45, d.weight)) : 75, muted: !!d.muted });

/** Before there were several courses, the pump course saved these. Players keep what they had. */
function earlier(): Profile {
  try { return valid(JSON.parse(localStorage.getItem('foil-trainer/pump') ?? '{}') as Profile); } catch { return valid({} as Profile); }
}

export const loadProfile = (): Store<Profile> => new Store<Profile>('foil-trainer/rider', earlier(), valid);
