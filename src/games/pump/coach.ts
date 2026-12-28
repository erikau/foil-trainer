import type { LessonFall } from './lessons.ts';

export const FALLS: Record<LessonFall, { title: string; why: string; fix: string }> = {
  stalled: { title: 'Ran out of speed', why: 'You glided until the wing was too slow to carry you.', fix: 'Start pumping earlier, while the foil still feels lively.' },
  touchdown: { title: 'Touched down', why: 'Speed and height ran out between pumps, and the board stuck to the water.', fix: 'Press at the top of the rise and let go fully, so each pump gives back what it cost.' },
  breached: { title: 'Breached', why: 'The wing came too close to the surface, sucked in air and let go.', fix: 'Ease the nose down with your front foot before the top, and ride a little deeper in waves.' },
  'too-fast': { title: 'Pumped too fast', why: 'Your presses were so quick that your legs never moved the foil.', fix: 'Slow down. Use the whole stroke, about a second per pump.' },
  'held-too-long': { title: 'Held the press too long', why: 'Once your legs are straight there is no push left. Your weight held the foil down, the wing stalled and the board hit the water.', fix: 'Let go as soon as the push is finished, about half a second, so the foil can rise again.' },
  overlean: { title: 'Leaned too far', why: 'The outside wing tip broke the surface in the turn.', fix: 'Lean in short taps, and turn a little deeper and wider.' },
  'late-front-foot': { title: 'Front foot too late', why: 'With only the back foot down, the nose climbs and the wing stalls.', fix: 'Back foot, then front foot straight after. Almost one movement.' },
  'missed-timing': { title: 'Missed the step', why: 'The run and the landing have to flow into each other.', fix: 'Tap the steps evenly, then A and D in quick succession.' },
  'lost-wave': { title: 'Off the line', why: 'You drifted away from the course, or waited too long for a wave.', fix: 'Follow the arrow, and keep some speed while you wait.' },
};
