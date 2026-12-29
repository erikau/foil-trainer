import type { WingFall } from './lessons.ts';

type Fall = { title: string; why: string; fix: string };
const SPEED: Fall = { title: 'Ran out of speed', why: 'The foil went too slow to carry you.', fix: 'Fill the wing and let the speed build before you turn or climb.' };

export const FALLS: Record<WingFall, Fall> = {
  backwinded: { title: 'Backwinded', why: 'The wind got behind the wing and pushed it into you.', fix: 'Keep the wing overhead (E) until the wind comes from the new side, then bring it down.' },
  overpowered: { title: 'Pulled over', why: 'The wing pulled harder than you can lean against.', fix: 'Let out (S) as soon as the pull gets heavy. An open back hand is always the way out.' },
  drifted: { title: 'Out of time', why: 'You drifted too long without getting further.', fix: 'Look at the dial: get the wing full first, then follow the arrow.' },
  breached: { title: 'Breached', why: 'The foil came too close to the surface, sucked in air and let go.', fix: 'Ease onto the front foot (D) earlier, before you reach the top of the band.' },
  overlean: { title: 'Leaned too far', why: 'The outside tip of the foil broke the surface in the turn.', fix: 'Fly a little lower in turns, and lean in short taps.' },
  'nose-dive': { title: 'Nose first', why: 'The nose pointed too far down when you landed, and the foil dived.', fix: 'Come off the front foot (D) as soon as the board is level.' },
  'hard-landing': { title: 'Hard landing', why: 'You dropped onto the tail, or came down too fast for the foil to catch you.', fix: 'Level the board with the front foot (D), and in bigger jumps keep the wing overhead (E) all the way down.' },
  stalled: SPEED, touchdown: SPEED, 'too-fast': SPEED, 'held-too-long': SPEED, 'late-front-foot': SPEED,
};
