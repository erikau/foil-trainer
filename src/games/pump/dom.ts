import { touch } from '../../engine/touch.ts';
import { forFingers } from './words.ts';

type Child = Node | string | null | undefined | false;
/** Small helper for building DOM. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return e;
}

export const ORANGE = '#ff7a3d', AQUA = '#9be7e4', GREEN = '#86e3a2', INK = '#0a2730', GOLD = '#ffcf5a';
/** Instructions for the controls in use. */
export const tell = (text: string): string => (touch.on ? forFingers(text) : text);

/** Clears a canvas, matches it to its size on screen, and returns its context, width and height. */
export function prep(c: HTMLCanvasElement): [CanvasRenderingContext2D, number, number] {
  const r = Math.min(devicePixelRatio, 2), w = c.clientWidth, hh = c.clientHeight;
  if (c.width !== Math.round(w * r) || c.height !== Math.round(hh * r)) { c.width = Math.round(w * r); c.height = Math.round(hh * r); }
  const g = c.getContext('2d')!;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, hh);
  return [g, w, hh];
}
