const SWAPS: [string, string][] = [
  ['A and D choose', 'The foot buttons choose'],
  ['D is the front foot', 'Front is the front foot'], ['A is the back foot', 'Back is the back foot'],
  ['A is on the left and D on the right, just like your feet on screen. Keep your thumb on Space.', 'Use your left thumb for the feet and your right thumb for Press.'],
  ['front foot (D)', 'front foot'], ['back foot (A)', 'back foot'], ['Front foot (D)', 'Front foot'], ['Back foot (A)', 'Back foot'],
  ['A and D in quick succession', 'Back and Front in quick succession'],
  [' (← or →)', ''], [' (→)', ''], [' (←)', ''],
  ['The ← and → keys lean you', 'The arrow buttons lean you'],
  ['Let go of Space', 'Let go'],
  ['Esc to change', 'Pause to change'],
  ['Hold Space', 'Hold Press'], ['Tap Space', 'Tap Press'], ['tap Space', 'tap Press'], ['on Space', 'on Press'], ['with Space', 'with Press'],
  ['Space and your feet', 'Press and your feet'], ['Space is how hard', 'Press is how hard'], ['Space pushes', 'Press pushes'],
];
/** Rewrites instructions about keys so they name the on-screen buttons. */
export const forFingers = (text: string): string => SWAPS.reduce((t, [a, b]) => t.replaceAll(a, b), text);
