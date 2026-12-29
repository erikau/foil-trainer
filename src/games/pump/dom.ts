import { touch } from '../../engine/touch.ts';
import { forFingers } from './words.ts';

export * from '../../engine/dom.ts';
/** Instructions for the controls in use. */
export const tell = (text: string): string => (touch.on ? forFingers(text) : text);
