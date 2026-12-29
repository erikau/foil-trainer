/** Text in this course names a control in plain words with its key in brackets, so on touch the brackets just go. */
const KEYS = / \((?:W|S|E|A|D|Space|Esc|←|→|← or →)\)/g;
export const forFingers = (text: string): string => text.replace(KEYS, '').replaceAll('the arrow keys', 'the arrow buttons');
